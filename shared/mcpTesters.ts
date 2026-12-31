/**
 * The hosted MCP (workers/atlas-mcp) and the MCP page's Testers section: the one address every tester link is built on
 * and every check calls (CIV-4245, Ryan picked 1: our own address before any agency link goes out). The deploy
 * workflow's MCP_URL and the Worker's custom domain in wrangler.jsonc must match it (guard: mcpDailyDeploy.test.ts).
 * Links made earlier on the Worker's workers.dev address keep working: wrangler.jsonc keeps workers_dev on.
 */
import type { McpTagsKey } from './mcpInclude';
import { MCP_ORIGIN, apiPath, mcpTesterPath } from './rules/paths.js';
import { localDate } from './liveAgencyConfig.js';
import type { McpLinkKind, McpLinkRow } from './mcpLinks';

export const MCP_PILOT_ORIGIN = MCP_ORIGIN;
/** A tester's private link (CIV-4245 step 3: every link and every placeholder link is built here, on MCP_PILOT_ORIGIN). */
export const mcpTesterLink = (token: string, origin: string = MCP_PILOT_ORIGIN): string => `${origin}${mcpTesterPath(token)}`;
export const MCP_TESTERS_API_URL = apiPath('mcp-testers');
/**
 * CIV-2202: the header the MCP page sends when it makes or stops a tester's link. A page on another site can't send it
 * without a CORS preflight, which the local API server doesn't allow for it.
 */
export const MCP_TESTERS_CHANGE_HEADER = 'x-atlas-mcp-page';
/** How many of a tester's most recent calls the page shows. */
export const MCP_TESTER_CALLS_SHOWN = 50;
/** CIV-5530: the days a link's dialog sparklines cover (Ryan picked option 1: "Questions and Calls, 7 days"). */
export const MCP_LINK_USAGE_DAYS = 7;

export interface McpTester { name: string; created_at: string; revoked_at: string | null; calls: number; /** Calls in the last 7 days (CIV-2063); missing from a server deployed before it. */ calls_7d?: number; /** Distinct question IDs, all time and in the last 7 days; missing from a server deployed before them. */ questions?: number; questions_7d?: number; /** CIV-4222: the link's own daily cap (null: the shared one); missing before it. */ daily_cap?: number | null; /** CIV-4237: the link's kind, its rows, and an Internal link's full link (null until stored); missing before it. */ kind?: McpLinkKind; rows?: McpLinkRow[]; full_link?: string | null; /** CIV-4992: when the link stops working (ISO), null for never; missing before it. */ expires_at?: string | null; /** CIV-5323: run by a script, not a person (set on the MCP page); missing before it, read as no. */ automated?: boolean; /** CIV-5529: the link's calls per app (client name as logged); missing before it. */ apps?: { client: string | null; calls: number }[] }
export interface McpTesterCall { id: number; at: string; tool: string; question: string | null; question_id?: string | null; ok: number; ms: number }

/** CIV-4626: the calls a day a link gets when it has no cap of its own; the deploy configs' DAILY_CALL_CAP says the same (guard: dailyCap.test.ts). */
export const MCP_DAILY_CALL_CAP_DEFAULT = 300;
/**
 * CIV-5531: the calls a day Generate fills in for each kind, in one place. Defaults only (Ryan: "Keep in mind those limits
 * are defaults only and can be changed for all 3 tiers"): Calls a day stays editable for every kind. Internal is blank, as an
 * Internal link with no cap of its own is unlimited (CIV-4347); External gets the shared cap. Agency staff start at 2,000 (CIV-4353,
 * CIV-7413; Ryan: "I wouldn't want them to easily hit the limit").
 */
export const MCP_DAILY_CAP_BY_KIND: Readonly<Record<McpLinkKind, number | null>> = { internal: null, tester: MCP_DAILY_CALL_CAP_DEFAULT, agency: 2000 };
/** CIV-4819 (Ryan: "why not put tools the first 2 then +X more", then "first 3 actually the +x more after that"): the call log's Tools column shows this many tools, then "+X more". */
export const MCP_CALL_TOOLS_SHOWN = 3;
/** The MCP page's usage chart: the days it can show, ending today (UTC). The local API reads the longest. */
export const MCP_USAGE_DAY_CHOICES = [7, 14, 28] as const;
/**
 * CIV-5978 (Ryan, of the tools chart: "why is it 6? should it be tools with more than x calls in the timeframe the page
 * uses?"): the chart shows each tool with at least this many calls in the days the page's day picker shows. Not asked for:
 * the value 3.
 */
export const MCP_TOOL_CHART_MIN_CALLS = 3;
/** CIV-7285 (Ryan: "what if we only label like 5 of these then the rest show on hover u know"): how many of the tools chart's
 *  dots are named, and how many of those are the most-called; the rest of the names go to the slowest (toolsToName). */
export const MCP_TOOL_CHART_NAMES = 5;
export const MCP_TOOL_CHART_NAMES_MOST_CALLED = 2;
export type McpUsageDayChoice = typeof MCP_USAGE_DAY_CHOICES[number];
/** CIV-2944 (Ryan, 2026-11-25: "do 7 days w a toggle for 14 or 28"); superseded by CIV-5526: it opens on 14 days. */
// CIV-5526 (Ryan: "maybe we make it 14 days by default so they look less empty").
export const MCP_USAGE_DAYS_DEFAULT: McpUsageDayChoice = MCP_USAGE_DAY_CHOICES[1];
export const MCP_USAGE_DAYS: McpUsageDayChoice = MCP_USAGE_DAY_CHOICES[MCP_USAGE_DAY_CHOICES.length - 1];
/**
 * CIV-5591 (Ryan, 2026-12-14: "should we add smth like this to the mcp page at the top too", of the site usage page's Overview
 * tiles): the MCP Analytics page's key figures cover the same longest period as the site's, picked by the page's day choice
 * (7/14/28, MCP_USAGE_DAY_CHOICES). The server reads twice the longest period, for the change vs the one before.
 */
export const MCP_OVERVIEW_DAYS = 28;
/** The most calls per tester the page reads when the server has no daily count yet (the log endpoint's limit). */
export const MCP_USAGE_LOG_LIMIT = 500;
/** CIV-4621 (Ryan: "no need to say ... utc? lol"): the chart counts its days in Toronto time, not UTC. */
export const MCP_USAGE_TIME_ZONE = 'America/Toronto';
/** The Toronto day ("2026-11-22") of a timestamp (an ISO string or a Date), from the shared clock (CIV-6162). */
export function usageDay(at: string | Date): string {
  return localDate((typeof at === 'string' ? new Date(at) : at).getTime(), MCP_USAGE_TIME_ZONE);
}
/** CIV-5978: the first instant of a Toronto day as the ISO time the call logs record (midnight is 04:00 or 05:00 UTC). */
export function usageDayStartIso(day: string): string {
  const edt = `${day}T04:00:00.000Z`;
  return usageDay(edt) === day ? edt : `${day}T05:00:00.000Z`;
}
/** CIV-5978: the start of the last `days` Toronto days, today included: the days the usage tiles show. */
export const usageWindowStartIso = (days: number, today: Date = new Date()): string => usageDayStartIso(shiftDay(usageDay(today), -(days - 1)));
/** A day ("2026-11-22") `by` days later (earlier when negative). */
export function shiftDay(date: string, by: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
}
/** One day's use of the hosted pilot, every tester together; `date` is "2026-11-22" (Toronto time). */
export interface McpUsageDay { date: string; calls: number; questions: number }
/**
 * `complete` is false when the days were added up from the testers' call logs (a server without GET /admin/usage) and a
 * log reached MCP_USAGE_LOG_LIMIT, so its oldest calls are missing.
 */
/** CIV-5502: `byTags`, each set of Include tags' days on its own (absent from a server deployed before it). */
export type McpUsageResponse = { available: true; days: McpUsageDay[]; byTags?: Record<McpTagsKey, McpUsageDay[]>; complete: boolean } | { available: false };

/**
 * Calls and questions per day from call log rows, for a server without the daily count: the same rule as the server's
 * (a question is a non-blank question ID on one day). Days with no calls between the first and last are filled with 0.
 */
export function usageFromCalls(calls: ReadonlyArray<Pick<McpTesterCall, 'at' | 'question_id'>>): McpUsageDay[] {
  const byDay = new Map<string, { calls: number; ids: Set<string> }>();
  for (const c of calls) {
    const date = usageDay(c.at);
    const day = byDay.get(date) ?? { calls: 0, ids: new Set<string>() };
    day.calls++;
    const id = c.question_id?.trim();
    if (id) day.ids.add(id);
    byDay.set(date, day);
  }
  return fillDays([...byDay].map(([date, d]) => ({ date, calls: d.calls, questions: d.ids.size })));
}

/**
 * Days in date order, every day from `from` to `to` ("2026-11-22"; by default the first and last given), a missing one
 * as 0; days outside the bounds are left out.
 */
export function fillDays(days: readonly McpUsageDay[], from?: string, to?: string): McpUsageDay[] {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const first = from ?? sorted[0]?.date, last = to ?? sorted[sorted.length - 1]?.date;
  if (!first || !last) return [];
  const got = new Map(sorted.map(d => [d.date, d]));
  const out: McpUsageDay[] = [];
  for (let t = Date.parse(`${first}T00:00:00Z`); t <= Date.parse(`${last}T00:00:00Z`); t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10);
    out.push(got.get(date) ?? { date, calls: 0, questions: 0 });
  }
  return out;
}

/**
 * A list from a local API answer, or null when the answer has none (CIV-4237 follow-up): a hosted MCP on older code than
 * the page (its deploy failed before migration 0004) answers "available" without the list the page reads, which blanked
 * the whole MCP page.
 */
export function listIn<T>(answer: unknown, key: string): T[] | null {
  if (!answer || typeof answer !== 'object') return null;
  const a = answer as { available?: unknown } & Record<string, unknown>;
  return a.available && Array.isArray(a[key]) ? a[key] as T[] : null;
}

/** One question's calls, for the link card's Calls tab: when it was last asked, and each tool called with how many times and how many failed. */
export interface McpQuestionCalls { key: string; question: string | null; at: string; tools: { tool: string; count: number; failed: number }[] }
/**
 * CIV-4623: a link's calls grouped by question (its question ID, else its text, else a group of calls with none), so a
 * question asked once shows once, with its tool calls beside it. Newest question first; tools in the order first called.
 */
export function groupCallsByQuestion(calls: readonly McpTesterCall[]): McpQuestionCalls[] {
  const groups = new Map<string, McpQuestionCalls>();
  for (const c of [...calls].sort((a, b) => a.at.localeCompare(b.at))) {
    const key = c.question_id?.trim() || c.question?.trim() || '';
    const g = groups.get(key) ?? { key, question: c.question, at: c.at, tools: [] };
    g.at = c.at; g.question = g.question ?? c.question;
    const t = g.tools.find(x => x.tool === c.tool) ?? (g.tools.push({ tool: c.tool, count: 0, failed: 0 }), g.tools[g.tools.length - 1]);
    t.count++; if (!Number(c.ok)) t.failed++;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.at.localeCompare(a.at));
}
