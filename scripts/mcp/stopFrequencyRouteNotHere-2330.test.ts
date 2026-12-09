/**
 * #2330 (CIV-4553): stop_frequency asked for a route the agency runs but that serves none of the stop's stops (TTC 504 at
 * Union Station Streetcar Platform, where 509 and 510 stop) says the route doesn't stop there and names the routes that do,
 * instead of an empty route list beside another route's figures.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../../shared/mcpMemoryStore';
import * as data from './atlasData';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const asRoute = (id: string) => FIXTURE.features.map(f => ({ ...f, properties: { ...f.properties, routeId: id, routeShortName: id }, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
// The 29's own stop IDs, so the stop has departure rows; only route 29 is listed at the stop.
const stopIds = [...new Set(FIXTURE.features.flatMap(f => f.properties.stopOrder as string[]))];
const stopFeatures = stopIds.map((id, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-79.38, 43.64 + i * 0.001] }, properties: { stopId: id, stopName: i === 0 ? 'Union Station Streetcar Platform' : `Stop ${id}`, routeIds: ['29'] } }));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.64, -79.38] as [number, number] };

async function agency() {
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...asRoute('29'), ...asRoute('504'), ...stopFeatures])) } }));
  return (await data.findAgency('FX'))!;
}

describe('stop_frequency for a route that does not stop there (#2330)', () => {
  it('says 504 does not stop here and names the routes that do', async () => {
    const res = await data.stopFrequency(await agency(), 'Union Station Streetcar Platform', 'Weekday', '504', null) as Record<string, unknown>;
    expect(res.matched).toBe('Union Station Streetcar Platform');
    expect(res.routes).toEqual([]);
    expect(res.routeIdsRead).toEqual([]);
    expect(res).not.toHaveProperty('routeNotFound');
    expect(res.routeNotHere).toBe('504');
    expect(res.routeNotHereNote).toBe("Route 504 doesn't stop at Union Station Streetcar Platform; the route that does is 29. Atlas gives no figure for 504 here: say it doesn't stop here, and give no other route's figure as 504's.");
  });

  it('a route that does stop here gives its figures and no such note', async () => {
    const res = await data.stopFrequency(await agency(), 'Union Station Streetcar Platform', 'Weekday', '29', null) as Record<string, unknown>;
    expect(res).not.toHaveProperty('routeNotHere');
    expect((res.routes as Array<{ route: string }>).map(r => r.route)).toEqual(['29']);
  });

  it('the tool answers with the note in thisRoute, never the stop\'s other routes', () => {
    expect(readFileSync(join(import.meta.dirname, 'tools.ts'), 'utf8')).toMatch(/: 'routeNotHereNote' in res && res\.routeNotHereNote \? res\.routeNotHereNote\n/);
  });
});
