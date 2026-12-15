/**
 * CIV-5866: routes_near found no match for "Union Station Toronto" (the city word is in no TTC stop name) while the
 * exact stop name "1 Front St West-Union Station" worked, and "Jane and Finch" missed the street stops at that corner.
 * placeStops now falls back to the closest word match (bestOverlapStops) where no name holds every part, and a corner
 * keeps every stop named for both streets; stop_frequency's stricter matching is unchanged.
 */
import { NEARBY_SEARCH_METERS } from '../shared/rules/limits';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { bestOverlapStops } from './atlasData/stopsNear';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const STOPS: Array<[string, [number, number]]> = [
  ['1 Front St West-Union Station', [-79.377, 43.645]],
  ['Union Station Streetcar Platform', [-79.38, 43.647]],
  ['Jane St at Finch Ave West', [-79.52, 43.77]],
  ['Jane and Finch Station - Eastbound Platform', [-79.525, 43.775]],
  ['King St West at Bay St', [-79.39, 43.65]],
];
const stopFeatures = STOPS.map(([stopName, coordinates], i) => ({ geometry: { type: 'Point', coordinates }, properties: { stopId: `s${i}`, stopName, routeIds: ['29'] } }));
const AGENCY = { slug: 'ttc', name: 'Toronto Transit Commission', region: 'Ontario', cities: ['Toronto, Ontario'], lastFeedExpiry: '20271231', center: [43.65, -79.38] as [number, number] };

async function setup() {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { ttc: { shortName: 'TTC', parentAgency: null } }, files: { ttc: JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) } }));
  return { data, a: (await data.findAgency('TTC'))! };
}

describe('bestOverlapStops (CIV-5866)', () => {
  const stops = STOPS.map(([name]) => ({ name }));
  it('"Union Station Toronto" finds the Union Station stops', () => {
    expect(bestOverlapStops(stops, 'Union Station Toronto').map(s => s.name)).toEqual(['1 Front St West-Union Station', 'Union Station Streetcar Platform']);
  });
  it('a bogus place, or one word of it missing everywhere, finds none', () => {
    expect(bestOverlapStops(stops, 'Zzz Imaginary Nowhere')).toEqual([]);
    expect(bestOverlapStops(stops, 'Union Zzz Toronto')).toEqual([]);
  });
});

describe('routes_near place matching (CIV-5866)', () => {
  it('"Union Station Toronto" resolves to the Union Station stops and returns routes', async () => {
    const { data, a } = await setup();
    const res = await data.routesNear(a, 'Union Station Toronto', NEARBY_SEARCH_METERS, async r => r.span);
    expect(res.matchedStops).toContain('1 Front St West-Union Station');
    expect(res.routes.map(r => r.route)).toContain('29');
    expect(res.matchedAs).toContain('1 Front St West-Union Station');
  });

  it('the exact stop name behaves as before, with no closest-match note', async () => {
    const { data, a } = await setup();
    const res = await data.routesNear(a, '1 Front St West-Union Station', NEARBY_SEARCH_METERS, async r => r.span);
    expect(res.matchedStops).toEqual(['1 Front St West-Union Station']);
    expect(res.routes.map(r => r.route)).toContain('29');
    expect(res.matchedAs).toBeUndefined();
  });

  it('a bogus place still returns no routes', async () => {
    const { data, a } = await setup();
    const res = await data.routesNear(a, 'Zzz Imaginary Nowhere', NEARBY_SEARCH_METERS, async r => r.span);
    expect(res.matchedStops).toEqual([]);
    expect(res.routes).toEqual([]);
  });

  it('"Jane and Finch" keeps the street stops at the corner beside the station platforms', async () => {
    const { data, a } = await setup();
    const res = await data.routesNear(a, 'Jane and Finch', NEARBY_SEARCH_METERS, async r => r.span);
    expect(res.matchedStops).toContain('Jane St at Finch Ave West');
    expect(res.matchedStops).toContain('Jane and Finch Station - Eastbound Platform');
    expect(res.routes.flatMap(r => r.stops)).toContain('Jane St at Finch Ave West');
  });

  it('stop_frequency matching stays strict for the same place', async () => {
    const { data, a } = await setup();
    expect((await data.matchStopPlace(a, 'Union Station Toronto')).matched).toBeNull();
  });
});
