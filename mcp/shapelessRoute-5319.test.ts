/**
 * CIV-5319 (Atlas-Internal#1664): Pittsburgh's MI and DQI inclines have no shape in the feed, so Atlas publishes them as
 * Points (noRouteShape). The MCP's stores kept LineStrings only, so the inclines were missing (and "MI" fell through to
 * another route, #1663), and each such Point was read as a stop with id "undefined".
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { isRouteFeature, isStopFeature } from '../shared/routeGeometry';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lines = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
// The incline: one of the fixture's route features as Pittsburgh publishes a shapeless route.
const incline = { ...FIXTURE.features[0], geometry: { type: 'Point', coordinates: [-80.01, 40.43] }, properties: { ...FIXTURE.features[0].properties, routeId: 'MI', routeShortName: 'MI', routeLongName: 'Monongahela Incline', routeType: 7, noRouteShape: true } };
const stop = { geometry: { type: 'Point', coordinates: [-80.0, 40.44] }, properties: { stopId: 's1', stopName: 'Station Square', routeIds: ['MI'] } };
const AGENCY = { slug: 'prt', name: 'Pittsburgh Regional Transit', region: 'Pennsylvania', cities: ['Pittsburgh'], lastFeedExpiry: '20270220', center: [40.44, -80.0] as [number, number] };

describe('a route with no shape is still a route to the MCP (CIV-5319)', () => {
  it('tells a shapeless route Point from a stop', () => {
    expect(isRouteFeature(incline as never)).toBe(true);
    expect(isStopFeature(incline as never)).toBe(false);
    expect(isRouteFeature(stop as never)).toBe(false);
    expect(isStopFeature(stop as never)).toBe(true);
    expect(isRouteFeature(lines[0] as never)).toBe(true);
  });

  it('Pittsburgh "MI" is the Monongahela Incline, with figures, and no stop reads "undefined"', async () => {
    const store = memoryStore({ catalog: [AGENCY], files: { prt: JSON.parse(JSON.stringify([...lines, incline, stop])) } });
    expect((await store.routeFeatures('prt'))!.some(f => f.properties.routeShortName === 'MI')).toBe(true);
    expect((await store.stops('prt'))!.map(s => s.id)).toEqual(['s1']);
    const data = await import('./atlasData');
    data.useStore(store);
    const a = (await data.findAgency('Pittsburgh Regional Transit'))!;
    const rows = await data.routeList(a, 'Weekday');
    const mi = data.findRoute(rows, 'MI')!;
    expect(mi.shortName).toBe('MI');
    const r = await data.routeWithRows(a, 'Weekday', mi);
    expect(r).toBeTruthy();
  });
});
