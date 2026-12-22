/**
 * CIV-4963: runs one Atlas MCP round on one Claude model through the API (MCP connector, beta mcp-client-2025-11-20).
 *
 *   ANTHROPIC_API_KEY=... ATLAS_MCP_URL=<tester link> npx tsx scripts/mcp/run-api-round.ts \
 *     --model claude-haiku-5-5 --questions scripts/mcp/rounds/civ-4963-questions.json --out <prefix> [--only L10,N1]
 *
 * Same system prompt, same tools, same max_tokens for every model; each model on its default effort and thinking
 * (neither is sent). The system block carries cache_control and the request prefix (tools, then system) never varies,
 * so the first question runs alone to write the cache and the rest run 3 at a time and read it.
 * Writes <prefix>.jsonl (one line per question) and <prefix>.cost.json. Stops starting new questions once the running
 * cost passes MAX_COST_USD. The key and the tester link are read from the environment and are never printed or written:
 * every output line is scrubbed of both.
 */
import Anthropic from '@anthropic-ai/sdk';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { checkMcpRelease } from '../../shared/mcpRelease';
import { R2_PUBLIC_URL } from '../../shared/config';

export const SYSTEM_PROMPT = 'You are answering a transit question. Use the atlas-studio tools.';
/** CIV-5226 (#1584 test): ATLAS_SYSTEM_FILE adds the server's own instructions to the system prompt, as a client that passes them would. */
const SYSTEM_TEXT = process.env.ATLAS_SYSTEM_FILE ? `${SYSTEM_PROMPT}\n\n${readFileSync(process.env.ATLAS_SYSTEM_FILE, 'utf8')}` : SYSTEM_PROMPT;
export const MCP_BETA = 'mcp-client-2025-11-20';
export const MCP_SERVER_NAME = 'atlas-studio';
export const MAX_TOKENS = 16000;
export const CONCURRENCY = 3;
export const MAX_COST_USD = 25;
/** Turns sent per question when the model pauses mid-turn (stop_reason pause_turn). */
export const MAX_TURNS = 8;
/** Characters kept of each tool result: the graders' limit (civ-4963-grade-rules.md: tool results up to 20k characters each). */
export const TOOL_RESULT_CHARS = 60000;

/** Dollars per million tokens. A cache write is 1.25x input; cache read is the model's own price. */
export const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  'claude-haiku-5-5': { input: 0.10, output: 0.50, cacheRead: 0.01 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.10 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.20 },
};

export interface Tokens { input: number; output: number; cache_read: number; cache_write: number }
export const zeroTokens = (): Tokens => ({ input: 0, output: 0, cache_read: 0, cache_write: 0 });

export function costUsd(model: string, t: Tokens): number {
  const p = PRICES[model];
  if (!p) throw new Error(`no price for ${model}`);
  return (t.input * p.input + t.output * p.output + t.cache_read * p.cacheRead + t.cache_write * p.input * 1.25) / 1e6;
}

/** Share of the prompt tokens that came from the cache. */
export const cacheRate = (t: Tokens) => { const d = t.cache_read + t.cache_write + t.input; return d ? t.cache_read / d : 0; };

export function addUsage(t: Tokens, u: { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }) {
  t.input += u.input_tokens ?? 0; t.output += u.output_tokens ?? 0;
  t.cache_read += u.cache_read_input_tokens ?? 0; t.cache_write += u.cache_creation_input_tokens ?? 0;
}

interface Question { id: string; question: string }

/**
 * The test's conditions, recorded in <prefix>.cost.json (Ryan, 2026-12-10: "we need to make sure to record the conditions
 * of the test too"): the hosted server's version and whether it sends instructions (the API connector drops them, #1534),
 * and the data release the MCP reads.
 */
export async function conditions(url: string) {
  let server: unknown = null;
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'atlas-api-round', version: '1' } } }) });
    const text = await res.text();
    const json = text.trimStart().startsWith('{') ? text : text.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('');
    const r = JSON.parse(json)?.result;
    server = { version: r?.serverInfo?.version ?? null, instructions_chars: (r?.instructions ?? '').length };
  } catch (e) { server = { error: e instanceof Error ? e.message : String(e) }; }
  const release = await checkMcpRelease(R2_PUBLIC_URL).then(c => ({ release_kind: c.kind, release_id: c.releaseId, built_at: c.kind === 'ready' ? c.builtAt ?? null : null })).catch(e => ({ release_error: String(e) }));
  return { server, ...release, mcp_connector: MCP_BETA, server_instructions_reach_model: !!process.env.ATLAS_SYSTEM_FILE, system_prompt: SYSTEM_TEXT, max_tokens: MAX_TOKENS, effort: 'model default (not sent)', caching: 'cache_control ephemeral on the system block' };
}

async function main() {
  const { values } = parseArgs({ options: { model: { type: 'string' }, questions: { type: 'string' }, out: { type: 'string' }, only: { type: 'string' } } });
  const { model, questions: qPath, out } = values;
  if (!model || !qPath || !out) { console.error('usage: run-api-round.ts --model <id> --questions <file.json> --out <prefix> [--only ID,ID]'); process.exit(2); }
  if (!PRICES[model]) { console.error(`model must be one of: ${Object.keys(PRICES).join(', ')}`); process.exit(2); }
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const mcpUrl = process.env.ATLAS_MCP_URL;
  if (!apiKey) { console.error('ANTHROPIC_API_KEY is not set'); process.exit(2); }
  if (!mcpUrl || !mcpUrl.startsWith('https://')) { console.error('ATLAS_MCP_URL is not set to an https link'); process.exit(2); }

  const scrub = (s: string) => s.split(apiKey).join('[key]').split(mcpUrl).join('[mcp link]');
  let all: Question[] = JSON.parse(readFileSync(qPath, 'utf8'));
  if (values.only) { const want = values.only.split(',').map(s => s.trim()); all = want.map(id => { const q = all.find(x => x.id === id); if (!q) throw new Error(`no question ${id}`); return q; }); }

  const client = new Anthropic({ apiKey, maxRetries: 4, timeout: 10 * 60_000 });
  const tokens = zeroTokens();
  const jsonl = `${out}.jsonl`;
  writeFileSync(jsonl, '');
  let stopped = false;
  let done = 0;
  let errors = 0;

  async function ask(q: Question) {
    const row: Record<string, unknown> = { id: q.id, question: q.question, model };
    try {
      // CIV-5009: a long task can pause mid-turn (stop_reason pause_turn, the server's tool loop hit its limit); send the
      // turn back as it stands so the model carries on, up to MAX_TURNS, and read every part's content together.
      const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: q.question }];
      const content: Anthropic.Beta.BetaContentBlock[] = [];
      let res!: Anthropic.Beta.BetaMessage;
      for (let turn = 0; turn < MAX_TURNS; turn++) {
        res = await client.beta.messages.create({
          model,
          max_tokens: MAX_TOKENS,
          betas: [MCP_BETA],
          system: [{ type: 'text', text: SYSTEM_TEXT, cache_control: { type: 'ephemeral' } }],
          mcp_servers: [{ type: 'url', url: mcpUrl!, name: MCP_SERVER_NAME }],
          tools: [{ type: 'mcp_toolset', mcp_server_name: MCP_SERVER_NAME }],
          messages,
        });
        addUsage(tokens, res.usage);
        content.push(...res.content);
        if (res.stop_reason !== 'pause_turn') break;
        messages.push({ role: 'assistant', content: res.content });
      }
      const toolCalls = content.filter(b => b.type === 'mcp_tool_use').map(b => ({ name: b.name, input: b.input }));
      const toolErrors = content.filter(b => b.type === 'mcp_tool_result' && b.is_error).length;
      // CIV-4995: each tool result, so a round can show what the model was told (a daily-limit answer, an error). Kept up to the
      // graders' limit (CIV-5141: the 600-character cut left graders unable to check the figures).
      const toolResults = content.filter(b => b.type === 'mcp_tool_result').map(b => {
        const c = (b as { content?: unknown }).content;
        const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => (x as { text?: string }).text ?? '').join(' ') : '';
        return { is_error: !!(b as { is_error?: boolean }).is_error, text: text.slice(0, TOOL_RESULT_CHARS) };
      });
      Object.assign(row, {
        answer: content.filter(b => b.type === 'text').map(b => b.text).join('\n'),
        tool_calls: toolCalls, tool_errors: toolErrors, tool_results: toolResults, stop_reason: res.stop_reason, usage: res.usage,
      });
    } catch (e) {
      errors++;
      Object.assign(row, { answer: '', tool_calls: [], stop_reason: 'error', error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
    }
    appendFileSync(jsonl, `${scrub(JSON.stringify(row))}\n`);
    done++;
    const cost = costUsd(model!, tokens);
    if (cost > MAX_COST_USD && !stopped) { stopped = true; console.error(`cost $${cost.toFixed(2)} passed $${MAX_COST_USD}: not starting more questions`); }
    console.log(`${done}/${all.length} ${q.id} ${row.stop_reason} tools=${(row.tool_calls as unknown[]).length} $${cost.toFixed(3)}`);
  }

  // First question alone writes the cache; the rest then read it.
  const started_at = new Date().toISOString();
  const conds = await conditions(mcpUrl);
  const queue = [...all];
  const first = queue.shift();
  if (first) await ask(first);
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    for (let q = queue.shift(); q && !stopped; q = queue.shift()) await ask(q);
  }));

  const cost = costUsd(model, tokens);
  const summary = {
    model, questions_asked: done, questions_total: all.length, errors, stopped_over_cost_cap: stopped,
    tokens, cache_rate: Number(cacheRate(tokens).toFixed(4)),
    prices_per_million: { ...PRICES[model], cache_write: PRICES[model].input * 1.25 },
    cost_usd: Number(cost.toFixed(4)),
    started_at, finished_at: new Date().toISOString(), conditions: conds,
  };
  writeFileSync(`${out}.cost.json`, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify(summary));
  if (stopped) process.exit(3);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(String(e instanceof Error ? e.message : e).replace(/sk-ant-[\w-]+/g, '[key]')); process.exit(1); });
