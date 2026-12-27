import { describe, expect, it } from 'vitest';
import { buildStopRoutes } from '../stopRoutes';
import { endsOnlyAtStation } from '../endOnlyStationLines';
import { PERIOD_KEYS } from '../rules/periods';

// OC Transpo 302 at St-Laurent, weekdays from 9 AM to 3 PM: its one bus isn't in the week's timetable, so its hours there aren't known.
const feature = { type: 'Feature', geometry: null, properties: { routeId: '302', routeShortName: '302', routeLongName: '', routeType: 3, agencySlug: 'octranspo', day: 'Weekday', directionId: 0, headsign: 'St-Laurent', stopOrder: ['1', '10014'], stopHeadways: {}, headway: null, headwayByPeriod: {} } };
const routes = (stopId: string, period: 'midday' | 'amPeak' = 'midday') => buildStopRoutes({
  siblingIdsByAgency: { octranspo: new Set(['10014', 'EB990']) }, routesByAgency: { octranspo: new Set(['302']) },
  routePeriodBitsByAgency: { octranspo: new Map([['302', [2 ** (PERIOD_KEYS.length * 3) - 1]]]) } as never,
  leavingByAgency: { octranspo: { hours: { 302: { 10014: ['9?', '', ''] } }, stationOf: () => 'stl' } },
  layers: { octranspo: { type: 'FeatureCollection', features: [feature] } as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period,
  clicked: { slug: 'octranspo', stopId, ownIds: new Set([stopId]) },
}).map(r => r.shortName);

describe("a station line nobody can board, which the leaving hours can't settle (CIV-7668)", () => {
  it("isn't brought to another platform's card in that part of the day", () => {
    expect(routes('EB990')).toEqual([]);
  });
  it('stays on the card that already listed it', () => {
    expect(routes('10014')).toEqual(['302']);
  });
  it.each([
    ['OC Transpo 302 at St-Laurent', 'octranspo', '302', 'EB990 EB995', ['Weekday|midday']],
    ['OC Transpo 406 at Limebank', 'octranspo', '406', 'RR990', ['Weekday|pmPeak']],
    ['TTC 87 at Main Street', 'ttc', '87', '13735 13736', ['Sunday|overnight']],
    ['TTC 506 at Main Street', 'ttc', '506', '13735 13736', ['Sunday|overnight']],
  ])('leaves off %s', (_name, slug, route, stops, when) => {
    for (const stopId of stops.split(' ')) for (const at of when) {
      const [day, period] = at.split('|');
      expect(endsOnlyAtStation({ slug, stopId }, slug, route, day, period)).toBe(true);
    }
  });
  it('is only the named route, platform, day and part of the day', () => {
    const at = { slug: 'octranspo', stopId: 'EB990' };
    expect(endsOnlyAtStation(at, 'octranspo', '302', 'Weekday', 'midday')).toBe(true);
    expect(endsOnlyAtStation(at, 'octranspo', '302', 'Weekday', 'amPeak')).toBe(false);
    expect(endsOnlyAtStation(at, 'octranspo', '406', 'Weekday', 'midday')).toBe(false);
    expect(endsOnlyAtStation(undefined, 'octranspo', '302', 'Weekday', 'midday')).toBe(false);
  });
});
