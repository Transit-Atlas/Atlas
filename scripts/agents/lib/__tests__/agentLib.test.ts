import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { costOf, runAgent } from '../claude';
import { githubIssueRefs } from '../github';

function fakeClient(responses: Partial<Anthropic.Beta.BetaMessage>[]): { client: Anthropic; calls: unknown[] } {
  const calls: unknown[] = [];
  let i = 0;
  const client = {
    beta: {
      messages: {
        stream: (params: unknown) => {
          calls.push(structuredClone(params));
          const r = responses[i++];
          return {
            finalMessage: async () => ({
              model: 'claude-opus-5-5',
              usage: { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
              ...r,
            }),
          };
        },
      },
    },
  } as unknown as Anthropic;
  return { client, calls };
}

describe('runAgent', () => {
  it('takes the answer from the answer tool and ignores the text around it (CIV-4062)', async () => {
    const { client, calls } = fakeClient([
      { stop_reason: 'tool_use', content: [
        { type: 'text', text: '}}</parameter>Wait, that last line is malformed.', citations: null },
        { type: 'tool_use', id: 'a1', name: 'submit', input: { ok: true } },
      ] } as Partial<Anthropic.Beta.BetaMessage>,
    ]);
    const r = await runAgent({
      client, model: 'claude-sonnet-5-5', system: 's', content: [{ type: 'text', text: 'q' }],
      answerTool: { name: 'submit', description: 'd', schema: { type: 'object' } }, maxTurns: 4, maxTokensPerTurn: 100,
    });
    expect(r.json).toEqual({ ok: true });
    expect(r.turns).toBe(1);
    expect(r.hitTurnCap).toBe(false);
    const sent = calls[0] as { tools: { name: string; strict?: boolean }[]; output_config: { format?: unknown } };
    expect(sent.tools.find((t) => t.name === 'submit')?.strict).toBe(true);
    expect(sent.output_config.format).toBeUndefined();
  });

  it('gives no answer when Claude ends without calling the answer tool', async () => {
    const { client } = fakeClient([{ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}', citations: null }] }]);
    const r = await runAgent({
      client, model: 'claude-sonnet-5-5', system: 's', content: [{ type: 'text', text: 'q' }],
      answerTool: { name: 'submit', description: 'd', schema: { type: 'object' } }, maxTurns: 4, maxTokensPerTurn: 100,
    });
    expect(r.json).toBeNull();
  });

  it('runs custom tools, stops at the turn cap and sums cost', async () => {
    const toolTurn = { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'echo', input: { x: 1 } }] } as Partial<Anthropic.Beta.BetaMessage>;
    const { client, calls } = fakeClient([toolTurn, toolTurn, toolTurn]);
    const r = await runAgent({
      client,
      model: 'claude-opus-5-5',
      system: 's',
      content: [{ type: 'text', text: 'hi' }],
      tools: [{ definition: { name: 'echo', description: 'e', input_schema: { type: 'object' } }, run: async (inp) => JSON.stringify(inp) }],
      maxTurns: 2,
      maxTokensPerTurn: 100,
    });
    expect(calls).toHaveLength(2);
    expect(r.hitTurnCap).toBe(true);
    expect(r.usage.inputTokens).toBe(2000);
    expect(r.costUsd).toBeCloseTo(costOf('claude-opus-5-5', { inputTokens: 2000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 }));
    const second = calls[1] as { messages: { role: string; content: unknown }[] };
    expect(second.messages.at(-1)).toEqual({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '{"x":1}' }] });
  });

  it('adds MCP servers with the connector beta and parses structured output', async () => {
    const { client, calls } = fakeClient([{ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}', citations: null }] }]);
    const r = await runAgent({
      client,
      model: 'claude-sonnet-5-5',
      system: 's',
      content: [{ type: 'text', text: 'hi' }],
      mcpServers: [{ name: 'atlas', url: 'https://example.test/mcp' }],
      outputSchema: { type: 'object' },
      maxTurns: 3,
      maxTokensPerTurn: 100,
    });
    const p = calls[0] as { betas: string[]; tools: unknown[]; mcp_servers: unknown[] };
    expect(p.betas).toContain('mcp-client-2025-11-20');
    expect(p.tools).toEqual([{ type: 'mcp_toolset', mcp_server_name: 'atlas' }]);
    expect(p.mcp_servers).toEqual([{ type: 'url', name: 'atlas', url: 'https://example.test/mcp' }]);
    expect(r.json).toEqual({ ok: true });
    expect(r.hitTurnCap).toBe(false);
  });
});

describe('githubIssueRefs', () => {
  it('finds links and #numbers, not CIV ids', () => {
    expect(githubIssueRefs('see https://github.com/Transit-Atlas/Atlas-Internal/issues/2169 and #1786, CIV-3911 (GH-1804)')).toEqual([1786, 1804, 2169]);
  });

  it('reads links to the issues repo only, not old public-repo numbers (CIV-4572)', () => {
    expect(githubIssueRefs('https://github.com/Transit-Atlas/Atlas/issues/2169')).toEqual([]);
  });
});

describe('LinearClient.createIssue', () => {
  it('asks for one team and few labels, and prefers the team label over a workspace one', async () => {
    const bodies: { query: string; variables: Record<string, unknown> }[] = [];
    const fetchImpl = (async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      const data = body.query.includes('issueCreate')
        ? { issueCreate: { success: true, issue: { id: 'i1', identifier: 'CIV-1', url: 'u' } } }
        : {
            teams: { nodes: [{ id: 'team', states: { nodes: [{ id: 's-todo', name: 'Todo' }] } }] },
            issueLabels: { nodes: [{ id: 'ws', name: 'Claude', team: null }, { id: 'own', name: 'Claude', team: { id: 'team' } }, { id: 'other', name: 'Claude', team: { id: 'x' } }] },
            projects: { nodes: [{ id: 'p', name: 'Atlas' }] },
          };
      return new Response(JSON.stringify({ data }), { status: 200 });
    }) as unknown as typeof fetch;
    const { LinearClient } = await import('../../../../shared/linearClient');
    const out = await new LinearClient('k', fetchImpl).createIssue({ teamKey: 'CIV', title: 't', description: 'd', project: 'Atlas', labels: ['Claude'], state: 'Todo' });
    expect(out.identifier).toBe('CIV-1');
    expect(bodies[0].query).toMatch(/teams\(first: 1,/);
    expect(bodies[0].query).not.toMatch(/first: 250/);
    expect(bodies[1].variables.input).toMatchObject({ teamId: 'team', labelIds: ['own'], stateId: 's-todo', projectId: 'p' });
  });
});

describe('LinearClient rate limits (CIV-4330)', () => {
  const limited = () => new Response(JSON.stringify({ errors: [{ message: 'ratelimit exceeded', extensions: { code: 'RATELIMITED' } }] }), { status: 429 });
  const ok = () => new Response(JSON.stringify({ data: { viewer: { id: 'v' } } }), { status: 200 });

  it('waits and retries a 429 until it succeeds', async () => {
    const answers = [limited(), limited(), ok()];
    const waits: number[] = [];
    const fetchImpl = (async () => answers.shift()!) as unknown as typeof fetch;
    const { LinearClient } = await import('../../../../shared/linearClient');
    const out = await new LinearClient('k', fetchImpl, async (ms) => { waits.push(ms); }).query<{ viewer: { id: string } }>('{ viewer { id } }');
    expect(out.viewer.id).toBe('v');
    expect(waits).toHaveLength(2);
    expect(waits[1]).toBeGreaterThan(waits[0] - 1000);
  });

  it('gives up after the last retry with the original error', async () => {
    let calls = 0;
    const fetchImpl = (async () => { calls++; return limited(); }) as unknown as typeof fetch;
    const { LinearClient, RATE_LIMIT_RETRIES } = await import('../../../../shared/linearClient');
    await expect(new LinearClient('k', fetchImpl, async () => {}).query('{ viewer { id } }')).rejects.toThrow(/Linear 429: ratelimit exceeded/);
    expect(calls).toBe(RATE_LIMIT_RETRIES + 1);
  });

  it('never retries other errors', async () => {
    let calls = 0;
    const fetchImpl = (async () => { calls++; return new Response(JSON.stringify({ errors: [{ message: 'bad query' }] }), { status: 400 }); }) as unknown as typeof fetch;
    const { LinearClient } = await import('../../../../shared/linearClient');
    await expect(new LinearClient('k', fetchImpl, async () => {}).query('{ x }')).rejects.toThrow(/bad query/);
    expect(calls).toBe(1);
  });

  it('follows Retry-After, else doubles from 2 s, capped at a minute', async () => {
    const { rateLimitWaitMs } = await import('../../../../shared/linearClient');
    expect(rateLimitWaitMs(1, '7', () => 0)).toBe(7000);
    expect(rateLimitWaitMs(1, null, () => 0)).toBe(2000);
    expect(rateLimitWaitMs(3, null, () => 0)).toBe(8000);
    expect(rateLimitWaitMs(10, null, () => 0)).toBe(60_000);
  });
});

describe('githubRepoFetch', () => {
  it('keeps each caller\'s error wording', async () => {
    const { githubRepoFetch } = await import('../github');
    const realFetch = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = (async (url: string) => { urls.push(url); return new Response('nope', { status: 404 }); }) as typeof fetch;
    try {
      await expect(githubRepoFetch('/issues', { method: 'POST' })).rejects.toThrow('GitHub POST /issues: HTTP 404 nope');
      await expect(githubRepoFetch('/issues/1/comments')).rejects.toThrow('GitHub GET /issues/1/comments: HTTP 404 nope');
      await expect(githubRepoFetch('/issues/1/comments', undefined, { shortError: true })).rejects.toThrow(/^GitHub \/issues\/1\/comments: HTTP 404$/);
      // CIV-4572: issues go to the private issues repo, whichever repo the workflow runs in.
      expect(urls.every(u => u.startsWith('https://api.github.com/repos/Transit-Atlas/Atlas-Internal/'))).toBe(true);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
