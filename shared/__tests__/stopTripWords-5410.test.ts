import { describe, expect, it } from 'vitest';
import { buildStopRoutes } from '../stopRoutes';
import { tripsByHourWords } from '../keptRowWords';
const plain = (t: string | undefined) => t?.replace(/\u2060/g, '').replace(/[\u00a0\u202f]/g, ' ');
import ripta54json from '../../src/utils/__tests__/fixtures/ripta-54-weekday-dir0.json';

// CIV-5410: without the stop-edges file, a stop card row's trip words counted trips by the hour they leave their first stop.
// RIPTA 54 Greystone at Canal after Smith (17400), weekday midday: its trips start at 2 PM and 3 PM, both pass the stop in
// midday (stopOwnDepartures: 2), and the row read "1 trip from 2–3 PM".
const ripta54 = ripta54json as unknown as GeoJSON.FeatureCollection;
const rows = (period: 'amPeak' | 'midday') => buildStopRoutes({
  siblingIdsByAgency: { ripta: new Set(['17400']) }, routesByAgency: { ripta: new Set(['54']) }, layers: { ripta: ripta54 }, day: 'Weekday', period,
})[0].branches;

describe("a stop card row's trip words count the stop's own trips (CIV-5410)", () => {
  // CIV-6506: the hours hold 1 of the stop's 2 trips, so they can't place both: the row gives the whole period.
  it('midday: Greystone reads its 2 trips at the stop', () => {
    expect(plain(rows('midday').find(r => r.headsign?.includes('Greystone'))?.tripsText)).toBe('2 trips from 9 AM–3 PM');
  });
  it('AM peak, where the first-stop hours already agree, is unchanged', () => {
    expect(plain(rows('amPeak').find(r => r.headsign?.includes('Greystone'))?.tripsText)).toBe('2 trips from 6–7 AM');
  });
  it('without a stop count, words read the first-stop hours as before', () => {
    expect(plain(tripsByHourWords({ 14: 1, 15: 1 }, 'midday', 'none'))).toBe('1 trip from 2–3 PM');
    expect(tripsByHourWords({ 15: 1 }, 'midday', 'none')).toBe('none');
    expect(plain(tripsByHourWords({ 15: 1 }, 'midday', 'none', 1))).toBe('1 trip from 9 AM–3 PM');
  });
});
