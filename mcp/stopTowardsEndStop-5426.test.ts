/**
 * CIV-5426 (Atlas-Internal#1623): stop_frequency gave MiWay 108 at Kipling Terminal Platform 11 "towards": null: its feed headsign
 * ("108 N Express Financial Exp") names no place and is published as none. A row with no headsign goes toward its last stop, as
 * route_frequency's branches name it. Here TTC 29's weekday rows with their headsigns taken out stand in.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lines = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { ...f.properties, headsign: null } }));
const stops = [
  { geometry: { type: 'Point', coordinates: [-79.4, 43.7] }, properties: { stopId: '2013', stopName: 'Dufferin St at Wilson Ave', routeIds: ['29'] } },
  { geometry: { type: 'Point', coordinates: [-79.42, 43.63] }, properties: { stopId: '14363', stopName: "Exhibition Loop (Princes' Gates)", routeIds: ['29'] } },
  { geometry: { type: 'Point', coordinates: [-79.42, 43.63] }, properties: { stopId: '2032', stopName: 'Dufferin Gate Loop', routeIds: ['29'] } },
];
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

describe('a row with no headsign goes toward its last stop (CIV-5426)', () => {
  it('names the end stop, never null', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...lines, ...stops])) } }));
    const a = (await data.findAgency('FX'))!;
    const res = await data.stopFrequency(a, '', 'Weekday', null, '2013') as { routes: Array<{ destinations: Array<{ towards: string | null; direction: number }> }> };
    const towards = res.routes[0].destinations.filter(d => d.direction === 0).map(d => d.towards);
    expect(towards.length).toBeGreaterThan(0);
    expect(towards).not.toContain(null);
    expect(towards.some(t => /Exhibition Loop|Dufferin Gate Loop/.test(t ?? ''))).toBe(true);
  });
});
