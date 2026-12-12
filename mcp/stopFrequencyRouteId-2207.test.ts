/**
 * #2207 (CIV-4295): stop_frequency asked for a route by its route id (MBTA "CR-Newburyport", whose name is not its id)
 * answered routeNotFound and then listed every route at the stop. It now finds the route by id, as route_frequency does.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const ROUTE_ID = 'CR-Dufferin';
const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { ...f.properties, routeId: ROUTE_ID } }));
const stopFeatures = [
  { geometry: { type: 'Point', coordinates: [-79.4, 43.7] }, properties: { stopId: '1759', stopName: 'Broadview Ave at Langley Ave', routeIds: [ROUTE_ID] } },
];
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

describe('stop_frequency with a route asked for by its route id (#2207)', () => {
  it('finds the route by id: no routeNotFound, the same answer as asking by its name', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) } }));
    const a = (await data.findAgency('FX'))!;
    const byId = await data.stopFrequency(a, '', 'Weekday', ROUTE_ID, '1759');
    expect('routeNotFound' in byId).toBe(false);
    const byName = await data.stopFrequency(a, '', 'Weekday', '29', '1759');
    expect(byId).toEqual(byName);
    expect('routeNotFound' in (await data.stopFrequency(a, '', 'Weekday', 'nope', '1759'))).toBe(true);
  });
});
