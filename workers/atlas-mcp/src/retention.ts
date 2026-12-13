import { MCP_CALL_LOG_RETENTION_MONTHS } from '../../../shared/rules/limits';
import { MCP_LINK_KIND_KEPT } from '../../../shared/mcpLinks';


/**
 * #1691: the call log keeps MCP_CALL_LOG_RETENTION_MONTHS (12), then the daily cron deletes older calls. Calls are
 * stamped with ISO times (`at`), so a string comparison against the cutoff's ISO time finds them.
 */
export function callLogCutoff(now: Date, months = MCP_CALL_LOG_RETENTION_MONTHS): string {
  const d = new Date(now.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  // Keep the day where the month has it; Feb 29 or a 31st falls to that month's last day.
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}

/**
 * Deletes calls older than the retention period, except an Internal link's (CIV-4222, Ryan, 2026-12-05: "I think sure 12
 * months for external and infinitely for internal"; since CIV-4237 the link's kind, testers.kind); returns how many went.
 */
export const DELETE_OLD_CALLS_SQL = 'DELETE FROM calls WHERE at < ? AND tester NOT IN (SELECT name FROM testers WHERE kind = ?)';
export async function deleteOldCalls(db: D1Database, now: Date): Promise<number> {
  const res = await db.prepare(DELETE_OLD_CALLS_SQL).bind(callLogCutoff(now), MCP_LINK_KIND_KEPT).run();
  return res.meta.changes ?? 0;
}
