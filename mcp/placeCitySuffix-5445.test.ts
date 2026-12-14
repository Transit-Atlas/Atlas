/**
 * CIV-5445 (Atlas-Internal#1696): routes_near found no match for "King and James, Hamilton" while "King and James" worked:
 * the city was read as a third street. A trailing city, region or agency word is dropped where the place as typed finds
 * nothing; stop_frequency, stop_now and transfer_waits read places through matchStopPlace, which does the same.
 */
import { NEARBY_SEARCH_METERS } from '../shared/rules/limits';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { withoutPlaceSuffix } from './atlasData/stopsNear';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const NAMES = ['King St East at James St North', 'King St West at Bay St North', 'Hamilton St at Main St'];
const stopFeatures = NAMES.map((stopName, i) => ({ geometry: { type: 'Point', coordinates: [-79.86 + i * 0.01, 43.25] }, properties: { stopId: `s${i}`, stopName, routeIds: ['29'] } }));
const AGENCY = { slug: 'hsr', name: 'Hamilton Street Railway', region: 'Ontario', cities: ['Hamilton, Ontario', 'Stoney Creek, Ontario'], lastFeedExpiry: '20271231', center: [43.25, -79.86] as [number, number] };

async function setup() {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { hsr: { shortName: 'HSR', parentAgency: null } }, files: { hsr: JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) } }));
  return { data, a: (await data.findAgency('HSR'))! };
}

describe('a place typed with its city or agency after a comma (CIV-5445)', () => {
  it('drops trailing city, region, agency and code parts, and nothing else', () => {
    expect(withoutPlaceSuffix(AGENCY, 'King and James, Hamilton')).toBe('King and James');
    expect(withoutPlaceSuffix(AGENCY, 'King and James, Stoney Creek, Ontario')).toBe('King and James');
    expect(withoutPlaceSuffix(AGENCY, 'King and James, Hamilton, ON')).toBe('King and James');
    expect(withoutPlaceSuffix(AGENCY, 'King and James, HSR')).toBe('King and James');
    expect(withoutPlaceSuffix(AGENCY, 'King, Bay')).toBe('King, Bay');
    expect(withoutPlaceSuffix(AGENCY, 'King and James, ON')).toBe('King and James, ON');
    expect(withoutPlaceSuffix(AGENCY, 'Hamilton')).toBe('Hamilton');
  });

  it('routes_near finds the corner with the city typed', async () => {
    const { data, a } = await setup();
    const bare = await data.routesNear(a, 'King and James', NEARBY_SEARCH_METERS, async r => r.span);
    const withCity = await data.routesNear(a, 'King and James, Hamilton', NEARBY_SEARCH_METERS, async r => r.span);
    expect(withCity.matchedStops).toEqual(['King St East at James St North']);
    expect(withCity.routes.map(r => r.route)).toEqual(bare.routes.map(r => r.route));
  });

  it('the stop tools match the same stop with the city typed', async () => {
    const { data, a } = await setup();
    expect((await data.matchStopPlace(a, 'King and James, Hamilton')).matched).toBe('King St East at James St North');
  });

  it('a place whose own words name the city keeps them where they match a stop', async () => {
    const { data, a } = await setup();
    expect((await data.matchStopPlace(a, 'Hamilton St, Main')).matched).toBe('Hamilton St at Main St');
  });
});
