/**
 * CIV-7103 (Atlas-Internal#2232): a route name two routes share asks which is meant in every tool, never the first match alone
 * (stop_frequency gave only the 304 night streetcar for the TTC's "King" at a stop the 504 serves).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { exactRouteMatches } from './atlasData/routes';

type Feature = { geometry: unknown; properties: Record<string, unknown> };
const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Feature[] };
const lines = (id: string, short: string, long: string, day = 'Weekday') => FIXTURE.features.map(f => ({ geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { ...f.properties, routeId: id, routeShortName: short, routeLongName: long, day } }));
const stop = (id: string, name: string, routeIds: string[]) => ({ geometry: { type: 'Point', coordinates: [-79.4, 43.6] }, properties: { stopId: id, stopName: name, routeIds } });
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.65, -79.38] as [number, number] };
type Answer = Record<string, unknown> & { matches?: Array<{ route: string; askWith?: string; goesTo: string[]; service: unknown }> };
let ask: (tool: string, args: Record<string, unknown>) => Promise<Answer>;

beforeAll(async () => {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: [
    ...lines('r-504', '504', 'King'), ...lines('r-504', '504', 'King', 'Saturday'), ...lines('r-304', '304', 'King'),
    ...lines('LibAmes', 'Liberty', 'to Ames'), ...lines('Liberty', '', 'Liberty'),
    ...lines('10', '10', 'Harbour'), ...lines('11', '11', 'Harbour', 'Saturday'),
    ...lines('AM', '', 'DRC Express'), ...lines('PM', '', 'DRC Express'),
    stop('drc', 'Depot', ['PM', '10']), stop('drc2', 'Campus', ['AM', 'PM', '10']), stop('none', 'Lakeview', ['10']),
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
    expect(res.sharedNameNote).toMatch(/11.*no service on a weekday/);
  });
  it('where History has only one of them, the answer opens with the one it lacks, then names the one its figures are for', async () => {
    const res = await ask('route_history', { route: 'King' });
    expect(Object.keys(res)[0]).toBe('sayFirst');
    expect(res.sayFirst).toMatch(/no past schedules for 304.*Every figure here is for 504/);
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
  it('at a stop none of them serves, it names every one, not only the first', async () => {
    for (const res of [await ask('stop_frequency', { route: 'King', stop: 'Lakeview' }), await ask('transfer_waits', { from_route: 'King', to_route: '10', stop: 'Lakeview' })]) {
      expect(res.sayFirst).toMatch(/304.*504.*none of them stops there/);
    }
    expect(await ask('stop_frequency', { route: 'King', stop: 'Nowhere at all' })).not.toHaveProperty('sayFirst');
  });
  it('a number other routes only have in a longer name is that route alone', () => {
    const r = (shortName: string, longName: string) => ({ shortName, name: shortName || longName, longName });
    expect(exactRouteMatches([r('1', 'Main'), r('2', '1')], '1').map(x => x.shortName)).toEqual(['1']);
  });
});
