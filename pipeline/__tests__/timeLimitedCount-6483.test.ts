import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { processAgencyFeeds } from '../agencyFeeds.js';
import { zipDir } from './fixtureZip';
import { endStopListIsOwn } from '../rowHeadline.js';

// CIV-6483: a time-limited row counts its whole day from the headsign's end-stop list. The list is the row's own when
// no other feature shares the headsign (every pattern of it is absorbed into this row); CIV-1069 keeps rejecting it
// when a sibling feature has the extra trips (SEPTA 98 weekday's 4-trip Norristown variant).
describe('end-stop list of a time-limited row (CIV-6483)', () => {
  it('counts every absorbed pattern of a lone row (SEPTA 115 to Airport: 23 trips, 3 on the drawn shape)', () => {
    expect(endStopListIsOwn(23, 3, false)).toBe(true);
  });

  it('counts a lone row whose other pattern has no feature (SEPTA 40 to 2nd-Lombard: 76 trips, 62 on the drawn shape)', () => {
    expect(endStopListIsOwn(76, 62, false)).toBe(true);
  });

  it('stays on its own trips when a sibling feature shares the headsign (SEPTA 98: the main pattern is the sibling\'s)', () => {
    expect(endStopListIsOwn(30, 4, true)).toBe(false);
  });

  it('still accepts a list no longer than the row\'s own, and an empty list never counts', () => {
    expect(endStopListIsOwn(4, 4, true)).toBe(true);
    expect(endStopListIsOwn(3, undefined, true)).toBe(true);
    expect(endStopListIsOwn(0, 3, false)).toBe(false);
  });
});

// The row's period gaps come from the same trips as its day count, never the drawn shape's own few trips.
describe('period gaps of a time-limited row (CIV-6483)', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-03-04T12:00:00Z')); });
  afterAll(() => { vi.useRealTimers(); });

  it('SEPTA 98 weekday to Norristown: 31 trips and no period gap of the 4-trip variant alone (was 161 in the AM peak)', { timeout: 60_000 }, async () => {
    const result = await processAgencyFeeds(await zipDir(join(import.meta.dirname, 'fixtures', 'septa-98')), [], { slug: 'septa-98' } as never);
    const row = JSON.parse(result.geojson).features
      .map((f: { properties: Record<string, any> }) => f.properties)
      .find((p: Record<string, any>) => p.stopId == null && p.day === 'Weekday' && String(p.directionId) === '1');
    expect(row.departuresInDay).toBe(31);
    expect(row.maxGapByPeriod.amPeak).toBeLessThanOrEqual(75);
    expect(row.maxGapByPeriod.evening).toBeLessThanOrEqual(75);
  });
});
