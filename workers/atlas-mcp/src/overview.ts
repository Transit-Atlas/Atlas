import { TAGS_SQL } from '../../../shared/mcpInclude';
import { MCP_OVERVIEW_READ_DAYS, type McpOverviewResponse, type McpOverviewRow } from '../../../shared/mcpOverview';
import { usageDay } from '../../../shared/mcpTesters';
import { usageSince } from './usage';
import { countedCall } from '../../../shared/mcpLinks';

/**
 * CIV-5591: the MCP Analytics page's key figures (shared/mcpOverview.ts works them out). Calls are added up in SQL per UTC
 * hour, link, question ID and Include tags, so the answer stays small; the links with calls before the first hour read
 * tell which links came back.
 */
export const OVERVIEW_SQL = `SELECT substr(c.at,1,13) AS hour, c.tester, c.question_id AS q, ${TAGS_SQL} AS tags, COUNT(*) AS calls FROM calls c LEFT JOIN testers t ON t.name = c.tester WHERE c.at >= ? AND ${countedCall()} GROUP BY hour, c.tester, q, tags`;
export const OVERVIEW_BEFORE_SQL = `SELECT DISTINCT tester FROM calls WHERE at < ? AND ${countedCall('')}`;

export async function readOverview(db: D1Database, now: Date = new Date()): Promise<Extract<McpOverviewResponse, { available: true }>> {
  const since = usageSince(now, MCP_OVERVIEW_READ_DAYS);
  const [rows, before] = await Promise.all([
    db.prepare(OVERVIEW_SQL).bind(since).all<McpOverviewRow>(),
    db.prepare(OVERVIEW_BEFORE_SQL).bind(since).all<{ tester: string }>(),
  ]);
  return { available: true, today: usageDay(now), rows: rows.results.map(r => ({ ...r, calls: Number(r.calls) })), before: before.results.map(r => r.tester) };
}
