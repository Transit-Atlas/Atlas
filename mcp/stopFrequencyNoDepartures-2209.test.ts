/**
 * #2209 (CIV-4305): at a stop a route serves but no trip leaves from (its trips end there: MBTA 16 at Mt Vernon St opp
 * South Point Dr), stop_frequency answered an empty route list, as if no route stopped there. It now names those routes.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const stopFeatures = [
  // A stop the route serves with departures (one of the fixture's own stops), and an end stop with none.
  { geometry: { type: 'Point', coordinates: [-79.4, 43.7] }, properties: { stopId: '2013', stopName: 'Dufferin St at Wilson Ave', routeIds: ['29'] } },
  { geometry: { type: 'Point', coordinates: [-79.41, 43.71] }, properties: { stopId: 'END1', stopName: 'Dufferin Loop', routeIds: ['29'] } },
];
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

describe('stop_frequency at a stop where a route stops but no trip leaves (#2209)', () => {
  it('names the route instead of an empty answer, and only where it has no departures', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) } }));
    const a = (await data.findAgency('FX'))!;
    const end = await data.stopFrequency(a, '', 'Weekday', null, 'END1') as { routes: unknown[]; servedWithoutDepartures?: string[]; servedWithoutDeparturesNote?: string };
    expect(end.routes).toEqual([]);
    expect(end.servedWithoutDepartures).toEqual(['29']);
    expect(end.servedWithoutDeparturesNote).toMatch(/^Route 29 stops here, but Atlas has no departures of it from this stop on this day.*never say why/);
    const served = await data.stopFrequency(a, '', 'Weekday', null, '2013') as { routes: Array<{ route: string }>; servedWithoutDepartures?: string[] };
    expect(served.routes.map(r => r.route)).toEqual(['29']);
    expect(served.servedWithoutDepartures).toBeUndefined();
  });
});
