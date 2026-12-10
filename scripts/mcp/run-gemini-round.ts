/**
 * CIV-4974: the Gemini version of run-api-round.ts. One question per request through Google's Interactions API with
 * its server-side remote MCP tool. Same args, same output shape, same conditions, same system prompt, same cost cap.
 *
 *   GEMINI_API_KEY=... ATLAS_MCP_URL=<tester link> npx tsx scripts/mcp/run-gemini-round.ts \
 *     --model gemini-4-carbon --questions scripts/mcp/rounds/civ-4963-questions.json --out <prefix> [--only P1,P2]
 *
 * REST via fetch (no SDK installed, no new dependency). No thinking or effort is sent, so each model runs on its
 * default. Caching is implicit. No streaming (streamed function-call arguments return a 400 with remote MCP).
 * The key and the MCP link are never printed or written: every output line is scrubbed of both.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { CONCURRENCY, MAX_COST_USD, MAX_TOKENS, SYSTEM_PROMPT, conditions } from './run-api-round';

export const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
export const MCP_SERVER_NAME = 'atlas_studio'; // Gemini rejects hyphens in server names

/** Dollars per million tokens. */
export const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  'gemini-4-carbon': { input: 4, output: 20, cacheRead: 0.20 },
  'gemini-4-neon': { input: 3, output: 15, cacheRead: 0.15 },
  'gemini-3.1-flash-lite': { input: 0.25, output: 1.5, cacheRead: 0.025 },
};

/** `input` is the full prompt (cached part included, as Gemini reports it); `cache_read` is the cached part of it. */
export interface Tokens { input: number; output: number; cache_read: number }
export const zeroTokens = (): Tokens => ({ input: 0, output: 0, cache_read: 0 });

export function costUsd(model: string, t: Tokens): number {
  const p = PRICES[model];
  if (!p) throw new Error(`no price for ${model}`);
  return ((t.input - t.cache_read) * p.input + t.output * p.output + t.cache_read * p.cacheRead) / 1e6;
}

/** Share of the prompt tokens that came from the cache. */
export const cacheRate = (t: Tokens) => (t.input ? t.cache_read / t.input : 0);

type Num = number | null | undefined;
export interface GeminiUsage { total_input_tokens?: Num; total_cached_tokens?: Num; total_output_tokens?: Num; total_thought_tokens?: Num; total_tool_use_tokens?: Num }

/** Thinking tokens are billed with the output, tool-use tokens with the input. */
export function addUsage(t: Tokens, u: GeminiUsage | undefined) {
  if (!u) return;
  t.input += (u.total_input_tokens ?? 0) + (u.total_tool_use_tokens ?? 0);
  t.output += (u.total_output_tokens ?? 0) + (u.total_thought_tokens ?? 0);
  t.cache_read += u.total_cached_tokens ?? 0;
}

interface Item { type?: string; name?: string; arguments?: unknown; input?: unknown; text?: string; content?: unknown; is_error?: boolean; isError?: boolean; [k: string]: unknown }
export interface Interaction { id?: string; status?: string; steps?: Item[]; outputs?: Item[]; output_text?: string; usage?: GeminiUsage }

const isCall = (type?: string) => !!type && /^mcp.*call$/.test(type);
const isResult = (type?: string) => !!type && /^mcp.*result$/.test(type);
const items = (r: Interaction): Item[] => r.steps ?? r.outputs ?? [];
/** Text of one step: its own text, or the text parts of its content array. */
function textOf(s: Item): string {
  if (typeof s.text === 'string') return s.text;
  if (Array.isArray(s.content)) return (s.content as Item[]).map(c => (typeof c?.text === 'string' ? c.text : '')).filter(Boolean).join('');
  return typeof s.content === 'string' ? s.content : '';
}

/** Remote MCP calls the model made (the server runs them), in order. */
export function extractToolCalls(r: Interaction): { name: string; input: unknown }[] {
  return items(r).filter(s => isCall(s.type)).map(s => ({ name: String(s.name ?? ''), input: s.arguments ?? s.input ?? {} }));
}
export const countToolErrors = (r: Interaction) => items(r).filter(s => isResult(s.type) && (s.is_error || s.isError)).length;

/** Final answer: the model_output steps' text (or the SDK-style output_text when the raw shape has it). */
export function extractAnswer(r: Interaction): string {
  const parts = items(r).filter(s => s.type === 'model_output' || s.type === 'text').map(textOf).filter(Boolean);
  return parts.length ? parts.join('\n') : (r.output_text ?? '');
}

export function requestBody(model: string, question: string, mcpUrl: string) {
  return {
    model,
    input: question,
    system_instruction: SYSTEM_PROMPT,
    tools: [{ type: 'mcp_server', name: MCP_SERVER_NAME, url: mcpUrl }],
    generation_config: { max_output_tokens: MAX_TOKENS },
    store: false,
  };
}

async function post(apiKey: string, body: unknown): Promise<Interaction> {
  let last = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) await new Promise(r => setTimeout(r, 2000 * 2 ** attempt));
    const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10 * 60_000) });
    const text = await res.text();
    if (res.ok) return JSON.parse(text) as Interaction;
    last = `HTTP ${res.status}: ${text.slice(0, 500)}`;
    if (res.status !== 429 && res.status < 500) break;
  }
  throw new Error(last);
}

interface Question { id: string; question: string }

async function main() {
  const { values } = parseArgs({ options: { model: { type: 'string' }, questions: { type: 'string' }, out: { type: 'string' }, only: { type: 'string' } } });
  const { model, questions: qPath, out } = values;
  if (!model || !qPath || !out) { console.error('usage: run-gemini-round.ts --model <id> --questions <file.json> --out <prefix> [--only ID,ID]'); process.exit(2); }
  if (!PRICES[model]) { console.error(`model must be one of: ${Object.keys(PRICES).join(', ')}`); process.exit(2); }
  const apiKey = process.env.GEMINI_API_KEY;
  const mcpUrl = process.env.ATLAS_MCP_URL;
  if (!apiKey) { console.error('GEMINI_API_KEY is not set'); process.exit(2); }
  if (!mcpUrl || !mcpUrl.startsWith('https://')) { console.error('ATLAS_MCP_URL is not set to an https link'); process.exit(2); }

  const scrub = (s: string) => s.split(apiKey).join('[key]').split(mcpUrl).join('[mcp link]');
  let all: Question[] = JSON.parse(readFileSync(qPath, 'utf8'));
  if (values.only) { const want = values.only.split(',').map(s => s.trim()); all = want.map(id => { const q = all.find(x => x.id === id); if (!q) throw new Error(`no question ${id}`); return q; }); }

  const tokens = zeroTokens();
  const jsonl = `${out}.jsonl`;
  writeFileSync(jsonl, '');
  let stopped = false, done = 0, errors = 0;

  async function ask(q: Question) {
    const row: Record<string, unknown> = { id: q.id, question: q.question, model };
    try {
      const res = await post(apiKey!, requestBody(model!, q.question, mcpUrl!));
      addUsage(tokens, res.usage);
      Object.assign(row, { answer: extractAnswer(res), tool_calls: extractToolCalls(res), tool_errors: countToolErrors(res), stop_reason: res.status ?? null, usage: res.usage ?? null });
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

  // First question alone lets the implicit cache form; the rest then run 3 at a time.
  const started_at = new Date().toISOString();
  const conds = { ...(await conditions(mcpUrl)), mcp_connector: 'gemini interactions mcp_server', max_tokens: MAX_TOKENS, effort: 'model default (not sent)', caching: 'implicit' };
  const queue = [...all];
  const first = queue.shift();
  if (first) await ask(first);
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    for (let q = queue.shift(); q && !stopped; q = queue.shift()) await ask(q);
  }));

  const summary = {
    model, questions_asked: done, questions_total: all.length, errors, stopped_over_cost_cap: stopped,
    tokens, cache_rate: Number(cacheRate(tokens).toFixed(4)), prices_per_million: PRICES[model],
    cost_usd: Number(costUsd(model, tokens).toFixed(4)),
    started_at, finished_at: new Date().toISOString(), conditions: conds,
  };
  writeFileSync(`${out}.cost.json`, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify(summary));
  if (stopped) process.exit(3);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(String(e instanceof Error ? e.message : e)); process.exit(1); });
