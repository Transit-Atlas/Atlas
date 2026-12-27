import { describe, expect, it } from 'vitest';
import { buildStopRoutes } from '../stopRoutes';
import { endsOnlyAtStation } from '../endOnlyStationLines';
import { PERIOD_KEYS } from '../rules/periods';

// Community Transit 904 at Marysville Cedar and Grove: on weekday afternoons all its buses end at Bay 2 (419), the station's other platform.
const feature = { type: 'Feature', geometry: null, properties: { routeId: '904', routeShortName: '904', routeLongName: '', routeType: 3, agencySlug: 'communitytransit', day: 'Weekday', directionId: 0, headsign: 'Marysville Park & Ride', stopOrder: ['1', '419'], arriveOnlyStops: ['419'], stopHeadways: { 1: 30, 419: 30 }, headway: 30, headwayByPeriod: { pmPeak: 30 }, departuresByHour: { 15: 2, 16: 2, 17: 2, 18: 2 } } };
const routes = (stopId: string, period: 'pmPeak' | 'amPeak' = 'pmPeak') => buildStopRoutes({
  siblingIdsByAgency: { communitytransit: new Set(['419', '2883']) }, routesByAgency: { communitytransit: new Set(['904']) },
  routePeriodBitsByAgency: { communitytransit: new Map([['904', [2 ** (PERIOD_KEYS.length * 3) - 1]]]) } as never,
  layers: { communitytransit: { type: 'FeatureCollection', features: [feature] } as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period,
  clicked: { slug: 'communitytransit', stopId, ownIds: new Set([stopId]) },
}).map(r => r.shortName);

describe('a station line whose buses only end there (CIV-7668)', () => {
  it("isn't brought to another platform's card in that part of the day", () => {
    expect(routes('2883')).toEqual([]);
  });
  it('stays on the card that already listed it', () => {
    expect(routes('419')).toEqual(['904']);
  });
  it.each([
    ['BART Green at Berryessa', 'bart', '6', 'S50-2', ['Weekday|evening', 'Saturday|evening', 'Sunday|evening']],
    ['Community Transit 901 at Cathcart', 'communitytransit', '901', '3446 3449 3469', ['Weekday|midday', 'Weekday|pmPeak', 'Weekday|evening']],
    ['Community Transit 166 at Cathcart', 'communitytransit', '166', '3446 3447 3469', ['Weekday|late']],
    ['Community Transit 904 at Marysville', 'communitytransit', '904', '2883', ['Weekday|pmPeak', 'Weekday|evening']],
    ['Community Transit 907 at Stanwood I-5', 'communitytransit', '907', '531', ['Weekday|pmPeak']],
    ['Community Transit 908 at Snohomish', 'communitytransit', '908', '1349', ['Weekday|pmPeak', 'Weekday|evening']],
    ['OC Transpo 302 at St-Laurent', 'octranspo', '302', 'EB990 EB995', ['Weekday|midday']],
    ['OC Transpo 406 at Limebank', 'octranspo', '406', 'RR990', ['Weekday|pmPeak']],
    ['TTC 87 at Main Street', 'ttc', '87', '13735 13736', ['Sunday|overnight']],
    ['TTC 506 at Main Street', 'ttc', '506', '13735 13736', ['Sunday|overnight']],
    ['Valley Metro SME at 24th St/Baseline', 'valleymetro', 'SME', '183 306 9560 9561', ['Weekday|pmPeak']],
    ['Valley Metro 70 at 24th St/Baseline', 'valleymetro', '70', '183 9137 9560 9561', ['Saturday|late', 'Sunday|late']],
    ['Valley Metro 30 at 24th St/Baseline', 'valleymetro', '30', '183 306 9560 9561', ['Sunday|late']],
  ])('leaves off %s', (_name, slug, route, stops, when) => {
    for (const stopId of stops.split(' ')) for (const at of when) {
      const [day, period] = at.split('|');
      expect(endsOnlyAtStation({ slug, stopId }, slug, route, day, period)).toBe(true);
    }
  });
  it('is only the named route, platform, day and part of the day', () => {
    const at = { slug: 'communitytransit', stopId: '2883' };
    expect(endsOnlyAtStation(at, 'communitytransit', '904', 'Weekday', 'pmPeak')).toBe(true);
    expect(endsOnlyAtStation(at, 'communitytransit', '904', 'Weekday', 'amPeak')).toBe(false);
    expect(endsOnlyAtStation(at, 'communitytransit', '201', 'Weekday', 'pmPeak')).toBe(false);
    expect(endsOnlyAtStation(undefined, 'communitytransit', '904', 'Weekday', 'pmPeak')).toBe(false);
  });
});
