import { describe, expect, it, vi } from 'vitest';
import { callLogCutoff, deleteOldCalls, DELETE_OLD_CALLS_SQL } from './retention';
import { MCP_CALL_LOG_RETENTION_MONTHS } from '../../../shared/rules/limits';
import { MCP_LINK_KIND_KEPT } from '../../../shared/mcpLinks';

// #1691: Ryan picked a fixed 12 months for the MCP call log.
describe('call log retention', () => {
  it('keeps 12 months', () => {
    expect(MCP_CALL_LOG_RETENTION_MONTHS).toBe(12);
    expect(callLogCutoff(new Date('2026-11-22T03:17:00Z'))).toBe('2025-11-22T03:17:00.000Z');
  });
  it('falls to the month’s last day where the day is missing', () => {
    expect(callLogCutoff(new Date('2028-02-29T00:00:00Z'))).toBe('2027-02-28T00:00:00.000Z');
    expect(callLogCutoff(new Date('2026-03-31T12:00:00Z'), 1)).toBe('2026-02-28T12:00:00.000Z');
  });
  it('deletes calls stamped before the cutoff', async () => {
    const run = vi.fn().mockResolvedValue({ meta: { changes: 3 } });
    const bind = vi.fn().mockReturnValue({ run });
    const prepare = vi.fn().mockReturnValue({ bind });
    expect(await deleteOldCalls({ prepare } as unknown as D1Database, new Date('2026-11-22T00:00:00Z'))).toBe(3);
    expect(prepare).toHaveBeenCalledWith(DELETE_OLD_CALLS_SQL);
    expect(bind).toHaveBeenCalledWith('2025-11-22T00:00:00.000Z', MCP_LINK_KIND_KEPT);
  });


  // CIV-4222 (Ryan, 2026-12-05: "I think sure 12 months for external and infinitely for internal"; picked a per-link tickbox).
  it('never deletes an Internal link\'s calls (its kind, CIV-4237)', () => {
    expect(DELETE_OLD_CALLS_SQL).toMatch(/AND tester NOT IN \(SELECT name FROM testers WHERE kind = \?\)$/);
    expect(MCP_LINK_KIND_KEPT).toBe('internal');
  });
});
