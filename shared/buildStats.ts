/**
 * CIV-5812 (Ryan, 2026-12-14: "should we have a page somewhere where I can see how many tokens we have used to build Atlas
 * and how many emails we have sent if we keep track and how many hours of work"; picked "1 ideally it auto updates too"):
 * the internal Build stats page. First pass: AI tokens, read on each load from the chats' own logs on this Mac (the atlas
 * Mac user only), by tool, by day and, for Claude, by chat. Counts only: no log text ever leaves local-api.
 */
import type { ApiSpendFigure } from './apiSpend.js';
import { usageDay } from './mcpTesters.js';
import { countText } from './numberText.js';
import { MCP_PRODUCT_NAME } from './pageNames.js';

/** CIV-6006: the saved figures, served by the dev server from this Mac (a scheduled job writes them; no local API). */
export const BUILD_STATS_DEV_URL = '/dev-build-stats.json';
/** How often the job counts the logs: once a day (Ryan, 2026-12-15, picked 1); each run takes about a minute and a half and 1 GB. */
export const BUILD_STATS_EVERY_HOURS = 24;
/** Whether a daily run was missed, with half a day to spare, so the page says the figures are old (CIV-6006). */
export const buildStatsStale = (readAt: string, now = Date.now()): boolean => !(now - Date.parse(readAt) <= (BUILD_STATS_EVERY_HOURS + 12) * 3_600_000);

/**
 * The AI tools whose logs are read, in the order the page shows them. CIV-6697 (Ryan: "We used Copilot too a little so
 * should it be included in the count as well"): Copilot CLI is counted too.
 */
export const BUILD_STATS_TOOLS = ['Claude', 'Codex', 'Gemini', 'Muse', 'Copilot'] as const;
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

/** One tool's tokens left out because a session could not be placed (it neither ran in an Atlas folder nor used the Atlas MCP server). */
export interface UnplacedTokens { tool: BuildStatsTool; tokens: TokenCounts }

export interface BuildStatsResponse {
  /** When local-api read the logs (ISO). */
  readAt: string;
  days: TokenDay[];
  /** Tokens left out because their session could not be placed, by tool. Optional so an older local API still answers. */
  unplaced?: UnplacedTokens[];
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

/**
 * The one placement rule every tool's sessions are judged by: a session counts when it ran in an Atlas folder (the Atlas
 * repo, its worktrees, Atlas-Internal, Atlas-editorial or an Atlas chat folder) or when it used the Atlas MCP server.
 * Sessions with neither are left out and reported as unplaced instead of counted.
 */
// Claude names the hosted server's tools mcp__atlas-studio__… (and the local copy mcp__atlas-studio-dev__…).
export const isAtlasMcpName = (name: string): boolean => /^(?:mcp__)?atlas[-_]studio/.test(name);

const hasSegments = (segments: readonly string[], wanted: readonly string[]): boolean =>
  segments.some((_, i) => wanted.every((w, j) => segments[i + j] === w));

/** Whether a folder path is an Atlas folder: the repo, its worktrees, Atlas-Internal, Atlas-editorial or an Atlas chat folder. */
export function isAtlasPath(path: string): boolean {
  const seg = path.replace(/\\/g, '/').split('/').filter(Boolean);
  if (seg.some((s, i) => s === 'Agents' && seg[i + 1] === 'roles' && (seg[i + 2] ?? '').startsWith('atlas-'))) return true;
  return [
    ['Platforms', 'Atlas'],
    ['Platforms', 'Atlas-worktrees'],
    ['Platforms', 'Atlas-Internal'],
    ['Platforms', 'Atlas-editorial'],
    ['Agents', 'projects', 'atlas'],
  ].some(wanted => hasSegments(seg, wanted));
}

/**
 * CIV-6115: a folder of another project on this Mac (~/Developer/Code/<group>/<project> that is not Atlas, such as
 * Transit-Stats). Ryan asked for tokens "where it worked on Atlas": a session there that only called the Atlas MCP worked
 * on that project, so it isn't counted (manager, by the accuracy-first rule).
 */
export function isOtherProjectPath(path: string): boolean {
  const seg = path.replace(/\\/g, '/').split('/').filter(Boolean);
  const i = seg.findIndex((s, j) => s === 'Developer' && seg[j + 1] === 'Code');
  return i >= 0 && seg.length >= i + 4 && !isAtlasPath(path);
}

/** The shared rule: a session counts when it ran in an Atlas folder, or used the Atlas MCP server outside another project's folder. */
export const atlasSessionCounts = (place: string | null, usedAtlasMcp: boolean): boolean =>
  place != null && isAtlasPath(place) ? true : usedAtlasMcp && !(place != null && isOtherProjectPath(place));

/**
 * A Claude Code project folder's path shape: Claude turns each "/" into "-", flattening names like Atlas-worktrees, so the
 * known Atlas segment names are put back together before isAtlasPath judges them.
 */
export function claudeFolderPath(folder: string): string {
  return `/${folder.replace(/^-/, '').split('-').join('/')}`
    .replace('/Atlas/worktrees/', '/Atlas-worktrees/')
    .replace('/Atlas/Internal/', '/Atlas-Internal/')
    .replace(/\/Atlas\/Internal$/, '/Atlas-Internal')
    .replace('/Atlas/editorial/', '/Atlas-editorial/')
    .replace(/\/Atlas\/editorial$/, '/Atlas-editorial')
    .replace('/roles/atlas/', '/roles/atlas-');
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

/** The tools from most to least used (Ryan: "what if these dynamically reorder based on most to least use"); a tie keeps the listed order. */
export const toolsByUse = (totalOf: (tool: BuildStatsTool) => number): BuildStatsTool[] =>
  [...BUILD_STATS_TOOLS].sort((x, y) => totalOf(y) - totalOf(x));

/** The page's words (new UI text: internal page, marketing round before it ships wider). */
export const BUILD_STATS_COPY = {
  title: 'Build stats',
  /** CIV-6890 (Ryan: "studio live analytics build mcp"): its short name in the internal header. */
  headerLabel: 'Build',
  card: 'AI tokens used to build Atlas, by tool, day and chat.',
  /** CIV-6070 (Ryan: "\"all time\" is incorrect because we only started tracking them Nov 21"): the first counted day, said once for the page. */
  lead: (since: string | null) => `The AI tokens, hours and commits behind Atlas${since ? ` since ${since}` : ''}, counted from this Mac through the day.`,
  mainCheckout: 'main checkout',
  /** CIV-6115: Claude sessions outside the Atlas folders that used the Atlas MCP server (chats opened in the home folder, MCP test runs), one row so the Chats table adds up to the Claude figure. */
  otherAtlasMcp: `Other ${MCP_PRODUCT_NAME} sessions`,
  nav: { overview: 'Overview', daily: 'By day', chats: 'Claude chats' },
  /** CIV-5968 (Ryan: "You could put my all time messages as a marker? idk. and then sure to both too? idk"): his hours, the AI's, his messages. */
  yourHours: 'Your hours',
  /**
   * CIV-6070 (Ryan, of the lines under the figures: "half this is method that we don't need in the actual cards itself"): the
   * cards keep a name, a figure and its unit; how each is counted shows on its name (HintLabel).
   */
  yourHoursHint: (gap: number) => `Time you spent messaging the chats. Messages under ${gap} minutes apart count as one stretch.`,
  aiHours: 'AI working hours',
  aiHoursHint: (gap: number) => `Time the chats spent working, added together: two chats busy for the same hour count as two hours. Answers under ${gap} minutes apart count as one stretch.`,
  messages: 'Your messages',
  messagesHint: 'Messages you typed to the Claude chats. Codex, Gemini, Muse and Copilot only do jobs for those chats.',
  /** CIV-5970 / CIV-5971 (Ryan: "This could be a sparkline instead"; "this could be a stacked bar sparkline or smth"): the sparklines' words. */
  dayHours: (date: string, hours: string) => `${date}: ${hours} hours`,
  dayCount: (date: string, n: number) => `${date}: ${countText(n)}`,
  daySpend: (date: string, usd: string) => `${date}: ${usd}`,
  totalTokens: 'Total tokens',
  tokensByDay: 'Tokens by day',
  /** A day's bar's hover words: each tool's total. */
  dayTokens: (date: string, tools: string) => `${date}: ${tools}`,
  toolTokens: (tool: string, total: string) => `${tool} ${total}`,
  /** CIV-5971 "Not asked for": Claude's cache reads dwarf the other tools, so every tool with any tokens keeps a visible sliver. */
  smallToolsNote: 'A small count still shows as a thin line, not to scale. Hover a day for the real numbers.',
  /** Ryan asked for emails sent and spend (CIV-5812); emails was dropped (CIV-6070) and spend is recorded by the AI jobs (CIV-6105). */
  apiSpend: 'API spend',
  /** CIV-6676: Anthropic's cost report for Atlas's keys (ATLAS_API_WORKSPACES), the figure the console shows. */
  apiSpendHint: (since: string) => `What Atlas’s Claude API keys spent since ${since}, from Anthropic’s cost report.`,
  /** CIV-6102: over a day old (buildStatsStale); the fresh line is the shared figuresUpdatedLine. */
  stale: (when: string) => `These figures are over a day old: they were last counted ${when}.`,
  loading: 'Loading the saved figures.',
  commits: 'Commits',
  commitsHint: 'Commits on Atlas’s main branch, not counting merges.',
  /** The line under a tool's figure, whose own unit is beside it ("63.2B"). */
  tokens: 'tokens',
  /** Ryan, of "98% are cache reads (context sent again each turn)": "could be concise lol like also what does this mean anwyway". */
  rereadNote: (share: string) => `${share} of the tokens are chats re-reading their own history.`,
  toolHint: (where: string, share: string, output: string) => `Everything it read and wrote ${where}. Each step, a chat reads its whole conversation again: that is ${share} of the total. It wrote ${output}.`,
  /**
   * Claude's logs are kept by folder, so only its Atlas folders count, unless a session used the Atlas MCP server (CIV-6070);
   * the other tools are judged the same way, by an Atlas folder or MCP use (CIV-6115). A session counts only when it
   * worked on Atlas; the rest is left out as unplaced.
   */
  toolWhere: { Claude: `in its Atlas folders, or when it used the ${MCP_PRODUCT_NAME} server`, Codex: `when it ran in an Atlas folder or used the ${MCP_PRODUCT_NAME} server`, Gemini: `when it ran in an Atlas folder or used the ${MCP_PRODUCT_NAME} server`, Muse: `when it ran in an Atlas folder or used the ${MCP_PRODUCT_NAME} server`, Copilot: 'when it ran in an Atlas folder' } satisfies Record<BuildStatsTool, string>,
  columns: { chat: 'Chat', total: 'Total', input: 'Input', cacheRead: 'Cache read', cacheWrite: 'Cache write', output: 'Output' },
  unavailable: 'No figures are saved on this Mac yet. They’re counted through the day.',
} as const;
