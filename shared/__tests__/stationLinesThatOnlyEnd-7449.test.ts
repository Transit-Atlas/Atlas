import { describe, expect, it } from 'vitest';
import { buildStopRoutes } from '../stopRoutes';
import { PERIOD_KEYS } from '../rules/periods';

// Community Transit 904 at Marysville Cedar and Grove: on weekday afternoons all its buses end at Bay 2 (419), the station's other platform.
// CIV-7668 left it off by name; the saved leaving hours (CIV-7449) do it for every route like it.
const feature = { type: 'Feature', geometry: null, properties: { routeId: '904', routeShortName: '904', routeLongName: '', routeType: 3, agencySlug: 'communitytransit', day: 'Weekday', directionId: 0, headsign: 'Marysville Park & Ride', stopOrder: ['1', '419'], arriveOnlyStops: ['419'], stopHeadways: { 1: 30, 419: 30 }, headway: 30, headwayByPeriod: { pmPeak: 30 }, departuresByHour: { 15: 2, 16: 2, 17: 2, 18: 2 } } };
const routes = (stopId: string, texts: Record<string, string[]> | undefined, period: 'pmPeak' | 'amPeak' = 'pmPeak') => buildStopRoutes({
  siblingIdsByAgency: { communitytransit: new Set(['419', '2883']) }, routesByAgency: { communitytransit: new Set(['904']) },
  routePeriodBitsByAgency: { communitytransit: new Map([['904', [2 ** (PERIOD_KEYS.length * 3) - 1]]]) } as never,
  leavingByAgency: { communitytransit: { hours: texts && { 904: texts }, stationOf: () => 'cedgrv' } },
  layers: { communitytransit: { type: 'FeatureCollection', features: [feature] } as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period,
  clicked: { slug: 'communitytransit', stopId, ownIds: new Set([stopId]) },
}).map(r => r.shortName);

describe('a station line whose buses only end there (CIV-7449, CIV-7668)', () => {
  it("is on no platform's card when none of its buses leaves in that part of the day", () => {
    for (const stop of ['419', '2883']) expect(routes(stop, { 419: ['', '', ''] })).toEqual([]);
  });
  it('is on every platform\'s card when one leaves from any of them', () => {
    for (const stop of ['419', '2883']) expect(routes(stop, { 419: ['', '', ''], 2883: ['g1', '', ''] })).toEqual(['904']);
  });
  it('legitimate: stays where a bus leaves only on another weekday (OC Transpo 302 at St-Laurent), or the hours aren\'t saved', () => {
    expect(routes('2883', { 419: ['g?', '', ''] })).toEqual(['904']);
    expect(routes('2883', undefined)).toEqual(['904']);
  });
});
