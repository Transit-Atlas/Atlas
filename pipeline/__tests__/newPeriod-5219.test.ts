import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { acceptNewPeriod, acceptRecordedNewPeriod, type GateFlag } from '../releaseDiff.js';
import { isNewStartedPeriod, schedulePeriodAt, type SchedulePeriod } from '../schedulePeriod.js';
import { HELD_FEED_ARCHIVE_PREFIX, heldFeedArchiveKey } from '../heldFeedArchive.js';
import type { GtfsCalendar } from '../../types/gtfs.js';

// CIV-5219 (Ryan, 2026-12-12: "But 1"): a headway-shift passes as yellow, listed, when the new schedule has a
// different date range from the live one and has started; the same schedule re-read still holds for him.

/** A period as a weekday and a weekend service, the way agencies publish one. */
const period = (id: string, start: string, end: string): GtfsCalendar[] => [
  { service_id: `${id}-wk`, monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: start, end_date: end },
  { service_id: `${id}-we`, monday: '0', tuesday: '0', wednesday: '0', thursday: '0', friday: '0', saturday: '1', sunday: '1', start_date: start, end_date: end },
];
const tripsFor = (calendar: GtfsCalendar[]) => calendar.map(row => ({ service_id: row.service_id, route_id: 'R1' }));
const at = (ymd: string) => new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}T12:00:00Z`);
const read = (calendar: GtfsCalendar[], ymd: string): SchedulePeriod | null => schedulePeriodAt(calendar, [], tripsFor(calendar), at(ymd));
const red: GateFlag = { slug: 'vail-transit', flag: 'headway-shift', level: 'red', message: '4 of 9 routes shift' };

describe('the new-schedule rule on the past holds (CIV-5219 count, run 49016875902)', () => {
  it('TANK 11-07 passes: the live period ended 11-06 and the new one started 11-07', () => {
    const live = read(period('fall', '20260714', '20261106'), '20261101');
    const next = read(period('winter', '20261107', '20270319'), '20261107');
    expect(live).toEqual({ start: '20260714', end: '20261106' });
    expect(isNewStartedPeriod(live, next, '20261107')).toBe(true);
  });

  it('Vail passes: the winter period in the same feed has started while the live figures came from fall', () => {
    // Vail-shaped, dates illustrative: one feed carries fall and winter; the live refresh (12-03) read fall.
    const feed = [...period('fall', '20260825', '20261206'), ...period('winter', '20261207', '20270418')];
    const live = read(feed, '20261203');
    const next = read(feed, '20261208');
    expect(live).toEqual({ start: '20260825', end: '20261206' });
    expect(next).toEqual({ start: '20261207', end: '20270418' });
    expect(isNewStartedPeriod(live, next, '20261208')).toBe(true);
  });

  it('RTC Southern Nevada 11-23 stays held: both zips read the same period (a Thanksgiving-week artefact)', () => {
    const live = read(period('year', '20260823', '20270821'), '20261116');
    const next = read(period('year', '20260823', '20270821'), '20261123');
    expect(isNewStartedPeriod(live, next, '20261123')).toBe(false);
  });

  it('Whistler 11-16 passes although its fall period ran to 11-22: the winter one had started', () => {
    const live = read(period('fall', '20261031', '20261122'), '20261110');
    const next = read(period('winter', '20261115', '20270417'), '20261116');
    expect(isNewStartedPeriod(live, next, '20261116')).toBe(true);
  });

  it('a new period that has not started stays held', () => {
    expect(isNewStartedPeriod({ start: '20260101', end: '20261231' }, { start: '20261220', end: '20270601' }, '20261212')).toBe(false);
  });

  it('an unreadable period stays held', () => {
    expect(isNewStartedPeriod(null, { start: '20261101', end: '20270601' }, '20261212')).toBe(false);
    expect(isNewStartedPeriod({ start: '20261101', end: '20270601' }, null, '20261212')).toBe(false);
  });
});

describe('acceptNewPeriod', () => {
  const source = { live: '20260825-20261206', next: '20261207-20270418' };

  it('turns only that agency\'s red headway-shift yellow and names both periods', () => {
    const drop: GateFlag = { slug: 'vail-transit', flag: 'drop', level: 'red', message: 'stops fell' };
    const [shift, other, elsewhere] = acceptNewPeriod([red, drop, { ...red, slug: 'tarc' }], 'vail-transit', source);
    expect(shift.level).toBe('yellow');
    expect(shift.message).toContain('20261207-20270418');
    expect(shift.message).toContain('live 20260825-20261206');
    expect(other.level).toBe('red');
    expect(elsewhere.level).toBe('red');
  });

  it('publish keeps the recorded pass only while that refresh is the agency\'s current one', () => {
    const recorded = { ...source, refreshedAt: '2026-12-08' };
    expect(acceptRecordedNewPeriod([red], [{ slug: 'vail-transit', lastRefreshedAt: '2026-12-08', newPeriodMatch: recorded }])[0].level).toBe('yellow');
    expect(acceptRecordedNewPeriod([red], [{ slug: 'vail-transit', lastRefreshedAt: '2026-12-15', newPeriodMatch: recorded }])[0].level).toBe('red');
    expect(acceptRecordedNewPeriod([red], [{ slug: 'vail-transit', lastRefreshedAt: '2026-12-08' }])[0].level).toBe('red');
  });
});

describe('held zips are kept apart from published ones', () => {
  it('a held zip\'s key is never under gtfs/archive/, which reprocess and archive selection read', () => {
    expect(heldFeedArchiveKey('vail-transit', '20270418-abc')).toBe('gtfs/held/vail-transit/20270418-abc.zip');
    expect(HELD_FEED_ARCHIVE_PREFIX.startsWith('gtfs/archive')).toBe(false);
  });

  it('refresh archives the zip on a refusal, before returning', () => {
    const src = readFileSync(new URL('../refresh/refreshAgency.ts', import.meta.url), 'utf8');
    const refusal = src.slice(src.indexOf('if (dropRefusal) {'), src.indexOf("return { summary: `refused (${dropRefusal})`"));
    expect(refusal).toContain('r2PutArchive(heldKey');
    expect(refusal).toContain('heldFeedArchiveKey(');
  });
});
