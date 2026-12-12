/**
 * #2272 (CIV-4430): Metro Transit's Gold Line is named "METRO Gold Line" in the route list but its rows read as 905, so
 * stop_frequency listed it under servedWithoutDepartures and then gave 905's departures in the same answer. A route with
 * rows at the stop is matched by its number or its long name now.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const ROUTE_ID = '905';
const LONG = 'METRO Gold Line';
const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { ...f.properties, routeId: ROUTE_ID, routeLongName: LONG } }));
const stopFeatures = [
  { geometry: { type: 'Point', coordinates: [-93.0, 44.9] }, properties: { stopId: '2013', stopName: 'Tamarack Rd Station', routeIds: [ROUTE_ID] } },
];
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Minnesota', cities: ['Woodbury'], lastFeedExpiry: '20271231', center: [44.9, -93.0] as [number, number] };

describe('stop_frequency names a route without departures only when it has none (#2272)', () => {
  it('does not list a route by its long name as having no departures while giving its rows under its number', async () => {
    const data = await import('./atlasData');
    const base = memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) } });
    data.useStore(base);
    const list = await data.routeList((await data.findAgency('FX'))!, 'Weekday');
    // As the release's files have it: the route list and route names call the line by its long name, the rows by 905.
    data.useStore({ ...base, summaries: async () => list.map(r => ({ ...r, name: LONG })), routeNames: async () => [[ROUTE_ID, LONG, LONG, 'Bus']] } as typeof base);
    const a = (await data.findAgency('FX'))!;
    const res = await data.stopFrequency(a, '', 'Weekday', null, '2013') as Record<string, unknown> & { routes: Array<{ route: string }> };
    expect(res.routes.length).toBeGreaterThan(0);
    expect(res.servedWithoutDepartures).toBeUndefined();
  });
});
