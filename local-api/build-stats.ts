/**
 * Local only (CIV-5812): the Build stats page's token counts, read from the AI chats' logs on this Mac each time the page
 * opens. Reads only token counts and timestamps; no log text leaves this process. A file is read again only when its size
 * or time changes, so later loads are quick.
 *   Claude: ~/.claude/projects/<Atlas folder>/**.jsonl (sessions and their helpers), each answer counted once by its id.
 *   Codex: ~/.codex/sessions/**.jsonl, the change in each session's running total.
 *   Gemini: ~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript_full.jsonl, each step's counts.
 *   Muse (CIV-5874): ~/.local/share/muse/sessions/<year>/…/session.jsonl (sessions and their subagents), each model call
 *   counted once by its record id: the model's own steps and its approval reviewer's.
 * The tools delete old logs (Claude Code after 30 days), so every read also saves the day totals to a lasting file on this
 * Mac (BUILD_STATS_LEDGER, outside git); a day whose logs are gone keeps its saved total, never recomputed lower.
 */
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { execFileSync } from 'node:child_process';
import { buildStatsDay, buildStatsHour, claudeChatName, tokenTotal, workDays, type BuildStatsResponse, type BuildStatsTool, type TokenCounts, type TokenDay } from '../shared/buildStats.js';

/** One counted answer or step: an id to count it once (Claude), its day, its chat and its tokens. */
interface Entry { id?: string; day: string; hour: string; tokens: TokenCounts }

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
    hour: buildStatsHour(d.timestamp),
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
    if (input + cacheRead + output > 0) out.push({ day: buildStatsDay(d.timestamp), hour: buildStatsHour(d.timestamp), tokens: { input, cacheRead, cacheWrite: 0, output } });
  }
  return out;
}

/** Gemini (agy): each model step's own counts. */
export function geminiEntry(line: string): Entry | null {
  if (!line.includes('"output_tokens"')) return null;
  let d: { created_at?: string; input_tokens?: unknown; cache_read_tokens?: unknown; output_tokens?: unknown };
  try { d = JSON.parse(line); } catch { return null; }
  if (!d.created_at) return null;
  return { day: buildStatsDay(d.created_at), hour: buildStatsHour(d.created_at), tokens: { input: num(d.input_tokens), cacheRead: num(d.cache_read_tokens), cacheWrite: 0, output: num(d.output_tokens) } };
}

/**
 * Muse (CIV-5874): each model call is one session-log record with its own usage: `model_completed` (the model's step; its
 * input counts the cached part too, as the session's cost ledger does) and `automated_review_completed` (the approval
 * reviewer's call, which the cost ledger leaves out but is spent all the same). Keyed by the record's id, so a session read
 * again, or a record a subagent's log repeats, counts once. `goal_usage_attribution` repeats a step's count and is skipped.
 */
export function museEntry(line: string): Entry | null {
  if (!line.includes('"usage"')) return null;
  let d: { id?: string; recorded_at?: unknown; payload?: { event?: { kind?: string; usage?: Record<string, unknown> } } };
  try { d = JSON.parse(line); } catch { return null; }
  const e = d.payload?.event, u = e?.usage;
  if (!u || typeof d.recorded_at !== 'number' || !d.id) return null;
  const at = new Date(d.recorded_at / 1000).toISOString();
  if (e.kind === 'model_completed') {
    const cacheRead = num(u.cache_read_tokens);
    return { id: d.id, day: buildStatsDay(at), hour: buildStatsHour(at), tokens: { input: Math.max(0, num(u.input_tokens) - cacheRead), cacheRead, cacheWrite: num(u.cache_write_tokens), output: num(u.output_tokens) } };
  }
  if (e.kind === 'automated_review_completed') {
    const cacheRead = num(u.cached_input_tokens);
    return { id: d.id, day: buildStatsDay(at), hour: buildStatsHour(at), tokens: { input: Math.max(0, num(u.input_tokens) - cacheRead), cacheRead, cacheWrite: 0, output: num(u.output_tokens) } };
  }
  return null;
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
const museRead = async (file: string) => (await readLines(file, l => l.includes('"usage"') && (l.includes('"model_completed"') || l.includes('"automated_review_completed"')))).map(museEntry).filter((e): e is Entry => e != null);
const geminiRead = async (file: string) => (await readLines(file, l => l.includes('"output_tokens"'))).map(geminiEntry).filter((e): e is Entry => e != null);

/** Adds entries into days keyed by tool, chat and day; Claude answers seen before (a resumed session repeats them) count once. */
function addDays(into: Map<string, TokenDay>, hours: Set<string>, tool: BuildStatsTool, chat: string | undefined, entries: readonly Entry[], seen?: Set<string>) {
  for (const e of entries) {
    if (seen && e.id) { if (seen.has(e.id)) continue; seen.add(e.id); }
    hours.add(e.hour);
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

interface Ledger { days: TokenDay[]; hours: string[] }

function readLedger(file: string): Ledger {
  try {
    const d = JSON.parse(readFileSync(file, 'utf8')) as Partial<Ledger>;
    return { days: Array.isArray(d.days) ? d.days : [], hours: Array.isArray(d.hours) ? d.hours : [] };
  } catch { return { days: [], hours: [] }; }
}

function writeLedger(file: string, ledger: Ledger) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(ledger));
  renameSync(`${file}.tmp`, file);
}

/** Reads the logs, saves the merged totals and returns them. */
export async function readBuildStats(home = homedir(), ledger = BUILD_STATS_LEDGER, commits: () => string[] = commitDays): Promise<BuildStatsResponse> {
  const fresh = await readLogs(home);
  const saved = readLedger(ledger);
  const days = mergeLedger(saved.days, fresh.days);
  // An hour once seen stays counted after its log is deleted.
  const hours = [...new Set([...saved.hours, ...fresh.hours])].sort();
  writeLedger(ledger, { days, hours });
  return { readAt: new Date().toISOString(), days, work: workDays(hours, commits()) };
}

async function readLogs(home: string): Promise<{ days: TokenDay[]; hours: string[] }> {
  const days = new Map<string, TokenDay>();
  const hours = new Set<string>();
  const projects = join(home, '.claude/projects');
  const seen = new Set<string>();
  if (existsSync(projects)) {
    for (const folder of readdirSync(projects)) {
      const chat = claudeChatName(folder);
      if (!chat) continue;
      for (const f of jsonlFiles(join(projects, folder))) addDays(days, hours, 'Claude', chat, await entriesOf(f, claudeRead), seen);
    }
  }
  for (const f of jsonlFiles(join(home, '.codex/sessions'))) addDays(days, hours, 'Codex', undefined, await entriesOf(f, codexRead));
  const brain = join(home, '.gemini/antigravity-cli/brain');
  if (existsSync(brain)) {
    for (const id of readdirSync(brain)) {
      const f = join(brain, id, '.system_generated/logs/transcript_full.jsonl');
      if (existsSync(f)) addDays(days, hours, 'Gemini', undefined, await entriesOf(f, geminiRead));
    }
  }
  // Muse: every year folder of its sessions (subagents sit inside their session's folder); its view snapshots are left out.
  const muse = join(home, '.local/share/muse/sessions');
  if (existsSync(muse)) {
    const museSeen = new Set<string>();
    for (const year of readdirSync(muse).filter(n => /^\d{4}$/.test(n))) {
      for (const f of jsonlFiles(join(muse, year))) addDays(days, hours, 'Muse', undefined, await entriesOf(f, museRead), museSeen);
    }
  }
  return { days: [...days.values()], hours: [...hours] };
}

/** The Toronto day of each commit on Atlas's main (merges left out), from this checkout's git; none when git can't be read. */
export function commitDays(cwd = process.cwd()): string[] {
  try {
    const out = execFileSync('git', ['log', 'main', '--no-merges', '--format=%aI'], { encoding: 'utf8', cwd, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split('\n').filter(Boolean).map(buildStatsDay);
  } catch { return []; }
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
