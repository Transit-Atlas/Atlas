import { MCP_USAGE_DAYS, shiftDay, usageDay, usageFromCalls, type McpUsageDay } from '../../../shared/mcpTesters';

/**
 * The MCP page's usage chart (Ryan, 2026-11-22: "The MCP page could also have a chart for the usage at the bottom",
 * then "Do both"): calls and questions per day, every tester together. CIV-4621: days are Toronto days, so the rows are
 * read raw and counted by the shared rule (usageFromCalls), the same one the local API's fallback uses. A question is a
 * question ID on one day (#1709), so counting distinct IDs within each day matches the testers list; a blank ID is no
 * question (#1706).
 */
export const USAGE_SQL = 'SELECT at, question_id FROM calls WHERE at >= ?';

/** The first moment read: midnight UTC a day before the first Toronto day needed, which is never later than it starts. */
export function usageSince(now: Date, days: number = MCP_USAGE_DAYS): string {
  return `${shiftDay(usageDay(now), -days)}T00:00:00.000Z`;
}

export async function usageByDay(db: D1Database, now: Date = new Date(), days: number = MCP_USAGE_DAYS): Promise<McpUsageDay[]> {
  const rows = await db.prepare(USAGE_SQL).bind(usageSince(now, days)).all<{ at: string; question_id: string | null }>();
  const first = shiftDay(usageDay(now), -(days - 1));
  return usageFromCalls(rows.results.filter(r => usageDay(r.at) >= first));
}
