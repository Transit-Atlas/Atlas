/**
 * #2231 (CIV-4369): a stop name typed exactly as listed picks that stop, though "St" and "Street" fold to the same text
 * (SEPTA's "69th St Transit Center" and "69th Street Transit Center"). A place that matches several names still asks which.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
// The five names SEPTA's stop_frequency listed for "69th St Transit Center" (hosted, 2026-12-07).
const NAMES = ['69th St Transit Center', '69th St Transit Center South Terminal', '69th St Transit Center North Terminal', '69th Street Transit Center', '69th St Transit Center South dropoff'];
const stopFeatures = NAMES.map((stopName, i) => ({ geometry: { type: 'Point', coordinates: [-75.26 + i * 0.0001, 39.96] }, properties: { stopId: `s${i}`, stopName, routeIds: ['29'] } }));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Pennsylvania', cities: ['Upper Darby'], lastFeedExpiry: '20271231', center: [39.96, -75.26] as [number, number] };

async function setup() {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) } }));
  return { data, a: (await data.findAgency('FX'))! };
}

describe('stop_frequency with a name typed as listed (#2231)', () => {
  it('"69th St Transit Center" picks that stop, not the choices list', async () => {
    const { data, a } = await setup();
    const res = await data.matchStopPlace(a, '69th St Transit Center');
    expect(res.matched).toBe('69th St Transit Center');
    expect(res.matched !== null && res.at.map(s => s.id)).toEqual(['s0']);
    expect((await data.matchStopPlace(a, '69th Street Transit Center')).matched).toBe('69th Street Transit Center');
    expect((await data.matchStopPlace(a, '  69th st transit center ')).matched).toBe('69th St Transit Center');
  });

  it('names the other stops that also hold every word typed (#2326)', async () => {
    const { data, a } = await setup();
    const res = await data.matchStopPlace(a, '69th St Transit Center');
    expect(res.matched !== null && [...(res.alsoNamed ?? [])].sort()).toEqual(NAMES.filter(n => n !== '69th St Transit Center').sort());
  });

  it('a place that matches several names still lists them', async () => {
    const { data, a } = await setup();
    const res = await data.matchStopPlace(a, '69th St Transit');
    expect(res.matched).toBeNull();
    expect('choices' in res && [...res.choices].sort()).toEqual([...NAMES].sort());
  });
});
