/**
 * CIV-5812 (Ryan, 2026-12-14: "should we have a page somewhere where I can see how many tokens we have used to build Atlas
 * and how many emails we have sent if we keep track and how many hours of work"; picked "1 ideally it auto updates too"):
 * the internal Build stats page. First pass: AI tokens, read on each load from the chats' own logs on this Mac (the atlas
 * Mac user only), by tool, by day and, for Claude, by chat. Counts only: no log text ever leaves local-api.
 */
import { usageDay } from './mcpTesters.js';
import { apiPath } from './rules/paths.js';

export const BUILD_STATS_API_URL = apiPath('build-stats');

/** The AI tools whose logs are read, in the order the page shows them. */
export const BUILD_STATS_TOOLS = ['Claude', 'Codex', 'Gemini'] as const;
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

export interface BuildStatsResponse {
  /** When local-api read the logs (ISO). */
  readAt: string;
  days: TokenDay[];
}

export const buildStatsDay = usageDay;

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
  lead: 'Tokens the AI chats used building Atlas, read from their logs on this Mac each time the page opens.',
  mainCheckout: 'main checkout',
  nav: { overview: 'Overview', daily: 'By day', chats: 'Claude chats' },
  /** The tile's lines: the figure's unit ("billion tokens, all time"), then output and the cache's share. */
  tileUnit: (word: string) => `${word ? `${word} ` : ''}tokens, all time`,
  totalNote: (output: string, cacheShare: string) => `${output} output; ${cacheShare} read from the cache`,
  columns: { day: 'Day', tool: 'Tool', chat: 'Chat', total: 'Total', input: 'Input', cacheRead: 'Cache read', cacheWrite: 'Cache write', output: 'Output' },
  unavailable: 'Build stats can’t be read: the local API isn’t running.',
  logsNote: 'Counts only, from this Mac’s atlas user. Codex and Gemini count all their sessions here; Claude counts its Atlas folders.',
  /** The tools delete old logs (Claude Code after 30 days); each day's total is saved once read, so totals start at the oldest log left the first time. */
  startsNote: (day: string) => `Totals start ${day}: the tools had already deleted older logs. Each day is saved once read, so later totals stay.`,
} as const;
