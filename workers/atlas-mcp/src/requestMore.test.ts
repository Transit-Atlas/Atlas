import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LinearClient } from '../../../shared/linearClient';
import { deleteAnsweredEmails, EMAIL_COMMENT_PREFIX, fileRequest, NOT_A_REQUEST_SQL, parseRequest, REQUEST_ISSUE, REQUEST_MORE_COPY, REQUEST_MORE_TOOL, requestDescription, requestIssueTitle, requestPage, requestToolText, submitRequest } from './requestMore';

const fields = (f: Record<string, unknown>) => (k: string) => f[k];
const link = { name: 'Jane Tester', cap: 300, used: 300 };
const asked = { reason: 'Daily route checks', contact: '', via: 'tool' as const };

/** A Linear stand-in: answers the open-request search with `open` issues and records every query. */
function fakeLinear(open: number) {
  const queries: { query: string; variables: Record<string, unknown> }[] = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body));
    queries.push({ query, variables });
    const data = query.includes('issues(first: 1')
      ? { issues: { nodes: Array.from({ length: open }, (_, i) => ({ id: `i${i}` })) } }
      : query.includes('teams(first: 1')
        ? { teams: { nodes: [{ id: 'team', states: { nodes: [{ id: 'waiting', name: REQUEST_ISSUE.state }] } }] }, issueLabels: { nodes: [{ id: 'claude', name: 'Claude', team: { id: 'team' } }] }, projects: { nodes: [{ id: 'atlas', name: REQUEST_ISSUE.project }] } }
        : query.includes('commentCreate')
          ? { commentCreate: { success: true, comment: { id: 'c', url: 'u' } } }
          : { issueCreate: { success: true, issue: { id: 'new', identifier: 'CIV-1', url: 'u' } } };
    return new Response(JSON.stringify({ data }), { status: 200 });
  }) as unknown as typeof fetch;
  return { client: new LinearClient('key', fetchImpl, async () => {}), queries };
}

describe('asking for more Atlas Studio use (CIV-4354)', () => {
  it('needs a reason; the email is optional', () => {
    expect(parseRequest(fields({ reason: ' Daily route checks ' }), 'form')).toEqual({ reason: 'Daily route checks', contact: '', via: 'form' });
    expect(parseRequest(fields({ reason: 'x', contact: 'a@b.c' }), 'tool')?.contact).toBe('a@b.c');
    expect(parseRequest(fields({ reason: '  ' }), 'form')).toBeNull();
    expect(parseRequest(fields({}), 'tool')).toBeNull();
    expect(parseRequest(fields({ reason: 'y'.repeat(5000) }), 'tool')?.reason).toHaveLength(1000);
  });

  it('files a Linear item for Ryan, Waiting on Ryan, with the link, its limit and the reason', async () => {
    const { client, queries } = fakeLinear(0);
    expect(await fileRequest(client, link, asked)).toBe('filed');
    const created = queries.find(q => q.query.includes('issueCreate'))!.variables.input as Record<string, unknown>;
    expect(created).toMatchObject({ teamId: 'team', stateId: 'waiting', projectId: 'atlas', labelIds: ['claude'], title: requestIssueTitle('Jane Tester') });
    expect(created.description).toContain('- What for: Daily route checks');
    expect(created.description).toContain('- Limit now: 300 tool calls in any 24 hours');
    expect(created.description).toContain('from inside their AI app');
    expect(created.description).toContain('- Reply to: not given');
  });

  it('keeps a given email out of the description, in its own comment the cleanup can delete', async () => {
    const { client, queries } = fakeLinear(0);
    await fileRequest(client, link, { ...asked, contact: 'jane@example.org' });
    const created = queries.find(q => q.query.includes('issueCreate'))!.variables.input as Record<string, string>;
    expect(created.description).not.toContain('jane@example.org');
    expect(created.description).toContain('deleted automatically once this item is Done or Canceled');
    const comment = queries.find(q => q.query.includes('commentCreate'))!.variables.input as Record<string, string>;
    expect(comment).toMatchObject({ issueId: 'new' });
    expect(comment.body.startsWith(`${EMAIL_COMMENT_PREFIX}jane@example.org\n`)).toBe(true);
  });

  it('files no email comment when none is given', async () => {
    const { client, queries } = fakeLinear(0);
    await fileRequest(client, link, asked);
    expect(queries.some(q => q.query.includes('commentCreate'))).toBe(false);
  });

  it('never files a second open request for the same link', async () => {
    const { client, queries } = fakeLinear(1);
    expect(await fileRequest(client, link, asked)).toBe('already');
    expect(queries.some(q => q.query.includes('issueCreate'))).toBe(false);
  });

  it('deletes the email from answered requests: its comment, and any copy in another comment or the description', async () => {
    const mutations: { query: string; variables: Record<string, unknown> }[] = [];
    let searched: Record<string, unknown> = {};
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(String(init.body));
      if (query.includes('issues(first: 50')) {
        searched = variables;
        return new Response(JSON.stringify({ data: { issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [
          { id: 'a', identifier: 'CIV-1', description: 'Ryan replied to jane@example.org', comments: { nodes: [
            { id: 'held', body: `${EMAIL_COMMENT_PREFIX}jane@example.org\n\n(note)` },
            { id: 'copy', body: 'Sent the reply to jane@example.org today.' },
            { id: 'plain', body: 'Approved, 2,000 a day.' },
          ] } },
          { id: 'b', identifier: 'CIV-2', description: 'no email given', comments: { nodes: [{ id: 'x', body: 'Declined.' }] } },
        ] } } }), { status: 200 });
      }
      mutations.push({ query, variables });
      return new Response(JSON.stringify({ data: { ok: { success: true } } }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await deleteAnsweredEmails(new LinearClient('key', fetchImpl, async () => {}))).toBe(1);
    expect(searched).toMatchObject({ start: requestIssueTitle(''), team: 'CIV' });
    expect(mutations.map(m => [m.query.match(/(commentDelete|commentUpdate|issueUpdate)/)![1], m.variables.id])).toEqual([['commentDelete', 'held'], ['commentUpdate', 'copy'], ['issueUpdate', 'a']]);
    expect(mutations[1].variables.body).toBe('Sent the reply to (email deleted) today.');
    expect(mutations[2].variables.d).toBe('Ryan replied to (email deleted)');
  });

  it('a request for more use never counts toward the daily limit, in the count or in when it frees up (CIV-7394)', () => {
    expect(NOT_A_REQUEST_SQL).toBe(`tool <> '${REQUEST_MORE_TOOL.name}'`);
    const index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    expect(index).toContain("${countedCall()} AND c.${NOT_A_REQUEST_SQL}) AS used`");
    expect(index).toContain("${countedCall('')} AND ${NOT_A_REQUEST_SQL} ORDER BY at LIMIT 1 OFFSET ?`");
  });

  it('runs the email cleanup from the daily cron, so it never waits on anyone', () => {
    const index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    expect(index.slice(index.indexOf('async scheduled('))).toContain('deleteAnsweredEmails(new LinearClient(key))');
    expect(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')).toMatch(/"crons": \["17 3 \* \* \*"\]/);
    expect(REQUEST_MORE_COPY.emailNote).toBe('Your email is only used to reply to this request and will be deleted afterwards.');
  });

  it('says it failed, and logs why, when the key is missing; never a raise by itself', async () => {
    const logs: string[] = [];
    expect(await submitRequest(undefined, link, asked, m => logs.push(m))).toBe('failed');
    expect(logs[0]).toContain('LINEAR_API_KEY_MCP_REQUESTS is not set');
    expect(requestDescription(link, asked)).toMatch(/approve \(with the number of calls a day\) or decline/);
  });

  it('offers the tool to every assistant, asking the person first, and falls back to the page', () => {
    expect(REQUEST_MORE_TOOL.inputSchema.required).toEqual(['reason']);
    expect(Object.keys(REQUEST_MORE_TOOL.inputSchema.properties)).toEqual(['reason', 'contact']);
    expect(REQUEST_MORE_TOOL.description).toMatch(/Ask the person first/);
    expect(REQUEST_MORE_TOOL.description).toMatch(/does not raise the limit/);
    expect(requestToolText('failed', 'https://x/more/r')).toContain('use this page instead: https://x/more/r');
    expect(requestToolText('busy', 'https://x/more/r')).toContain('https://x/more/r');
    expect(requestToolText('filed', 'u')).toMatch(/limit stays the same/);
  });

  it('lets the request tool past the daily cap, with its own rate limit, on the hosted server only', () => {
    const index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    const callTool = index.slice(index.indexOf('async function callTool('));
    expect(callTool.indexOf('REQUEST_MORE_TOOL_NAME')).toBeLessThan(callTool.indexOf('dailyCapFor(tester.dailyCap, env)'));
    expect(index).toContain("(env.REQUEST_MORE_LIMIT ?? env.TESTER_LIMIT).limit({ key: `more:${name}` })");
    const wrangler = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
    expect(wrangler).toMatch(/"name": "REQUEST_MORE_LIMIT".*"limit": 3, "period": 60/);
  });

  it('keeps the words Ryan ruled out off what the person reads', () => {
    const read = [...(Object.values(REQUEST_MORE_COPY) as string[]), REQUEST_MORE_TOOL.title, requestToolText('filed', ''), requestToolText('already', '')].join(' ');
    expect(read).not.toMatch(/\blink\b|\bcalls?\b|24 hours/i);
  });

  it('serves the page, escaping what it shows, and keeps it out of caches and search', async () => {
    const page = requestPage();
    expect(page.headers.get('Cache-Control')).toBe('no-store');
    const html = await page.text();
    expect(html).toContain('What are you using Atlas Studio for?');
    expect(html).not.toContain('questions a day');
    expect(html).toContain(REQUEST_MORE_COPY.emailNote);
    expect(REQUEST_MORE_TOOL.inputSchema.properties.contact.description).toContain(REQUEST_MORE_COPY.emailNote);
    expect(html).toContain('<form method="post">');
    expect(html).toContain('noindex');
    expect(await requestPage({ message: '<b>', status: 400 }).text()).toContain('&#60;b&#62;');
  });
});
