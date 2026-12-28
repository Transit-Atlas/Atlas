/**
 * CIV-7795: stop_frequency names a row whose sign gives only the route's name after the stop its buses end at, as the stop card does.
 * The split files Atlas Studio reads have no lines, so the build saves a loop's end (lineEndStopId). TTC 29's weekday rows stand in.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import type { SplitRows } from '../shared/mcpSplitStore';

type Feature = { geometry: { type: string; coordinates: unknown }; properties: Record<string, unknown> };
const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Feature[] };
const START = [-79.45, 43.73], END = [-79.41, 43.633];
const point = (stopId: string, stopName: string, coordinates: number[]): Feature => ({ geometry: { type: 'Point', coordinates }, properties: { stopId, stopName, routeIds: ['29'] } });
const stops = [point('2013', 'Dufferin St at Wilson Ave', START), point('14363', "Exhibition Loop (Princes' Gates)", END), point('2032', 'Dufferin Gate Loop', END)];
const south = FIXTURE.features.filter(f => f.properties.stopId == null && Number(f.properties.directionId) === 0);
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
const use = async (rows: Feature[]) => {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...rows, ...stops])) } }));
  return { data, a: (await data.findAgency('FX'))! };
};

describe('a row whose sign names no place, in Atlas Studio (CIV-7795)', () => {
  it('goes toward its last stop, not toward the route\'s own name', async () => {
    const { data, a } = await use(south.map(f => ({ geometry: { type: 'LineString', coordinates: [START, END] }, properties: { ...f.properties, headsign: 'Dufferin' } })));
    const res = await data.stopFrequency(a, '', 'Weekday', null, '2013') as { routes: Array<{ destinations: Array<{ towards: string | null }> }> };
    const towards = res.routes[0].destinations.map(d => d.towards);
    expect(towards.length).toBeGreaterThan(0);
    for (const t of towards) expect(t).toMatch(/Exhibition Loop|Dufferin Gate Loop/);
  });

  it('the build saves a loop\'s end, and nothing where the last listed stop is the end', async () => {
    const { agencyFiles } = await import('./splitBuild');
    const saved = async (coordinates: number[][]) => {
      const { a } = await use(south.map(f => ({ geometry: { type: 'LineString', coordinates }, properties: { ...f.properties, headsign: 'Dufferin', endStopId: undefined, stopOrder: ['2013', '14363'] } })));
      return (await agencyFiles(a)).flatMap(([, v]) => ((v as SplitRows | null)?.rows ?? [])).map(r => (r as { lineEndStopId?: string }).lineEndStopId);
    };
    const loop = await saved([START, END, START]), straight = await saved([START, END]);
    expect(loop.length).toBeGreaterThan(0);
    expect(new Set(loop)).toEqual(new Set(['2013']));
    expect(new Set(straight)).toEqual(new Set([undefined]));
  });
});
