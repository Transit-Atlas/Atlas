/**
 * CIV-5547 (Strategy on CIV-5065, NC State Wolfline 2026-12-14; TARC's school-year switches the same way): the release gate
 * held a feed whose own calendar switched to break service (weekday trips 678 -> 270) because the same file, read for a
 * new week, showed a headway-shift. A same-file calendar switch now goes through as yellow; a drop still holds.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { acceptCalendarSwitch, isSameFeedCalendarSwitch, type GateFlag } from '../releaseDiff';

const red = (flag: string) => ({ slug: 'ncsu-wolfline', flag, level: 'red', detail: '' }) as unknown as GateFlag;

describe('same-feed calendar switch (CIV-5547)', () => {
  it('is the same file read for another week', () => {
    expect(isSameFeedCalendarSwitch({ liveDigest: 'a1b2c3d4e5f60718', nextDigest: 'a1b2c3d4e5f60718', liveWeek: '20261207', nextWeek: '20261214' })).toBe(true);
  });
  it('is not a new file, the same week, or an unknown live file', () => {
    expect(isSameFeedCalendarSwitch({ liveDigest: 'a1b2c3d4e5f60718', nextDigest: 'ffffffffffffffff', liveWeek: '20261207', nextWeek: '20261214' })).toBe(false);
    expect(isSameFeedCalendarSwitch({ liveDigest: 'a1b2c3d4e5f60718', nextDigest: 'a1b2c3d4e5f60718', liveWeek: '20261214', nextWeek: '20261214' })).toBe(false);
    expect(isSameFeedCalendarSwitch({ liveDigest: null, nextDigest: 'a1b2c3d4e5f60718', liveWeek: '20261207', nextWeek: '20261214' })).toBe(false);
    expect(isSameFeedCalendarSwitch({ liveDigest: 'a1b2c3d4e5f60718', nextDigest: 'a1b2c3d4e5f60718', liveWeek: null, nextWeek: '20261214' })).toBe(false);
  });
  it('is a new file holding the same timetable (trips and stop times), read for another week: Passio republishes monthly', () => {
    const passio = { liveDigest: 'a1b2c3d4e5f60718', nextDigest: 'ffffffffffffffff', liveWeek: '20261207', nextWeek: '20270111' };
    expect(isSameFeedCalendarSwitch({ ...passio, liveTimetableKey: '0fba669f08161fbe', nextTimetableKey: '0fba669f08161fbe' })).toBe(true);
    // New trips or times are a changed feed, held as before; an unknown timetable never matches.
    expect(isSameFeedCalendarSwitch({ ...passio, liveTimetableKey: '0fba669f08161fbe', nextTimetableKey: '1111111111111111' })).toBe(false);
    expect(isSameFeedCalendarSwitch({ ...passio, liveTimetableKey: null, nextTimetableKey: null })).toBe(false);
  });
  it('is not a change to our watched-speed list alone, whose key the saved week ends with (CIV-8149)', () => {
    const same = { liveDigest: 'a1b2c3d4e5f60718', nextDigest: 'a1b2c3d4e5f60718' };
    const week = (live: string, next: string) => isSameFeedCalendarSwitch({ ...same, liveWeek: live, nextWeek: next });
    expect(week('99e3540062e23929+w04456a84', '99e3540062e23929+w11111111')).toBe(false); // edited
    expect(week('99e3540062e23929', '99e3540062e23929+w04456a84')).toBe(false); // added
    expect(week('99e3540062e23929+w04456a84', '99e3540062e23929')).toBe(false); // removed
    // A watched agency's own calendar moving still goes through, whether or not the list changed too.
    expect(week('55a0d259353081a9+w670b4348', 'ab2ec083486e82a6+w670b4348')).toBe(true);
    expect(week('55a0d259353081a9', 'ab2ec083486e82a6+w670b4348')).toBe(true);
  });
  it('lets the headway-shift through as yellow and keeps a drop red', () => {
    const out = acceptCalendarSwitch([red('headway-shift'), red('drop')], 'ncsu-wolfline', { live: '20261207', next: '20261214' });
    expect(out.find(f => f.flag === 'headway-shift')?.level).toBe('yellow');
    expect(out.find(f => f.flag === 'drop')?.level).toBe('red');
  });
  it('refresh checks it on a red headway-shift, comparing the live archive key with this zip and the service weeks', () => {
    const src = readFileSync(join(process.cwd(), 'pipeline/refresh/refreshAgency.ts'), 'utf8');
    expect(src).toMatch(/isSameFeedCalendarSwitch\(\{\s*liveDigest: rawArchiveKeyDigest\(agencyBeforeRebuild\.lastRawArchiveKey\), nextDigest: feedDigest,\s*liveWeek: agencyBeforeRebuild\.lastServiceWeek, nextWeek: serviceWeek,/);
  });
});
