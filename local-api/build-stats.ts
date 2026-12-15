/**
 * Local only (CIV-5812): the Build stats page's token counts, read from the AI chats' logs on this Mac each time the page
 * opens. Reads only token counts and timestamps; no log text leaves this process. A file is read again only when its size
 * or time changes, so later loads are quick.
 *   Claude: ~/.claude/projects/<Atlas folder>/**.jsonl (sessions and their helpers), each answer counted once by its id.
 *   Codex: ~/.codex/sessions/**.jsonl, the change in each session's running total.
 *   Gemini: ~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript_full.jsonl, each step's counts.
 * The tools delete old logs (Claude Code after 30 days), so every read also saves the day totals to a lasting file on this
 * Mac (BUILD_STATS_LEDGER, outside git); a day whose logs are gone keeps its saved total, never recomputed lower.
 */
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { buildStatsDay, claudeChatName, tokenTotal, type BuildStatsResponse, type BuildStatsTool, type TokenCounts, type TokenDay } from '../shared/buildStats.js';

/** One counted answer or step: an id to count it once (Claude), its day, its chat and its tokens. */
interface Entry { id?: string; day: string; tokens: TokenCounts }

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Claude Code: an assistant line's usage, keyed by the answer's id (one answer is written over several lines). */
export function claudeEntry(line: string): Entry | null {
  if (!line.includes('"usage"')) return null;
  let d: { timestamp?: string; requestId?: string; message?: { id?: string; usage?: Record<string, unknown> } };
  try { d = JSON.parse(line); } catch { return null; }
  const u = d.message?.usage;
  if (!u || !d.timestamp) return null;
  return {
    id: d.message?.id ?? d.requestId,
    day: buildStatsDay(d.timestamp),
    tokens: { input: num(u.input_tokens), cacheRead: num(u.cache_read_input_tokens), cacheWrite: num(u.cache_creation_input_tokens), output: num(u.output_tokens) },
  };
}

/** Codex: each token_count line carries the session's running total; the change since the last one is that step's use. */
export function codexEntries(lines: readonly string[]): Entry[] {
  const out: Entry[] = [];
  let last = { input: 0, cached: 0, output: 0 };
  for (const line of lines) {
    if (!line.includes('"total_token_usage"')) continue;
    let d: { timestamp?: string; payload?: { info?: { total_token_usage?: Record<string, unknown> } } };
    try { d = JSON.parse(line); } catch { continue; }
    const t = d.payload?.info?.total_token_usage;
    if (!t || !d.timestamp) continue;
    const now = { input: num(t.input_tokens), cached: num(t.cached_input_tokens), output: num(t.output_tokens) };
    const input = Math.max(0, (now.input - now.cached) - (last.input - last.cached));
    const cacheRead = Math.max(0, now.cached - last.cached), output = Math.max(0, now.output - last.output);
    last = now;
    if (input + cacheRead + output > 0) out.push({ day: buildStatsDay(d.timestamp), tokens: { input, cacheRead, cacheWrite: 0, output } });
  }
  return out;
}

/** Gemini (agy): each model step's own counts. */
export function geminiEntry(line: string): Entry | null {
  if (!line.includes('"output_tokens"')) return null;
  let d: { created_at?: string; input_tokens?: unknown; cache_read_tokens?: unknown; output_tokens?: unknown };
  try { d = JSON.parse(line); } catch { return null; }
  if (!d.created_at) return null;
  return { day: buildStatsDay(d.created_at), tokens: { input: num(d.input_tokens), cacheRead: num(d.cache_read_tokens), cacheWrite: 0, output: num(d.output_tokens) } };
}

async function readLines(file: string, keep: (line: string) => boolean): Promise<string[]> {
  const out: string[] = [];
  const rl = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of rl) if (keep(line)) out.push(line);
  return out;
}

function jsonlFiles(dir: string, out: string[] = []): string[] {
  let names: import('node:fs').Dirent[];
  try { names = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const n of names) {
    const p = join(dir, n.name);
    if (n.isDirectory()) jsonlFiles(p, out);
    else if (n.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

/** Each file's entries, kept while its size and time stay the same. */
const fileCache = new Map<string, { size: number; mtimeMs: number; entries: Entry[] }>();

async function entriesOf(file: string, read: (file: string) => Promise<Entry[]>): Promise<Entry[]> {
  let s: import('node:fs').Stats;
  try { s = statSync(file); } catch { return []; }
  const hit = fileCache.get(file);
  if (hit && hit.size === s.size && hit.mtimeMs === s.mtimeMs) return hit.entries;
  const entries = await read(file);
  fileCache.set(file, { size: s.size, mtimeMs: s.mtimeMs, entries });
  return entries;
}

const claudeRead = async (file: string) => (await readLines(file, l => l.includes('"usage"'))).map(claudeEntry).filter((e): e is Entry => e != null);
const codexRead = async (file: string) => codexEntries(await readLines(file, l => l.includes('"total_token_usage"')));
const geminiRead = async (file: string) => (await readLines(file, l => l.includes('"output_tokens"'))).map(geminiEntry).filter((e): e is Entry => e != null);

/** Adds entries into days keyed by tool, chat and day; Claude answers seen before (a resumed session repeats them) count once. */
function addDays(into: Map<string, TokenDay>, tool: BuildStatsTool, chat: string | undefined, entries: readonly Entry[], seen?: Set<string>) {
  for (const e of entries) {
    if (seen && e.id) { if (seen.has(e.id)) continue; seen.add(e.id); }
    const key = `${tool}|${chat ?? ''}|${e.day}`;
    const d = into.get(key) ?? { tool, ...(chat ? { chat } : {}), day: e.day, tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 } };
    d.tokens.input += e.tokens.input; d.tokens.cacheRead += e.tokens.cacheRead; d.tokens.cacheWrite += e.tokens.cacheWrite; d.tokens.output += e.tokens.output;
    into.set(key, d);
  }
}

/** The lasting day totals, one row per tool, chat and day; counts only. */
export const BUILD_STATS_LEDGER = join(homedir(), '.atlas/build-stats-ledger.json');

const dayKey = (d: TokenDay) => `${d.tool}|${d.chat ?? ''}|${d.day}`;

/** Saved rows plus fresh ones: a fresh row replaces its saved one only when it counts at least as much (logs only shrink). */
export function mergeLedger(saved: readonly TokenDay[], fresh: readonly TokenDay[]): TokenDay[] {
  const out = new Map(saved.map(d => [dayKey(d), d]));
  for (const d of fresh) {
    const old = out.get(dayKey(d));
    if (!old || tokenTotal(d.tokens) >= tokenTotal(old.tokens)) out.set(dayKey(d), d);
  }
  return [...out.values()].sort((a, b) => a.day.localeCompare(b.day) || dayKey(a).localeCompare(dayKey(b)));
}

function readLedger(file: string): TokenDay[] {
  try { const d = JSON.parse(readFileSync(file, 'utf8')) as { days?: TokenDay[] }; return Array.isArray(d.days) ? d.days : []; } catch { return []; }
}

function writeLedger(file: string, days: readonly TokenDay[]) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify({ days }));
  renameSync(`${file}.tmp`, file);
}

/** Reads the logs, saves the merged totals and returns them. */
export async function readBuildStats(home = homedir(), ledger = BUILD_STATS_LEDGER): Promise<BuildStatsResponse> {
  const fresh = await readLogs(home);
  const days = mergeLedger(readLedger(ledger), fresh);
  writeLedger(ledger, days);
  return { readAt: new Date().toISOString(), days };
}

async function readLogs(home: string): Promise<TokenDay[]> {
  const days = new Map<string, TokenDay>();
  const projects = join(home, '.claude/projects');
  const seen = new Set<string>();
  if (existsSync(projects)) {
    for (const folder of readdirSync(projects)) {
      const chat = claudeChatName(folder);
      if (!chat) continue;
      for (const f of jsonlFiles(join(projects, folder))) addDays(days, 'Claude', chat, await entriesOf(f, claudeRead), seen);
    }
  }
  for (const f of jsonlFiles(join(home, '.codex/sessions'))) addDays(days, 'Codex', undefined, await entriesOf(f, codexRead));
  const brain = join(home, '.gemini/antigravity-cli/brain');
  if (existsSync(brain)) {
    for (const id of readdirSync(brain)) {
      const f = join(brain, id, '.system_generated/logs/transcript_full.jsonl');
      if (existsSync(f)) addDays(days, 'Gemini', undefined, await entriesOf(f, geminiRead));
    }
  }
  return [...days.values()];
}

export default {
  async fetch(): Promise<Response> {
    try {
      return new Response(JSON.stringify(await readBuildStats()), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    } catch {
      return new Response(JSON.stringify({ error: 'unreadable' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    }
  },
};
