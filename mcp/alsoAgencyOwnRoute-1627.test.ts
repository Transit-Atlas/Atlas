/**
 * Transit-Atlas/Atlas-Internal#1627 (CIV-5268): combined_frequency for TTC with MiWay and GO dropped TTC's 49 from Kipling
 * Station to Dundas St West at Aukland Rd, and read MiWay's Aukland stops as leaving Kipling (the two ends are ~300 m apart).
 */
import { describe, expect, it } from 'vitest';
import { missingAgencies, nearerTo } from './tripData';
import { withAgencyRoutes } from './oneWayStops';

const stop = (name: string, lat: number, lon: number) => ({ id: name, name, lat, lon, routeIds: [] });
const kipling = [{ lat: 43.63747, lon: -79.53581 }], aukland = [{ lat: 43.63829, lon: -79.53796 }];
type Read = Parameters<typeof withAgencyRoutes>[0];
const read = (routes: Array<[string, string]>): Read => ({
  from: routes.map(([n]) => `${n} from`), to: [], fromAll: routes.map(([n]) => `${n} from`), toAll: [], readOn: null,
  byRoute: new Map(routes.map(([n]) => [n, [{ start: 420, minutes: 3 }]])),
  routeIdsOf: new Map(routes.map(([n, slug]) => [n, { slug, ids: new Set([n]) }])),
  fromIds: new Set(), toIds: new Set(), routeShortNames: new Map(), scheduleEnds: null, noDirectTrip: !routes.length, noTimetable: [], oneWayStops: [],
} as unknown as Read);

describe('a stop a short walk from both ends counts for the nearer one (#1627)', () => {
  it("MiWay's Dundas at Aukland stop is not a Kipling stop", () => {
    const stops = [stop('Kipling Terminal Platform 11', 43.63569, -79.53813), stop('Dundas St At Aukland Rd', 43.63829, -79.53796)];
    expect(nearerTo(stops, kipling, aukland).map(s => s.name)).toEqual(['Kipling Terminal Platform 11']);
    expect(nearerTo(stops, aukland, kipling).map(s => s.name)).toEqual(['Dundas St At Aukland Rd']);
  });
});

describe("each agency asked keeps its own routes (#1627)", () => {
  const agencies = [{ slug: 'ttc' }, { slug: 'miway' }, { slug: 'go' }] as never;
  it('names the agencies a read found no route for', () => {
    expect(missingAgencies(read([['MiWay 1', 'miway']]), agencies)).toEqual(['ttc', 'go']);
    expect(missingAgencies(read([]), [{ slug: 'ttc' }] as never)).toEqual([]);
  });
  it("adds the missing agency's routes from the word-by-word read, and only those", () => {
    const out = withAgencyRoutes(read([['MiWay 1', 'miway']]), read([['TTC 49', 'ttc'], ['MiWay 9', 'miway']]), new Set(['ttc']));
    expect([...out.byRoute.keys()]).toEqual(['MiWay 1', 'TTC 49']);
    expect(out.noDirectTrip).toBe(false);
  });
});
