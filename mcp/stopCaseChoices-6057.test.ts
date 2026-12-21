/**
 * CIV-6057: TTC's "Dundas St West at McCaul St" and "Dundas St West at Mccaul St" differ only by letter case, and the
 * MCP offered both in its "did you mean" list when the place typed was not the full name (#1616 read them together only
 * on an exact typed name). One entry per stop, in the choices and in the other names alike.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const NAMES = ['Dundas St West at McCaul St', 'Dundas St West at Mccaul St', 'Dundas St West at Beverley St'];
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.65, -79.39] as [number, number] };

async function setup(names: string[] = NAMES, routeIdsOf: (i: number) => string[] = () => ['29'], stepDeg = 0.0001) {
  const data = await import('./atlasData');
  const stopFeatures = names.map((stopName, i) => ({ geometry: { type: 'Point', coordinates: [-79.39 + i * stepDeg, 43.65] }, properties: { stopId: `s${i}`, stopName, routeIds: routeIdsOf(i) } }));
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) } }));
  return { data, a: (await data.findAgency('FX'))! };
}

describe('one stop listed once though its name is written two ways (CIV-6057)', () => {
  it('offers each stop once in the choices', async () => {
    const { data, a } = await setup();
    const res = await data.matchStopPlace(a, 'Dundas St West');
    expect(res.matched).toBeNull();
    if (res.matched === null) expect(res.choices).toEqual(['Dundas St West at McCaul St', 'Dundas St West at Beverley St']);
  });
  it('reads the two spellings together where the place matches only them', async () => {
    const { data, a } = await setup();
    const res = await data.matchStopPlace(a, 'Dundas St West at McCaul');
    expect(res.matched).toBe('Dundas St West at McCaul St');
    expect(res.matched !== null && res.at.map(s => s.id).sort()).toEqual(['s0', 's1']);
  });
  it('lists a twin pair among the other names alike once', async () => {
    const { data, a } = await setup(['Queen St at King St', 'Queen St at King St East', 'QUEEN ST AT KING ST EAST']);
    const res = await data.matchStopPlace(a, 'Queen St at King St');
    expect(res.matched).toBe('Queen St at King St');
    expect(res.matched !== null && res.alsoNamed).toEqual(['Queen St at King St East']);
  });
  it('narrows by route to the twin spelling the route stops at', async () => {
    const { data, a } = await setup(NAMES, i => (i === 1 ? ['29'] : ['999']));
    const found = await data.matchStopPlace(a, 'Dundas St West');
    const res = await data.matchForRoute(a, found, '29');
    expect(res.matched).toBe('Dundas St West at McCaul St');
    expect(res.matched !== null && res.at.map(s => s.id).sort()).toEqual(['s0', 's1']);
  });
});

// CIV-6368: 47 case-twin pairs stand more than 150 m apart (other corners, other streets); those are two stops, and each
// can still be picked. 0.01° of longitude here is about 800 m.
describe('case twins that stand apart stay two stops (CIV-6368)', () => {
  it('offers both spellings as choices', async () => {
    const { data, a } = await setup(NAMES, () => ['29'], 0.01);
    const res = await data.matchStopPlace(a, 'Dundas St West');
    expect(res.matched).toBeNull();
    if (res.matched === null) expect(res.choices).toEqual(NAMES);
  });
  it('the spelling typed picks its own stop only', async () => {
    const { data, a } = await setup(NAMES, () => ['29'], 0.01);
    const res = await data.matchStopPlace(a, 'Dundas St West at Mccaul St');
    expect(res.matched).toBe('Dundas St West at Mccaul St');
    expect(res.matched !== null && res.at.map(s => s.id)).toEqual(['s1']);
  });
  it('a place matching only the two asks which is meant', async () => {
    const { data, a } = await setup(NAMES, () => ['29'], 0.01);
    const res = await data.matchStopPlace(a, 'Dundas St West at McCaul');
    expect(res.matched).toBeNull();
    if (res.matched === null) expect(res.choices).toEqual(['Dundas St West at McCaul St', 'Dundas St West at Mccaul St']);
  });
});
