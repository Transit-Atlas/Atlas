/**
 * CIV-7103 (Atlas-Internal#2232): a route name two routes share asks which is meant in every tool, never the first match alone
 * (stop_frequency gave only the 304 night streetcar for the TTC's "King" at a stop the 504 serves).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { memoryStore, ordinaryDates } from '../shared/mcpMemoryStore';
import { exactRouteMatches } from './atlasData/routes';
import { routeIdsNamed } from './tripData';

type Feature = { geometry: unknown; properties: Record<string, unknown> };
const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Feature[] };
const lines = (id: string, short: string, long: string, day = 'Weekday') => FIXTURE.features.map(f => ({ geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { ...f.properties, routeId: id, routeShortName: short, routeLongName: long, day } }));
const stop = (id: string, name: string, routeIds: string[]) => ({ geometry: { type: 'Point', coordinates: [-79.4, 43.6] }, properties: { stopId: id, stopName: name, routeIds } });
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.65, -79.38] as [number, number] };
type Answer = Record<string, unknown> & { matches?: Array<{ route: string; askWith?: string; goesTo: string[]; service: unknown }> };
let ask: (tool: string, args: Record<string, unknown>) => Promise<Answer>;

beforeAll(async () => {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ serviceDates: ordinaryDates('fixture', '20261212'), catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null, timezone: 'America/Toronto' } }, files: { fixture: [
    ...lines('r-504', '504', 'King'), ...lines('r-504', '504', 'King', 'Saturday'), ...lines('r-304', '304', 'King'),
    ...lines('LibAmes', 'Liberty', 'to Ames'), ...lines('Liberty', '', 'Liberty'),
    ...lines('61', '61', 'Richmond Hill'), ...lines('RH', 'RH', 'Richmond Hill'), ...lines('40', '40', 'Hamilton / Richmond Hill', 'Saturday'),
    ...lines('10', '10', 'Harbour'), ...lines('11', '11', 'Harbour', 'Saturday'),
    ...lines('G', '', 'Green Line'), stop('ashland', 'Ashland', ['G', '61']),
    ...lines('5829', '12', 'B-Line'), ...lines('5934', '12', 'B-Line', 'Sunday'), stop('ottawa', 'Ottawa', ['5829', '61']),
    ...lines('AM', '', 'DRC Express'), ...lines('PM', '', 'DRC Express'),
    stop('drc', 'Depot', ['PM', '10']), stop('drc2', 'Campus', ['AM', 'PM', '10']), stop('none', 'Lakeview', ['10']), stop('pier', 'Pier', ['11', '61']), stop('depot-pm', 'Garage', ['PM', '61']),
    stop('both', 'King at Portland', ['r-504', 'r-304']), stop('one', 'King at Yonge', ['r-504']),
  ] }, history: [{ slug: 'fixture', name: 'Fixture Transit', routes: [{ routeShortName: '504', routeName: 'King', snapshots: [] }] }] } as never));
  const { serverHandlers } = await import('./serverTools');
  ask = async (tool, args) => await serverHandlers[tool]({ agency: 'FX', ...args }) as Answer;
});
const routes = (a: Answer) => a.matches?.map(m => m.route).sort();

describe('a route name two routes share (CIV-7103)', () => {
  it.each(['route_frequency', 'stop_frequency'])('%s asks which is meant, with where each goes and its hours', async tool => {
    const res = await ask(tool, { route: 'King', stop: 'King at Portland' });
    expect(routes(res)).toEqual(['304', '504']);
    expect(res.matches!.some(m => m.askWith)).toBe(false);
    expect(res.matches!.every(m => m.goesTo.length > 0 && m.service != null)).toBe(true);
    expect(res).not.toHaveProperty('periods');
  });
  it('at a stop only one of them serves, it answers for that one', async () => {
    const res = await ask('stop_frequency', { route: 'King', stop: 'King at Yonge' });
    expect(res).not.toHaveProperty('matches');
    expect(res.matched).toBe('King at Yonge');
  });
  it('a number never asks', async () => {
    expect(await ask('route_frequency', { route: '504' })).toMatchObject({ route: '504' });
    expect(await ask('stop_frequency', { route: '304', stop: 'King at Portland' })).not.toHaveProperty('matches');
  });
  it("one route's number that is another's name asks, and each can be asked for (Brazos's two \"Liberty\")", async () => {
    const res = await ask('route_frequency', { route: 'Liberty' });
    expect(res.matches!.map(m => m.askWith).sort()).toEqual(['LibAmes', 'id:Liberty']);
    expect((await ask('route_frequency', { route: 'LibAmes' })).name).toContain('to Ames');
    expect((await ask('route_frequency', { route: 'id:Liberty' })).name).toBe('Liberty');
  });
  it("where only one runs that day it answers for it and says the other doesn't", async () => {
    const res = await ask('route_frequency', { route: 'Harbour' });
    expect(res).not.toHaveProperty('matches');
    expect(res.route).toBe('10');
    expect(res.sharedNameNote).toMatch(/11.*no weekday figures/);
  });
  it('where History has only one of them, the answer opens with the one it lacks, then names the one its figures are for', async () => {
    const res = await ask('route_history', { route: 'King' });
    expect(Object.keys(res)[0]).toBe('sayFirst');
    expect(res.sayFirst).toMatch(/no past schedules yet for 304.*Every figure here is for 504/);
    expect(res.route).toBe('504');
  });
  it('routes with no number are asked about by a code every stop tool takes, each for that route alone (Eau Claire DRC Express)', async () => {
    const asked = await ask('stop_frequency', { route: 'DRC Express', stop: 'Campus' });
    expect(asked.matches!.map(m => m.askWith).sort()).toEqual(['id:AM', 'id:PM']);
    expect(await ask('stop_frequency', { route: 'id:AM', stop: 'Depot' })).toHaveProperty('routeNotHere');
    for (const res of [await ask('stop_frequency', { route: 'id:PM', stop: 'Depot' }), await ask('stop_frequency', { route: 'DRC Express', stop: 'Depot' })]) {
      expect(res).not.toHaveProperty('routeNotFound');
      expect(res).not.toHaveProperty('routeNotHere');
    }
    expect(await ask('transfer_waits', { from_route: 'id:PM', to_route: '10', stop: 'Depot' })).not.toHaveProperty('routeNotFound');
    expect(await ask('transfer_waits', { from_route: 'DRC Express', to_route: '10', stop: 'Depot' })).toMatchObject({ from: 'DRC Express', to: '10' });
  });
  it('a code is one route alone in trip_time and buses_needed too, and is never read out as a name', async () => {
    const index: Array<[string, string]> = [['AM', 'DRC Express'], ['PM', 'DRC Express'], ['10', '10']];
    expect([...routeIdsNamed(index, new Map(), new Set(['id:am']))]).toEqual(['AM']);
    expect([...routeIdsNamed(index, new Map(), new Set(['drc express']))]).toEqual(['AM', 'PM']);
    const buses = await ask('buses_needed', { route: 'id:AM', period: 'Midday' });
    expect(buses.answer).toMatch(/Two of this agency's routes are called DRC Express.*no figure for either/);
    const here = await ask('stop_frequency', { route: 'id:AM', stop: 'Depot' });
    expect(here.routeNotHereNote).toMatch(/the other DRC Express/);
  });
  it('where none of them runs that day, that comes first, before a route whose name only holds theirs (GO Richmond Hill on a Saturday)', async () => {
    const saturday = await ask('route_frequency', { route: 'Richmond Hill', day: 'Saturday' });
    expect(saturday.sayFirst).toMatch(/61.*RH.*both go by "Richmond Hill", and neither has Saturday figures in Atlas/);
    // CIV-7331: with no other route answered for, it says which days have figures.
    expect(saturday.note).toMatch(/it has weekday figures/);
    expect(saturday).not.toHaveProperty('route');
    expect(routes(await ask('route_frequency', { route: 'Richmond Hill' }))).toEqual(['61', 'RH']);
  });
  it('at a stop none of them serves, it names every one, not only the first', async () => {
    for (const res of [await ask('stop_frequency', { route: 'King', stop: 'Lakeview' }), await ask('transfer_waits', { from_route: 'King', to_route: '10', stop: 'Lakeview' })]) {
      expect(res.sayFirst).toMatch(/304.*504.*neither stops there/);
    }
    expect(await ask('stop_frequency', { route: 'King', stop: 'Nowhere at all' })).not.toHaveProperty('sayFirst');
  });
  it("near a stop, a route with no figures that day never reads \"no service\" beside a note not to say so (CIV-7155)", async () => {
    const near = async (args: Record<string, unknown>) => ((await ask('routes_near', { place: 'Pier', ...args })).routes as Array<Record<string, any>>).find(r => r.route === '11')!;
    const row = await near({ period: 'Midday', day: 'Weekday' });
    expect(row.weekdayService).toMatch(/no weekday hours.*never say it doesn't run/);
    expect(row.schedule).toMatch(/^Atlas has no weekday figures.*never say it doesn't run/);
    expect((await near({ period: 'Midday', day: 'Saturday' })).schedule).toMatch(/^Every /);
    process.env.ATLAS_MCP_NOW_AT = String(Date.UTC(2026, 11, 14, 17, 0) / 1000);
    try { expect((await near({ when: 'now' })).now).toMatch(/^Atlas has no weekday figures/); } finally { delete process.env.ATLAS_MCP_NOW_AT; }
  });
  it('where the one that stops there has no service that day, it says so and answers about that one (GO Milton at Milton GO on a Saturday)', async () => {
    const here = await ask('stop_frequency', { route: 'Harbour', stop: 'Pier' });
    expect(here.sayFirst).toMatch(/11.*stops here, but Atlas has no weekday figures for it: never say it doesn't run that day\. 10.*has the same name and weekday figures in Atlas, but from other stops/);
    expect(JSON.stringify(here.servedWithoutDepartures ?? here.routes)).not.toContain('10');
    const wait = await ask('transfer_waits', { from_route: 'Harbour', to_route: '10', stop: 'Pier' });
    expect(wait.sayFirst).toMatch(/11.*no weekday figures/);
    expect(wait).not.toHaveProperty('sameRoute');
  });
  it("asked by code at a stop only the other route serves, a transfer names the other and gives this route's own nearest stops", async () => {
    const res = await ask('transfer_waits', { from_route: 'id:AM', to_route: '61', stop: 'Garage' });
    expect(res.routeNotHere).toEqual(['DRC Express']);
    expect(res.routesHere).toContain('the other DRC Express');
    expect((res.nearestStops as Record<string, Array<{ stop: string }>>)['DRC Express'].map(x => x.stop)).toEqual(['Campus']);
  });
  it('where none of the name runs that day, a stop answers about the one that stops there, with no guess at why it has no departures (GO Richmond Hill at Union on a Saturday)', async () => {
    const res = await ask('stop_frequency', { route: 'Richmond Hill', stop: 'Pier', day: 'Saturday' });
    expect(res.sayFirst).toMatch(/61.*RH.*both go by "Richmond Hill", and neither has Saturday figures in Atlas/);
    expect(res).not.toHaveProperty('servedWithoutDeparturesNote');
    expect(res).not.toHaveProperty('thisRoute');
  });
  it('asked by number on a day Atlas has no figures for it, a stop says that in route_frequency\'s words, not that its trips end there (CIV-7155, GO RH at Union on a Saturday)', async () => {
    const res = await ask('stop_frequency', { route: '61', stop: 'Pier', day: 'Saturday' });
    expect(res.noFiguresNote).toMatch(/^Atlas has no Saturday figures for a route matching "61".*it has weekday figures.*Never say it doesn't run on Saturdays\.$/);
    expect(res).not.toHaveProperty('servedWithoutDeparturesNote');
    expect(await ask('stop_frequency', { route: '61', stop: 'Pier' })).not.toHaveProperty('noFiguresNote');
  });
  it("a route with no number is never told it doesn't run on a day it does (CIV-7155, CTA's Green Line at Ashland/63rd)", async () => {
    for (const at of [{ stop: 'Ashland' }, { stop_id: 'ashland' }]) expect(await ask('stop_frequency', { route: 'Green Line', ...at })).not.toHaveProperty('noFiguresNote');
    expect((await ask('stop_frequency', { route: 'Green Line', stop: 'Ashland', day: 'Saturday' })).noFiguresNote).toMatch(/^Atlas has no Saturday figures for a route matching "Green Line"/);
  });
  it('a route that goes by another ID on another day still runs that day (CIV-7155, Hamilton 10 on a Sunday)', async () => {
    const sunday = await ask('stop_frequency', { route: '12', stop: 'Ottawa', day: 'Sunday' });
    expect(sunday.noFiguresNote).toMatch(/^Atlas has no Sunday departures of route "12" from this stop.*never say why/);
    expect(sunday).not.toHaveProperty('servedWithoutDeparturesNote');
    expect(sunday).not.toHaveProperty('thisRoute');
    expect((await ask('stop_frequency', { route: '12', stop: 'Ottawa', day: 'Saturday' })).noFiguresNote).toMatch(/it has weekday and Sunday figures/);
  });
  it('where neither route of the name stops at a transfer, each gets its own nearest stops (CIV-7155, GO Milton)', async () => {
    const res = await ask('transfer_waits', { from_route: 'King', to_route: '10', stop: 'Lakeview' });
    expect(Object.keys(res.nearestStops as object).sort()).toEqual(['304', '504']);
    expect(res.routeNotHere).toEqual(expect.arrayContaining(['304', '504']));
  });
  it('a number other routes only have in a longer name is that route alone', () => {
    const r = (shortName: string, longName: string) => ({ shortName, name: shortName || longName, longName });
    expect(exactRouteMatches([r('1', 'Main'), r('2', '1')], '1').map(x => x.shortName)).toEqual(['1']);
  });
});
