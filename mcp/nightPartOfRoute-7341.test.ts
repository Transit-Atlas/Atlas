/** CIV-7341 (Atlas-Internal#2321): Seattle's 4 was "every 59 min from 2 AM to 6 AM", with no bus from 1:28 to 5:15 AM at a middle stop. */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { processGtfsBuffer } from '../pipeline/process-core';
import { OVERNIGHT_PART_OF_ROUTE } from '../shared/noticeCopy';

const at = vi.hoisted(() => ({ slug: 'kingcountymetro', list: [] as unknown[] }));
vi.mock('./toolHelpers', async orig => ({ ...(await orig<typeof import('./toolHelpers')>()), needAgency: async () => ({ slug: at.slug, name: at.slug }), validThrough: () => '2027-04-17' }));
vi.mock('./atlasData', async orig => ({ ...(await orig<typeof import('./atlasData')>()), routeList: async () => at.list }));
vi.mock('./tripData', async orig => ({ ...(await orig<typeof import('./tripData')>()), routeTripStarts: async () => null }));
const { nightHandlers } = await import('./nightTools');
const { NIGHT_PART_OF_ROUTE, nightHoldsOnPart } = await import('./nightPartOfRoute');
const { nightOnPartOfRoute } = await import('./atlasData/night');

const figure = { hours: '', shown: 'every 59 min', waitMinutes: 59 };
const route = (name: string, more = {}) => ({ key: name, name, shortName: name, longName: null, mode: 'Bus', routeIds: [name], night: 60, figures: { late: figure, overnight: figure }, ...more });
const parts = async (slug: string, list: unknown[]) => {
  Object.assign(at, { slug, list });
  const r = await nightHandlers.night_service({ agency: slug }) as { routes: Array<{ route: string; partOfRoute?: string }> };
  return Object.fromEntries(r.routes.map(x => [x.route, x.partOfRoute]));
};

beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-20T12:00:00') }); });
afterAll(() => { vi.useRealTimers(); });

it('says a named route, or one the map marks, runs at night on part of the route, and no other', async () => {
  const said = `${OVERNIGHT_PART_OF_ROUTE}. The figure holds only on that part.`;
  expect(await parts('kingcountymetro', [route('4'), route('36'), route('5', { nightPartOfRoute: true })])).toEqual({ 4: said, 36: undefined, 5: said });
  expect(await parts('sfmta', [route('38')])).toEqual({ 38: undefined });
  expect(nightHoldsOnPart('kingcountymetro', { name: '4', night: null })).toBe(false);
});

it('reads the map\'s own mark from the rows', () => {
  const rows = (mark: boolean) => [0, 1].map(directionId => ({ directionId, nightService60: true, nightService90: true, ...(mark ? { nightServicePartOfRoute: true } : {}) })) as never;
  expect([nightOnPartOfRoute(rows(true)), nightOnPartOfRoute(rows(false))]).toEqual([true, false]);
});

type Row = { stopId?: string; day: string; nightService90?: boolean; nightServicePartOfRoute?: boolean };
/** A route graded whole while some of its lines have no night service and nothing says so. */
const overstated = (rows: readonly Row[]) => rows.some(p => p.nightService90) && rows.some(p => !p.nightService90) && !rows.some(p => p.nightServicePartOfRoute);

it('the named list goes once the pipeline marks such a route itself (Los Angeles 51)', async () => {
  const dir = join(import.meta.dirname, '../pipeline/__tests__/fixtures/lacmta-51-weekday');
  const zip = new JSZip();
  for (const f of readdirSync(dir)) if (f.endsWith('.txt')) zip.file(f, readFileSync(join(dir, f)));
  const made = await processGtfsBuffer(await zip.generateAsync({ type: 'nodebuffer' }), undefined, { slug: 'lacmta' });
  const rows = (JSON.parse(made.geojson).features as Array<{ properties: Row }>).map(f => f.properties).filter(p => p.stopId == null && p.day === 'Weekday');
  expect(Object.keys(NIGHT_PART_OF_ROUTE).length > 0, 'the night rule is fixed: delete NIGHT_PART_OF_ROUTE').toBe(overstated(rows));
  // The check can tell the fixed forms: marked as part of the route, or not graded at all.
  expect(overstated(rows.map(p => ({ ...p, nightServicePartOfRoute: true })))).toBe(false);
  expect(overstated(rows.map(p => ({ ...p, nightService90: false })))).toBe(false);
}, 60_000);
