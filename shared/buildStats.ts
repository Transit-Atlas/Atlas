/**
 * CIV-5812 (Ryan, 2026-12-14: "should we have a page somewhere where I can see how many tokens we have used to build Atlas
 * and how many emails we have sent if we keep track and how many hours of work"; picked "1 ideally it auto updates too"):
 * the internal Build stats page. First pass: AI tokens, read on each load from the chats' own logs on this Mac (the atlas
 * Mac user only), by tool, by day and, for Claude, by chat. Counts only: no log text ever leaves local-api.
 */
import { MCP_USAGE_TIME_ZONE, usageDay } from './mcpTesters.js';
import { apiPath } from './rules/paths.js';

export const BUILD_STATS_API_URL = apiPath('build-stats');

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

/** One day's work: hours in which any AI chat (any tool) answered at least once, and commits to Atlas's main. */
export interface WorkDay { day: string; /** Null before the oldest log read: those hours are unknown, not none. */ activeHours: number | null; commits: number }

export interface BuildStatsResponse {
  /** When local-api read the logs (ISO). */
  readAt: string;
  days: TokenDay[];
  /** CIV-5812 second pass: hours of work by day. Optional so an older local API still answers. */
  work?: WorkDay[];
}

export const buildStatsDay = usageDay;

const hourFormat = new Intl.DateTimeFormat('en-CA', { timeZone: MCP_USAGE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
/** The Toronto hour a timestamp falls in ("2026-12-10T18"), the unit an active hour is counted in. */
export function buildStatsHour(at: string): string {
  const p = Object.fromEntries(hourFormat.formatToParts(new Date(at)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}`;
}

/** Active hours and commits joined by day, newest first. */
export function workDays(hours: readonly string[], commitDays: readonly string[]): WorkDay[] {
  const out = new Map<string, WorkDay>();
  const first = hours.reduce<string | null>((m, h) => (m == null || h < m ? h : m), null)?.slice(0, 10) ?? null;
  const at = (day: string) => out.get(day) ?? out.set(day, { day, activeHours: first != null && day >= first ? 0 : null, commits: 0 }).get(day)!;
  for (const h of new Set(hours)) { const w = at(h.slice(0, 10)); w.activeHours = (w.activeHours ?? 0) + 1; }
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
  lead: 'Tokens the AI chats used building Atlas, the hours they ran and the commits they made, read from their logs on this Mac each time the page opens.',
  mainCheckout: 'main checkout',
  nav: { overview: 'Overview', work: 'Work', daily: 'By day', chats: 'Claude chats' },
  /** CIV-5812 critic: says what it counts. Chats run around the clock, so it isn't hours of work. */
  activeHours: 'Hours with a chat running',
  activeHoursNote: 'Clock hours in which at least one AI chat answered; chats run unattended, so this isn’t hours of work',
  /** Ryan asked for emails sent and spend; both wait on keys he gives (CIV-5812). */
  emails: 'Emails sent',
  apiSpend: 'API spend',
  waitsOnKey: 'Not tracked yet: waits on a key from Ryan',
  /** When the figures were read (the response's readAt). */
  asOf: (when: string) => `As of ${when}.`,
  loading: 'Reading this Mac’s chat logs; the first read can take about a minute.',
  commits: 'Commits',
  commitsNote: 'To Atlas’s main branch, merges left out',
  /** The tile's lines: the figure's unit ("billion tokens, all time"), then output and the cache's share. */
  tileUnit: (word: string) => `${word ? `${word} ` : ''}tokens, all time`,
  /** CIV-5812 critic: the cache's share leads, since cache reads (context sent again each turn) make most of the total. */
  totalNote: (output: string, cacheShare: string) => `${cacheShare} are cache reads (context sent again each turn); ${output} output`,
  columns: { day: 'Day', activeHours: 'Hours with a chat running', commits: 'Commits', tool: 'Tool', chat: 'Chat', total: 'Total', input: 'Input', cacheRead: 'Cache read', cacheWrite: 'Cache write', output: 'Output' },
  unavailable: 'Build stats can’t be read: the local API isn’t running.',
  logsNote: 'Counts only, from this Mac’s atlas user. Codex, Gemini and Muse count all their sessions here; Claude counts its Atlas folders.',
  /** The tools delete old logs (Claude Code after 30 days); each day's total is saved once read, so totals start at the oldest log left the first time. */
  startsNote: (day: string) => `Totals start ${day}: the tools had already deleted older logs. Each day is saved once read, so later totals stay.`,
} as const;
