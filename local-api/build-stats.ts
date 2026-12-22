/**
 * Local only (CIV-5812): the Build stats page's token counts, read from the AI chats' logs on this Mac by a scheduled job
 * (CIV-6006: scripts/ops/save-build-stats.ts) and saved for the page. Reads only token counts and timestamps; no log text leaves this process. A file is read again only when its size
 * or time changes, so later loads are quick.
 *   Claude: ~/.claude/projects/<folder>/**.jsonl (sessions and their helpers), each answer counted once by its id.
 *   Codex: ~/.codex/sessions/**.jsonl, the change in each session's running total.
 *   Gemini: ~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript_full.jsonl, each step's counts.
 *   Muse (CIV-5874): ~/.local/share/muse/sessions/<year>/…/session.jsonl (sessions and their subagents), each model call
 *   counted once by its record id: the model's own steps and its approval reviewer's.
 * A session counts only when it worked on Atlas (shared/buildStats.ts atlasSessionCounts): it ran in an Atlas folder, or it
 * used the Atlas MCP server. Where each tool keeps that evidence: Claude its project folder (and its MCP tool calls), Codex
 * the session's first-line cwd and its MCP calls, Gemini its MCP calls' server name (its transcripts hold no folder), Muse
 * its workspace_root in ~/.local/share/muse/session-index.db and its MCP calls. Tokens from sessions with neither are left
 * out and reported as unplaced; their log text is never read beyond these identifiers and paths.
 * The tools delete old logs (Claude Code after 30 days), so every read also saves the day totals to a lasting file on this
 * Mac (BUILD_STATS_LEDGER, outside git); a day whose logs are gone keeps its saved total, never recomputed lower.
 */
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { addTokens, atlasSessionCounts, BUILD_STATS_COPY, buildStatsDay, claudeChatName, claudeFolderPath, isAtlasMcpName, launcherChats, joinedMinutes, mergeWork, NO_TOKENS, tokenTotal, workDays, type BuildStatsResponse, type BuildStatsTool, type TokenCounts, type TokenDay, type UnplacedTokens, type WorkCounts } from '../shared/buildStats.js';
import { apiSpendFigure, parseSpendLines, type ApiSpendFigure, type SpendRecord } from '../shared/apiSpend.js';
import { atlasInternalDir } from '../scripts/lib/atlasInternal.js';
import { readCostReport } from './anthropicCost.js';

/** One counted answer or step: an id to count it once (Claude), its day, its time (ms, for busy time) and its tokens. */
interface Entry { id?: string; day: string; at: number; tokens: TokenCounts }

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
    at: Date.parse(d.timestamp),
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
    if (input + cacheRead + output > 0) out.push({ day: buildStatsDay(d.timestamp), at: Date.parse(d.timestamp), tokens: { input, cacheRead, cacheWrite: 0, output } });
  }
  return out;
}

/** Gemini (agy): each model step's own counts. */
export function geminiEntry(line: string): Entry | null {
  if (!line.includes('"output_tokens"')) return null;
  let d: { created_at?: string; input_tokens?: unknown; cache_read_tokens?: unknown; output_tokens?: unknown };
  try { d = JSON.parse(line); } catch { return null; }
  if (!d.created_at) return null;
  return { day: buildStatsDay(d.created_at), at: Date.parse(d.created_at), tokens: { input: num(d.input_tokens), cacheRead: num(d.cache_read_tokens), cacheWrite: 0, output: num(d.output_tokens) } };
}

/**
 * CIV-5968: one of Ryan's own messages in a Claude Code log: a line the log marks as typed by a person (origin kind "human"),
 * not a tool result, a peer chat's message, a task notice or a helper's prompt. Keyed by the line's id, since a resumed
 * session repeats it. Codex, Gemini, Muse and Copilot run here only as the chats' helpers, so their logs hold no messages of his.
 */
export function claudeMessage(line: string): { id: string; at: number } | null {
  if (!line.includes('"human"')) return null;
  let d: { type?: string; uuid?: string; timestamp?: string; isSidechain?: boolean; origin?: { kind?: string } };
  try { d = JSON.parse(line); } catch { return null; }
  if (d.type !== 'user' || d.isSidechain || d.origin?.kind !== 'human' || !d.uuid || !d.timestamp) return null;
  const at = Date.parse(d.timestamp);
  return Number.isFinite(at) ? { id: d.uuid, at } : null;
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
    return { id: d.id, day: buildStatsDay(at), at: d.recorded_at / 1000, tokens: { input: Math.max(0, num(u.input_tokens) - cacheRead), cacheRead, cacheWrite: num(u.cache_write_tokens), output: num(u.output_tokens) } };
  }
  if (e.kind === 'automated_review_completed') {
    const cacheRead = num(u.cached_input_tokens);
    return { id: d.id, day: buildStatsDay(at), at: d.recorded_at / 1000, tokens: { input: Math.max(0, num(u.input_tokens) - cacheRead), cacheRead, cacheWrite: 0, output: num(u.output_tokens) } };
  }
  return null;
}

/**
 * Copilot CLI (CIV-6697): each model call is one `session.usage_record` event in the session's events.jsonl, keyed by its
 * usage id. Its inputTokens include the cached part (its own tokenDetails split them: input + cache_read), as Muse's do.
 */
export function copilotEntry(line: string): Entry | null {
  if (!line.includes('"session.usage_record"')) return null;
  let d: { type?: string; timestamp?: string; data?: { usage?: Record<string, unknown> & { accounting?: { usageId?: string } } } };
  try { d = JSON.parse(line); } catch { return null; }
  const u = d.data?.usage;
  if (d.type !== 'session.usage_record' || !u || !d.timestamp) return null;
  const at = Date.parse(d.timestamp);
  if (!Number.isFinite(at)) return null;
  const cacheRead = num(u.cacheReadTokens);
  return { id: u.accounting?.usageId || undefined, day: buildStatsDay(d.timestamp), at, tokens: { input: Math.max(0, num(u.inputTokens) - cacheRead), cacheRead, cacheWrite: num(u.cacheWriteTokens), output: num(u.outputTokens) } };
}

/** Copilot CLI: the folder a session ran in, from its workspace.yaml's `cwd:` line. */
export function copilotPlace(workspaceYaml: string): SessionPlace {
  const m = /^cwd:\s*(.+)$/m.exec(workspaceYaml);
  return { place: m ? m[1].trim() : null, usedAtlasMcp: false };
}

/** Where a session ran (its folder, when the tool records one) and whether it used the Atlas MCP server. Identifiers and paths only. */
export interface SessionPlace { place: string | null; usedAtlasMcp: boolean }
const NO_PLACE: SessionPlace = { place: null, usedAtlasMcp: false };

/** Codex: the session's folder is the payload cwd on its first (session_meta) line; an MCP call's end record names the server. */
export function codexPlace(lines: readonly string[]): SessionPlace {
  let place: string | null = null, usedAtlasMcp = false;
  for (const line of lines) {
    if (!line.includes('"cwd"') && !line.includes('atlas-studio')) continue;
    let d: { payload?: { cwd?: unknown; item?: { server?: unknown } } };
    try { d = JSON.parse(line); } catch { continue; }
    if (typeof d.payload?.cwd === 'string') place = d.payload.cwd;
    if (typeof d.payload?.item?.server === 'string' && isAtlasMcpName(d.payload.item.server)) usedAtlasMcp = true;
  }
  return { place, usedAtlasMcp };
}

/** Gemini: its transcripts hold no folder; an MCP call's ServerName is the placement evidence. */
export function geminiUsesAtlasMcp(line: string): boolean {
  if (!line.includes('"ServerName"')) return false;
  let d: { tool_calls?: Array<{ args?: { ServerName?: unknown } }> };
  try { d = JSON.parse(line); } catch { return false; }
  return (d.tool_calls ?? []).some(c => typeof c.args?.ServerName === 'string' && isAtlasMcpName(c.args.ServerName));
}

/** Muse: a tool-call entry names its MCP server. */
export function museUsesAtlasMcp(line: string): boolean {
  if (!line.includes('"server_name"')) return false;
  let d: { payload?: { entries?: Array<{ server_name?: unknown; raw_tool_name?: unknown }> } };
  try { d = JSON.parse(line); } catch { return false; }
  return (d.payload?.entries ?? []).some(e =>
    (typeof e.server_name === 'string' && isAtlasMcpName(e.server_name)) ||
    (typeof e.raw_tool_name === 'string' && isAtlasMcpName(e.raw_tool_name)));
}

/** Claude: an MCP tool call names the tool mcp__atlas_studio__…, whatever folder the session ran in. */
export function claudeUsesAtlasMcp(line: string): boolean {
  if (!line.includes('mcp__atlas')) return false;
  let d: { message?: { content?: Array<{ name?: unknown }> } };
  try { d = JSON.parse(line); } catch { return false; }
  const content = d.message?.content;
  // A user or plain-text message's content is a string; only an array holds tool calls.
  return Array.isArray(content) && content.some(c => typeof c?.name === 'string' && isAtlasMcpName(c.name));
}

/** Muse's session index: each session log's workspace_root, read-only; empty when the index cannot be read. */
export function museWorkspaceRoots(home: string): Map<string, string> {
  const out = new Map<string, string>();
  try {
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
    const db = new DatabaseSync(join(home, '.local/share/muse/session-index.db'), { readOnly: true });
    try {
      for (const r of db.prepare('SELECT session_log_path, workspace_root FROM sessions WHERE workspace_root IS NOT NULL').all()) {
        const path = r.session_log_path, root = r.workspace_root;
        if (typeof path === 'string' && typeof root === 'string') out.set(path, root);
      }
    } finally { db.close(); }
  } catch { return out; }
  return out;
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

/** Each file's entries (per kind of read), kept while its size and time stay the same. */
const fileCache = new Map<string, { size: number; mtimeMs: number; entries: unknown[] }>();

async function entriesOf<T = Entry>(file: string, read: (file: string) => Promise<T[]>, kind = 'tokens'): Promise<T[]> {
  let s: import('node:fs').Stats;
  try { s = statSync(file); } catch { return []; }
  const key = `${kind}|${file}`, hit = fileCache.get(key);
  if (hit && hit.size === s.size && hit.mtimeMs === s.mtimeMs) return hit.entries as T[];
  const entries = await read(file);
  fileCache.set(key, { size: s.size, mtimeMs: s.mtimeMs, entries });
  return entries;
}

const claudeRead = async (file: string) => (await readLines(file, l => l.includes('"usage"'))).map(claudeEntry).filter((e): e is Entry => e != null);
const codexRead = async (file: string) => codexEntries(await readLines(file, l => l.includes('"total_token_usage"')));
const museRead = async (file: string) => (await readLines(file, l => l.includes('"usage"') && (l.includes('"model_completed"') || l.includes('"automated_review_completed"')))).map(museEntry).filter((e): e is Entry => e != null);
const messageRead = async (file: string) => (await readLines(file, l => l.includes('"human"'))).map(claudeMessage).filter((m): m is { id: string; at: number } => m != null);
const copilotRead = async (file: string) => (await readLines(file, l => l.includes('"session.usage_record"'))).map(copilotEntry).filter((e): e is Entry => e != null);
const geminiRead = async (file: string) => (await readLines(file, l => l.includes('"output_tokens"'))).map(geminiEntry).filter((e): e is Entry => e != null);
const codexPlaceRead = async (file: string): Promise<SessionPlace[]> => [codexPlace(await readLines(file, l => l.includes('"cwd"') || l.includes('atlas-studio')))];
const geminiPlaceRead = async (file: string): Promise<SessionPlace[]> => [{ place: null, usedAtlasMcp: (await readLines(file, l => l.includes('"ServerName"'))).some(geminiUsesAtlasMcp) }];
const musePlaceRead = async (file: string): Promise<SessionPlace[]> => [{ place: null, usedAtlasMcp: (await readLines(file, l => l.includes('"server_name"'))).some(museUsesAtlasMcp) }];
const claudePlaceRead = async (file: string): Promise<SessionPlace[]> => [{ place: null, usedAtlasMcp: (await readLines(file, l => l.includes('mcp__atlas'))).some(claudeUsesAtlasMcp) }];

/**
 * Adds entries into days keyed by tool, chat and day; Claude answers seen before (a resumed session repeats them) count once.
 * Each entry's time goes to its chat's busy times (`busyKey`: the Claude chat, with its helpers, or the session).
 */
function addDays(into: Map<string, TokenDay>, busy: Map<string, number[]>, busyKey: string, tool: BuildStatsTool, chat: string | undefined, entries: readonly Entry[], seen?: Set<string>) {
  for (const e of entries) {
    if (seen && e.id) { if (seen.has(e.id)) continue; seen.add(e.id); }
    if (Number.isFinite(e.at)) (busy.get(busyKey) ?? busy.set(busyKey, []).get(busyKey)!).push(e.at);
    const key = `${tool}|${chat ?? ''}|${e.day}`;
    const d = into.get(key) ?? { tool, ...(chat ? { chat } : {}), day: e.day, tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 } };
    d.tokens.input += e.tokens.input; d.tokens.cacheRead += e.tokens.cacheRead; d.tokens.cacheWrite += e.tokens.cacheWrite; d.tokens.output += e.tokens.output;
    into.set(key, d);
  }
}

/** The lasting day totals, one row per tool, chat and day; counts only. */
export const BUILD_STATS_LEDGER = join(homedir(), '.atlas/build-stats-ledger.json');

const dayKey = (d: TokenDay) => `${d.tool}|${d.chat ?? ''}|${d.day}`;

/**
 * Saved rows plus fresh ones: a fresh row replaces its saved one only when it counts at least as much (logs only shrink),
 * except on a day whose logs were recounted (countedDays: a fresh read of that day exists): there the recount stands even
 * when lower, and a saved row with no fresh row drops, because sessions left out as unplaced must not stay counted.
 */
export function mergeLedger(saved: readonly TokenDay[], fresh: readonly TokenDay[], countedDays: readonly string[] = []): TokenDay[] {
  const counted = new Set(countedDays);
  const out = new Map<string, TokenDay>();
  for (const d of saved) if (!counted.has(dayKey(d))) out.set(dayKey(d), d);
  for (const d of fresh) {
    const old = out.get(dayKey(d));
    if (!old || counted.has(dayKey(d)) || tokenTotal(d.tokens) >= tokenTotal(old.tokens)) out.set(dayKey(d), d);
  }
  return [...out.values()].sort((a, b) => a.day.localeCompare(b.day) || dayKey(a).localeCompare(dayKey(b)));
}

interface Ledger { days: TokenDay[]; work: WorkCounts[] }

function readLedger(file: string): Ledger {
  try {
    const d = JSON.parse(readFileSync(file, 'utf8')) as Partial<Ledger>;
    return { days: Array.isArray(d.days) ? d.days : [], work: Array.isArray(d.work) ? d.work : [] };
  } catch { return { days: [], work: [] }; }
}

function writeJson(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(value));
  renameSync(`${file}.tmp`, file);
}

/**
 * What the AI jobs spent on the Claude API, from this Mac's Atlas-Internal copy's files
 * (records/api-spend/*.jsonl). Null when no run has been recorded. With fetchOrigin (the daily counted
 * job only, via saveBuildStats below), fetch first and read origin/main instead (the working copy is
 * never touched); when git can't answer, read the copy's files. The default read never touches the network.
 */
export function readApiSpend(home = homedir(), dir = atlasInternalDir(home === homedir() ? undefined : home), fetchOrigin = false): ApiSpendFigure | null {
  const fromGit = (): SpendRecord[] | null => {
    try {
      execFileSync('git', ['-C', dir, 'fetch', '--quiet'], { stdio: 'ignore', timeout: 60_000 });
      const names = execFileSync('git', ['-C', dir, 'ls-tree', '-r', '--name-only', 'origin/main', '--', 'records/api-spend'], { encoding: 'utf8', timeout: 60_000 })
        .split('\n').filter(n => n.endsWith('.jsonl'));
      if (!names.length) return null;
      const records = names.flatMap(n => parseSpendLines(execFileSync('git', ['-C', dir, 'show', `origin/main:${n}`], { encoding: 'utf8', timeout: 60_000 })));
      return records.length ? records : null;
    } catch { return null; }
  };
  const fromFiles = (): SpendRecord[] => {
    const base = join(dir, 'records/api-spend');
    if (!existsSync(base)) return [];
    return readdirSync(base).filter(n => n.endsWith('.jsonl')).sort()
      .flatMap(n => { try { return parseSpendLines(readFileSync(join(base, n), 'utf8')); } catch { return []; } });
  };
  return apiSpendFigure(fetchOrigin ? fromGit() ?? fromFiles() : fromFiles());
}

/** Reads the logs, saves the merged totals and returns them. */
export async function readBuildStats(home = homedir(), ledger = BUILD_STATS_LEDGER, commits: () => string[] = commitDays, spend: () => ApiSpendFigure | null | Promise<ApiSpendFigure | null> = () => readApiSpend(home)): Promise<BuildStatsResponse> {
  const fresh = await readLogs(home);
  const saved = readLedger(ledger);
  const days = mergeLedger(saved.days, fresh.days, fresh.countedDays);
  // A day's work once counted stays after its log is deleted.
  const work = mergeWork(saved.work, fresh.work);
  writeJson(ledger, { days, work });
  return { readAt: new Date().toISOString(), days, unplaced: fresh.unplaced, work: workDays(work, commits()), launcherChats: readLauncherChats(home), apiSpend: await spend() };
}

/** CIV-5968: the fresh logs' work counts by day: Ryan's joined messages, each chat's joined busy time summed, his message count. */
export function workCounts(yours: readonly number[], busy: ReadonlyMap<string, readonly number[]>): WorkCounts[] {
  const out = new Map<string, WorkCounts>();
  const at = (day: string) => out.get(day) ?? out.set(day, { day, yourMinutes: 0, aiMinutes: 0, messages: 0 }).get(day)!;
  for (const [day, m] of joinedMinutes(yours)) at(day).yourMinutes += m;
  for (const t of yours) at(buildStatsDay(new Date(t))).messages++;
  for (const times of busy.values()) for (const [day, m] of joinedMinutes(times)) at(day).aiMinutes += m;
  return [...out.values()].sort((a, b) => a.day.localeCompare(b.day));
}

async function readLogs(home: string): Promise<{ days: TokenDay[]; unplaced: UnplacedTokens[]; countedDays: string[]; work: WorkCounts[] }> {
  const days = new Map<string, TokenDay>();
  const busy = new Map<string, number[]>();
  const yours = new Map<string, number>();
  const counted = new Set<string>();
  const unplaced = new Map<BuildStatsTool, TokenCounts>();
  // Sessions are collected first, then counted ones are added before unplaced ones, so an answer a placed session and an
  // unplaced one both repeat counts as placed. Counted days are marked either way (their logs were recounted).
  const sessions: Array<{ tool: BuildStatsTool; chat: string | undefined; busyKey: string; entries: Entry[]; counts: boolean; seen?: Set<string> }> = [];
  const addSession = (tool: BuildStatsTool, chat: string | undefined, busyKey: string, entries: readonly Entry[], counts: boolean, seen?: Set<string>) => {
    sessions.push({ tool, chat, busyKey, entries: [...entries], counts, seen });
  };
  const projects = join(home, '.claude/projects');
  const seen = new Set<string>();
  if (existsSync(projects)) {
    for (const folder of readdirSync(projects)) {
      const chat = claudeChatName(folder);
      const folderCounts = atlasSessionCounts(claudeFolderPath(folder), false);
      for (const f of jsonlFiles(join(projects, folder))) {
        // An Atlas folder counts whatever it called; other folders count only a session that used the Atlas MCP server.
        const counts = folderCounts || atlasSessionCounts(claudeFolderPath(folder), ((await entriesOf(f, claudePlaceRead, 'place'))[0] ?? NO_PLACE).usedAtlasMcp);
        // CIV-6115: a counted session in no chat's folder gets the one row "Other Atlas MCP sessions", so every counted token has a row.
        const row = chat ?? (counts ? BUILD_STATS_COPY.otherAtlasMcp : undefined);
        addSession('Claude', row, chat ? `Claude|${chat}` : f, await entriesOf(f, claudeRead), counts, seen);
        if (chat) for (const m of await entriesOf(f, messageRead, 'messages')) yours.set(m.id, m.at);
      }
    }
  }
  for (const f of jsonlFiles(join(home, '.codex/sessions'))) {
    const p = (await entriesOf(f, codexPlaceRead, 'place'))[0] ?? NO_PLACE;
    addSession('Codex', undefined, f, await entriesOf(f, codexRead), atlasSessionCounts(p.place, p.usedAtlasMcp));
  }
  const brain = join(home, '.gemini/antigravity-cli/brain');
  if (existsSync(brain)) {
    for (const id of readdirSync(brain)) {
      const f = join(brain, id, '.system_generated/logs/transcript_full.jsonl');
      if (!existsSync(f)) continue;
      const p = (await entriesOf(f, geminiPlaceRead, 'place'))[0] ?? NO_PLACE;
      addSession('Gemini', undefined, f, await entriesOf(f, geminiRead), atlasSessionCounts(p.place, p.usedAtlasMcp));
    }
  }
  // Muse: every year folder of its sessions (subagents sit inside their session's folder); its view snapshots are left out.
  const muse = join(home, '.local/share/muse/sessions');
  if (existsSync(muse)) {
    const museSeen = new Set<string>();
    const roots = museWorkspaceRoots(home);
    for (const year of readdirSync(muse).filter(n => /^\d{4}$/.test(n))) {
      for (const f of jsonlFiles(join(muse, year))) {
        const p = (await entriesOf(f, musePlaceRead, 'place'))[0] ?? NO_PLACE;
        const place = roots.get(f) ?? roots.get(f.replace(/\/subagent\/.*$/, '/session.jsonl')) ?? null;
        addSession('Muse', undefined, f.replace(/\/subagent\/.*$/, ''), await entriesOf(f, museRead), atlasSessionCounts(place, p.usedAtlasMcp), museSeen);
      }
    }
  }
  // Copilot CLI (CIV-6697): one folder per session, its events and where it ran.
  const copilot = join(home, '.copilot/session-state');
  if (existsSync(copilot)) {
    const copilotSeen = new Set<string>();
    for (const id of readdirSync(copilot)) {
      const f = join(copilot, id, 'events.jsonl');
      if (!existsSync(f)) continue;
      let yaml = '';
      try { yaml = readFileSync(join(copilot, id, 'workspace.yaml'), 'utf8'); } catch { /* no place: counted as unplaced */ }
      const p = copilotPlace(yaml);
      addSession('Copilot', undefined, f, await entriesOf(f, copilotRead), atlasSessionCounts(p.place, p.usedAtlasMcp), copilotSeen);
    }
  }
  for (const s of sessions) for (const e of s.entries) counted.add(`${s.tool}|${s.chat ?? ''}|${e.day}`);
  for (const s of sessions.filter(s => s.counts)) addDays(days, busy, s.busyKey, s.tool, s.chat, s.entries, s.seen);
  for (const s of sessions.filter(s => !s.counts)) {
    for (const e of s.entries) {
      if (s.seen && e.id) { if (s.seen.has(e.id)) continue; s.seen.add(e.id); }
      unplaced.set(s.tool, addTokens(unplaced.get(s.tool) ?? NO_TOKENS, e.tokens));
    }
  }
  return {
    days: [...days.values()],
    unplaced: [...unplaced].map(([tool, tokens]) => ({ tool, tokens })).filter(u => tokenTotal(u.tokens) > 0),
    countedDays: [...counted],
    work: workCounts([...yours.values()], busy),
  };
}

/** CIV-5969: the Atlas launcher's chat list (the one source for chat families); none when the launcher can't be read. */
export const ATLAS_LAUNCHER = 'Developer/Agents/projects/atlas/atlas.zsh';
function readLauncherChats(home: string): string[] {
  try { return launcherChats(readFileSync(join(home, ATLAS_LAUNCHER), 'utf8')); } catch { return []; }
}

/** The Toronto day of each commit on Atlas's main (merges left out), from this checkout's git; none when git can't be read. */
export function commitDays(cwd = process.cwd()): string[] {
  try {
    const out = execFileSync('git', ['log', 'main', '--no-merges', '--format=%aI'], { encoding: 'utf8', cwd, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split('\n').filter(Boolean).map(buildStatsDay);
  } catch { return []; }
}

/** CIV-6006: the saved figures the page reads, written by the scheduled job (scripts/ops/save-build-stats.ts). */
export const BUILD_STATS_SAVED = join(homedir(), '.atlas/build-stats.json');

/** The daily job's read: the one place that fetches. CIV-6676: the spend is Anthropic's cost report, every Atlas key. */
async function countedBuildStats(): Promise<BuildStatsResponse> {
  return readBuildStats(homedir(), BUILD_STATS_LEDGER, commitDays, () => readCostReport());
}

/** Counts the logs and saves the answer whole, so the page never reads a half-written file. */
export async function saveBuildStats(file = BUILD_STATS_SAVED, read: () => Promise<BuildStatsResponse> = countedBuildStats): Promise<BuildStatsResponse> {
  const stats = await read();
  writeJson(file, stats);
  return stats;
}

/** The saved figures as text, or null when none are saved yet. */
export function savedBuildStats(file = BUILD_STATS_SAVED): string | null {
  try { return readFileSync(file, 'utf8'); } catch { return null; }
}
