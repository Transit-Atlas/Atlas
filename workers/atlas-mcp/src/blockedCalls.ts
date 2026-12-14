import { callLogCutoff } from './retention';
import { MCP_LINK_KIND_KEPT } from '../../../shared/mcpLinks';

/**
 * CIV-5453 (Ryan, 2026-12-13, picked 1 on CIV-5365): each lookup the hosted server turns away (the 30-a-minute limit or
 * the daily cap) adds one to its link's row for that minute in blocked_calls. One row per link per minute with any
 * blocked call; only the link, the minute and the count are stored.
 */
export const BLOCKED_MINUTE_SQL = 'INSERT INTO blocked_calls (tester, minute, count) VALUES (?, ?, 1) ON CONFLICT (tester, minute) DO UPDATE SET count = count + 1';

/** The UTC minute a call falls in, "YYYY-MM-DDTHH:MM", as blocked_calls keys it. */
export const blockedMinute = (at: Date): string => at.toISOString().slice(0, 16);

export function countBlockedCall(db: D1Database, tester: string, at: Date = new Date()): Promise<unknown> {
  return db.prepare(BLOCKED_MINUTE_SQL).bind(tester, blockedMinute(at)).run();
}

/** The blocked counts age out with the call log (retention.ts): after its retention period, an Internal link's kept. */
export const DELETE_OLD_BLOCKED_SQL = 'DELETE FROM blocked_calls WHERE minute < ? AND tester NOT IN (SELECT name FROM testers WHERE kind = ?)';
export async function deleteOldBlocked(db: D1Database, now: Date): Promise<number> {
  const res = await db.prepare(DELETE_OLD_BLOCKED_SQL).bind(blockedMinute(new Date(callLogCutoff(now))), MCP_LINK_KIND_KEPT).run();
  return res.meta.changes ?? 0;
}
