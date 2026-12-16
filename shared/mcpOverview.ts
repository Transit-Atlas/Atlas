/**
 * CIV-5591 (Ryan, 2026-12-14, on the site usage page's Overview tiles: "This is good - should we add smth like this to the mcp
 * page at the top too"): the MCP Analytics page's key figures, from the hosted call log alone. The log has no session, so:
 * - Links used (the site's visitors): the links with calls.
 * - Questions (visits): a non-blank question ID on one Toronto day, the usage chart's rule (usageFromCalls).
 * - Tool calls (page views): the calls.
 * - Calls per question (time per visit): calls ÷ questions.
 * - Returning links (returning visitors): links that came back: calls on a day in the period after a
 *   day with calls, in the period or before it (as the site counts a returning visitor), so a longer period never shows fewer.
 * The server sends its calls added up per UTC hour, link, question ID and Include tags (Toronto days start on a whole UTC
 * hour, so an hour never straddles two), plus the links with calls before its first row; the page works out the figures
 * for the tags picked here.
 */
import { included, type McpInclude, type McpTagsKey } from './mcpInclude';
import { MCP_OVERVIEW_DAYS, MCP_OVERVIEW_SHORTER_DAYS, shiftDay, usageDay } from './mcpTesters';

/** One row of the server's read: `hour` is the call's UTC hour ("2026-11-22T10"), `q` its question ID. */
export interface McpOverviewRow { hour: string; tester: string; q: string | null; tags: McpTagsKey | null; calls: number }
/** `today` is the server's Toronto day; `before`, the links with calls before the first hour read. */
export type McpOverviewResponse = { available: true; today: string; rows: McpOverviewRow[]; before: string[] } | { available: false };

/** The server reads this many days: the main period and the one before it, for the change. */
export const MCP_OVERVIEW_READ_DAYS = MCP_OVERVIEW_DAYS * 2;

export interface McpOverviewTotals { links: number; questions: number; calls: number; perQuestion: number; returning: number }
export interface McpOverviewFigures { days: number; shorterDays: number; main: McpOverviewTotals; shorter: McpOverviewTotals; previous: McpOverviewTotals }

/** A row's Toronto day. */
export const overviewRowDay = (row: Pick<McpOverviewRow, 'hour'>): string => usageDay(`${row.hour}:00:00Z`);

/**
 * One period's figures, its days `from` to `to` (Toronto days, both kept). Questions are counted within each tags set and
 * added up, as the usage chart adds its tag sets (usageDaysFor), so the two agree.
 */
function totals(rows: readonly (McpOverviewRow & { day: string })[], before: ReadonlySet<string>, from: string, to: string): McpOverviewTotals {
  const inside = rows.filter(r => r.day >= from && r.day <= to);
  const firstDay = new Map<string, string>();
  for (const r of rows) if (r.day < (firstDay.get(r.tester) ?? '9')) firstDay.set(r.tester, r.day);
  const cameBack = new Set(inside.filter(r => before.has(r.tester) || r.day > firstDay.get(r.tester)!).map(r => r.tester));
  const links = new Set(inside.map(r => r.tester));
  const questions = new Map<string, Set<string>>();
  for (const r of inside) {
    const id = r.q?.trim();
    if (!id) continue;
    const key = r.tags ?? '';
    questions.set(key, (questions.get(key) ?? new Set()).add(`${r.day}|${id}`));
  }
  const q = [...questions.values()].reduce((n, s) => n + s.size, 0);
  const calls = inside.reduce((n, r) => n + r.calls, 0);
  return { links: links.size, questions: q, calls, perQuestion: q > 0 ? calls / q : 0, returning: cameBack.size };
}

/** The tiles' figures for the tags picked: the main period ending today, its last days, and the same length just before. */
export function overviewFigures(data: { today: string; rows: readonly McpOverviewRow[]; before: readonly string[] }, picked: readonly McpInclude[]): McpOverviewFigures {
  const rows = data.rows.filter(r => included(picked, r.tags)).map(r => ({ ...r, day: overviewRowDay(r) }));
  const before = new Set(data.before);
  const first = shiftDay(data.today, -(MCP_OVERVIEW_DAYS - 1));
  return {
    days: MCP_OVERVIEW_DAYS,
    shorterDays: MCP_OVERVIEW_SHORTER_DAYS,
    main: totals(rows, before, first, data.today),
    shorter: totals(rows, before, shiftDay(data.today, -(MCP_OVERVIEW_SHORTER_DAYS - 1)), data.today),
    previous: totals(rows, before, shiftDay(first, -MCP_OVERVIEW_DAYS), shiftDay(first, -1)),
  };
}
