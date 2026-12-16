/**
 * CIV-5812 (Ryan, 2026-12-14: "should we have a page somewhere where I can see how many tokens we have used to build Atlas
 * and how many emails we have sent if we keep track and how many hours of work"; picked "1 ideally it auto updates too"):
 * the internal Build stats page. First pass: AI tokens, read on each load from the chats' own logs on this Mac (the atlas
 * Mac user only), by tool, by day and, for Claude, by chat. Counts only: no log text ever leaves local-api.
 */
import type { ApiSpendFigure } from './apiSpend.js';
import { usageDay } from './mcpTesters.js';
import { countText } from './numberText.js';
import { countOf } from './overflowText.js';

/** CIV-6006: the saved figures, served by the dev server from this Mac (a scheduled job writes them; no local API). */
export const BUILD_STATS_DEV_URL = '/dev-build-stats.json';
/** How often the job counts the logs: a full read takes about a minute and a half and 1 GB, so not every few minutes. */
export const BUILD_STATS_EVERY_HOURS = 3;
/** Whether the saved figures are over a day old, so the page says the job hasn't run (CIV-6006). */
export const buildStatsStale = (readAt: string, now = Date.now()): boolean => !(now - Date.parse(readAt) <= 24 * 3_600_000);

/** The AI tools whose logs are read, in the order the page shows them. */
export const BUILD_STATS_TOOLS = ['Claude', 'Codex', 'Gemini', 'Muse'] as const;
export type BuildStatsTool = (typeof BUILD_STATS_TOOLS)[number];

/** Token counts, kept apart because they cost differently: new input, input read from the cache, input written to it, output. */
export interface TokenCounts { input: number; cacheRead: number; cacheWrite: number; output: number }
export const NO_TOKENS: TokenCounts = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };

export const tokenTotal = (t: TokenCounts): number => t.input + t.cacheRead + t.cacheWrite + t.output;

export function addTokens(a: TokenCounts, b: TokenCounts): TokenCounts {
  return { input: a.input + b.input, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, output: a.output + b.output };
}

/** One day's tokens for one tool (and, for Claude, one chat). `day` is the Toronto day, as the MCP usage chart counts. */
export interface TokenDay { tool: BuildStatsTool; chat?: string; day: string; tokens: TokenCounts }

/**
 * CIV-5968 (Ryan, 2026-12-15: "You could put my all time messages as a marker? idk. and then sure to both too? idk"): one day's
 * work. Your hours: Ryan's own messages joined into stretches. AI working hours: each chat's busy time joined the same way,
 * summed across chats. Messages: Ryan's typed messages. Commits to Atlas's main. Null before the oldest log read (unknown, not none).
 */
export interface WorkDay { day: string; yourMinutes: number | null; aiMinutes: number | null; messages: number | null; commits: number }

/** One day's saved work counts, before commits are joined in. */
export interface WorkCounts { day: string; yourMinutes: number; aiMinutes: number; messages: number }

export interface BuildStatsResponse {
  /** When local-api read the logs (ISO). */
  readAt: string;
  days: TokenDay[];
  /** Work by day, newest first. Optional so an older local API still answers. */
  work?: WorkDay[];
  /** CIV-5969: the chats the launcher starts (its ATLAS_CHATS list), the one source for chat families. */
  launcherChats?: string[];
  /** What the AI jobs' Claude API runs cost, totalled from Atlas-Internal's records; absent or null until one is recorded. */
  apiSpend?: ApiSpendFigure | null;
}

/** CIV-5969: the launcher's chat list, read from its `ATLAS_CHATS="manager | questions | data | data2 | …"` line. */
export function launcherChats(launcherText: string): string[] {
  const m = launcherText.match(/ATLAS_CHATS="([^"]*)"/);
  return m ? m[1].split('|').map(c => c.trim()).filter(Boolean) : [];
}

/**
 * CIV-5969 (Ryan picked 1: one row per chat family, data = data + data2 + data3): a launcher chat's family is its name without
 * the trailing number (data2 is data, api1 is api); a chat the launcher doesn't list keeps its own name.
 */
export function chatFamily(chat: string, chats: readonly string[]): string {
  return chats.includes(chat) ? chat.replace(/\d+$/, '') || chat : chat;
}

export const buildStatsDay = usageDay;

/**
 * CIV-5968: messages or answers less than this many minutes apart are one stretch of work; a longer gap ends it. A stretch
 * counts from its first time to its last, on the day it starts.
 */
export const BUILD_STATS_JOIN_GAP_MINUTES = 15;

/** Minutes of joined stretches by the day each starts, from times in ms (any order). */
export function joinedMinutes(times: readonly number[], gapMinutes = BUILD_STATS_JOIN_GAP_MINUTES): Map<string, number> {
  const out = new Map<string, number>();
  const sorted = [...times].sort((a, b) => a - b);
  const gap = gapMinutes * 60_000;
  let start: number | null = null, last = 0;
  const close = () => { if (start != null) { const d = buildStatsDay(new Date(start)); out.set(d, (out.get(d) ?? 0) + (last - start) / 60_000); } };
  for (const t of sorted) {
    if (start == null || t - last >= gap) { close(); start = t; }
    last = t;
  }
  close();
  return out;
}

/** Saved work counts plus fresh ones: each figure keeps the larger of the two (logs only shrink, so a lower read is a deleted log). */
export function mergeWork(saved: readonly WorkCounts[], fresh: readonly WorkCounts[]): WorkCounts[] {
  const out = new Map(saved.map(w => [w.day, { ...w }]));
  for (const f of fresh) {
    const o = out.get(f.day);
    out.set(f.day, o ? { day: f.day, yourMinutes: Math.max(o.yourMinutes, f.yourMinutes), aiMinutes: Math.max(o.aiMinutes, f.aiMinutes), messages: Math.max(o.messages, f.messages) } : { ...f });
  }
  return [...out.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** Work counts and commits joined by day, newest first; a day before the first counted one has no figures (null). */
export function workDays(counts: readonly WorkCounts[], commitDays: readonly string[]): WorkDay[] {
  const out = new Map<string, WorkDay>();
  const first = counts.reduce<string | null>((m, w) => (m == null || w.day < m ? w.day : m), null);
  const at = (day: string) => out.get(day) ?? out.set(day, first != null && day >= first
    ? { day, yourMinutes: 0, aiMinutes: 0, messages: 0, commits: 0 } : { day, yourMinutes: null, aiMinutes: null, messages: null, commits: 0 }).get(day)!;
  for (const c of counts) Object.assign(at(c.day), { yourMinutes: c.yourMinutes, aiMinutes: c.aiMinutes, messages: c.messages });
  for (const d of commitDays) at(d).commits++;
  return [...out.values()].sort((a, b) => b.day.localeCompare(a.day));
}

/**
 * A Claude Code project folder's chat name, or null when the folder isn't Atlas work: the worktree's name
 * ("…-Atlas-worktrees-data" is "data"), a role chat's name ("…-Agents-roles-atlas-manager" is "manager"), "main checkout"
 * for the main repo and "editorial" for Atlas-Editorial.
 */
export function claudeChatName(folder: string): string | null {
  const worktree = folder.match(/-Platforms-Atlas-worktrees-(.+)$/);
  if (worktree) return worktree[1];
  const role = folder.match(/-Agents-roles-atlas-(.+)$/);
  if (role) return role[1];
  if (/-Platforms-Atlas$/.test(folder)) return BUILD_STATS_COPY.mainCheckout;
  const sibling = folder.match(/-Platforms-Atlas-([a-z0-9-]+)$/i);
  return sibling ? sibling[1].toLowerCase() : null;
}

/** Sums days by a key. */
export function sumBy<K extends string>(days: readonly TokenDay[], key: (d: TokenDay) => K | undefined): Map<K, TokenCounts> {
  const out = new Map<K, TokenCounts>();
  for (const d of days) {
    const k = key(d);
    if (k == null) continue;
    out.set(k, addTokens(out.get(k) ?? NO_TOKENS, d.tokens));
  }
  return out;
}

/** The page's words (new UI text: internal page, marketing round before it ships wider). */
export const BUILD_STATS_COPY = {
  title: 'Build stats',
  card: 'AI tokens used to build Atlas, by tool, day and chat.',
  lead: 'Tokens the AI chats used building Atlas, the hours they ran and the commits they made, counted from their logs on this Mac through the day.',
  mainCheckout: 'main checkout',
  nav: { overview: 'Overview', work: 'Work', daily: 'By day', chats: 'Claude chats' },
  /** CIV-5968 (Ryan: "You could put my all time messages as a marker? idk. and then sure to both too? idk"): his hours, the AI's, his messages. */
  yourHours: 'Your hours',
  yourHoursNote: (gap: number) => `Your own messages to the chats, ones under ${gap} minutes apart joined into stretches`,
  aiHours: 'AI working hours',
  aiHoursNote: (gap: number) => `Each chat’s busy time (answers under ${gap} minutes apart joined), added up across chats running side by side`,
  messages: 'Your messages, all time',
  messagesNote: 'Messages you typed to the Claude chats; Codex, Gemini and Muse run only as the chats’ helpers',
  /** CIV-5970 / CIV-5971 (Ryan: "This could be a sparkline instead"; "this could be a stacked bar sparkline or smth"): the sparklines' words. */
  overDays: (days: number) => `over ${countOf(days, 'day')}`,
  latestText: (figure: string) => `${figure} on the latest day`,
  latestCount: (n: number) => `${countText(n)} on the latest day`,
  dayHours: (date: string, hours: string) => `${date}: ${hours} hours`,
  dayCount: (date: string, n: number) => `${date}: ${countText(n)}`,
  tokensByDay: 'Tokens by day',
  /** A day's bar's hover words: each tool's total and its kinds of token. */
  dayTokens: (date: string, tools: string) => `${date}: ${tools}`,
  toolTokens: (tool: string, total: string, input: string, cacheRead: string, cacheWrite: string, output: string) =>
    `${tool} ${total} (input ${input}, cache read ${cacheRead}, cache write ${cacheWrite}, output ${output})`,
  /** CIV-5971 "Not asked for": Claude's cache reads dwarf the other tools, so every tool with any tokens keeps a visible sliver. */
  smallToolsNote: 'Claude’s cache reads make most of each bar; a tool with any tokens that day still shows as a thin slice. Hover a bar for each tool’s tokens.',
  /** Ryan asked for emails sent and spend; both wait on keys he gives (CIV-5812). */
  emails: 'Emails sent',
  apiSpend: 'API spend',
  apiSpendSince: (day: string) => `since ${day}`,
  waitsOnKey: 'Not tracked yet: waits on a key from Ryan',
  /** When the figures were read (the response's readAt). */
  asOf: (when: string) => `Updated ${when}.`,
  stale: (when: string) => `These figures are over a day old: they were last counted ${when}.`,
  loading: 'Loading the saved figures.',
  commits: 'Commits',
  commitsNote: 'To Atlas’s main branch, merges left out',
  /** The tile's lines: the figure's unit ("billion tokens, all time"), then output and the cache's share. */
  tileUnit: (word: string) => `${word ? `${word} ` : ''}tokens, all time`,
  /** CIV-5812 critic: the cache's share leads, since cache reads (context sent again each turn) make most of the total. */
  totalNote: (output: string, cacheShare: string) => `${cacheShare} are cache reads (context sent again each turn); ${output} output`,
  columns: { chat: 'Chat', total: 'Total', input: 'Input', cacheRead: 'Cache read', cacheWrite: 'Cache write', output: 'Output' },
  unavailable: 'No figures are saved on this Mac yet. They’re counted through the day.',
  logsNote: 'Counts only, from this Mac’s atlas user. Codex, Gemini and Muse count all their sessions here; Claude counts its Atlas folders.',
  /** The tools delete old logs (Claude Code after 30 days); each day's total is saved once read, so totals start at the oldest log left the first time. */
  startsNote: (day: string) => `Totals start ${day}: the tools had already deleted older logs. Each day is saved once read, so later totals stay.`,
} as const;
