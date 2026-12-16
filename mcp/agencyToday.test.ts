import { afterEach, describe, expect, it, vi } from 'vitest';
import { agencyTodayIso, todayIso } from './nowClock';
import { endedLongIso } from './toolHelpers';

// An agency's own local today, as the site reads it (shared/feedAvailability agencyTodayYmd): at 8 PM in
// Vancouver it is still the 11th there, though UTC has reached the 12th, so a schedule ending on the 11th
// (or 90 days before it) must not read as ended a day early. No zone given keeps the UTC date.
describe('each agency reads its own today', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  const eveningInVancouver = Date.UTC(2026, 11, 12, 4); // 2026-12-11 20:00 PST, 2026-12-12 in UTC

  it('reads the Vancouver date at 8 PM there, and the UTC date with no zone', () => {
    expect(todayIso('America/Vancouver', eveningInVancouver)).toBe('2026-12-11');
    expect(todayIso(undefined, eveningInVancouver)).toBe('2026-12-12');
    expect(agencyTodayIso('translink', 'America/Vancouver', eveningInVancouver)).toBe('2026-12-11');
  });

  it('falls back to the Live table zone for an agency with no catalog zone', () => {
    // 06:30 UTC is 01:30 Dec 12 in Toronto (EST) and 23:30 Dec 11 in Vancouver (UTC-7 all year since 2026-11-01,
    // so 07:00 UTC would already be midnight there).
    const afterMidnightInToronto = Date.UTC(2026, 11, 12, 6, 30);
    expect(agencyTodayIso('ttc', null, afterMidnightInToronto)).toBe('2026-12-12');
    expect(todayIso('America/Vancouver', afterMidnightInToronto)).toBe('2026-12-11');
  });

  it('does not read a schedule as ended long a day early at 8 PM in Vancouver', () => {
    // 2026-09-12 is exactly 90 days before Vancouver's Dec 11: still shown there, hidden under UTC's Dec 12.
    expect(endedLongIso('2026-09-12', agencyTodayIso('translink', 'America/Vancouver', eveningInVancouver))).toBe(false);
    expect(endedLongIso('2026-09-12', todayIso(undefined, eveningInVancouver))).toBe(true);
  });

  it('keeps the gate fixed day above every zone', () => {
    vi.stubEnv('ATLAS_MCP_TODAY', '2026-12-11');
    expect(todayIso('America/Vancouver', Date.UTC(2026, 11, 20))).toBe('2026-12-11');
    expect(agencyTodayIso('ttc', 'America/Toronto', Date.UTC(2026, 11, 20))).toBe('2026-12-11');
  });
});
