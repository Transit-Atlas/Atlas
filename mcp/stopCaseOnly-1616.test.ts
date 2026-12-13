/**
 * #1616: TTC's "Dundas St West at McCaul St" and "Dundas St West at Mccaul St" differ only by letter case, and
 * stop_frequency asked which was meant even when the exact name was typed, so the 505's McCaul stop couldn't be read.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const NAMES = ['Dundas St West at McCaul St', 'Dundas St West at Mccaul St', 'Dundas St West at Beverley St'];
const stopFeatures = NAMES.map((stopName, i) => ({ geometry: { type: 'Point', coordinates: [-79.39 + i * 0.0001, 43.65] }, properties: { stopId: `s${i}`, stopName, routeIds: ['29'] } }));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.65, -79.39] as [number, number] };

async function setup() {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) } }));
  return { data, a: (await data.findAgency('FX'))! };
}

describe('stop names that differ only by letter case (#1616)', () => {
  it('reads both as one stop, led by the name as typed', async () => {
    const { data, a } = await setup();
    const res = await data.matchStopPlace(a, 'Dundas St West at McCaul St');
    expect(res.matched).toBe('Dundas St West at McCaul St');
    expect(res.matched !== null && res.at.map(s => s.id).sort()).toEqual(['s0', 's1']);
    expect((await data.matchStopPlace(a, 'Dundas St West at Mccaul St')).matched).toBe('Dundas St West at Mccaul St');
  });
  it('typed in another case, it still reads them together', async () => {
    const { data, a } = await setup();
    const res = await data.matchStopPlace(a, 'dundas st west at mccaul st');
    expect(res.matched !== null && res.at.length).toBe(2);
  });
  it('different names still ask which one', async () => {
    const { data, a } = await setup();
    expect((await data.matchStopPlace(a, 'Dundas St West')).matched).toBeNull();
  });
});
