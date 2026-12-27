/** CIV-7404: combined_frequency counts only the routes asked for, and says when one of them stops partway through the hours asked about. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { splitTimetable, type Timetable } from '../shared/timetable';
import type { AtlasStore } from '../shared/mcpStore';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { routesPartway } from './windowEdges';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));

/** A combined_frequency answer over routes that all run from Alpha St to Beta St, given their departures in minutes. */
async function ask(routes: Record<string, number[]>, args: Record<string, unknown>) {
  const names = Object.keys(routes);
  const stops = [{ id: 'A1', name: 'Alpha St', lat: 43.71, lon: -79.41, routeIds: names }, { id: 'B1', name: 'Beta St', lat: 43.72, lon: -79.41, routeIds: names }];
  const timetable: Timetable = {
    v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['A1', 'B1'], routes: names.map(n => [n, n]), headsigns: ['Beta'],
    trips: names.flatMap((n, r) => routes[n].map(t => [r, 0, 1, [0, t, t, 1, t + 10, t + 10]] as Timetable['trips'][number])),
  };
  const data = await import('./atlasData');
  const { memoryStore } = await import('../shared/mcpMemoryStore');
  const { index, shards } = splitTimetable(timetable);
  const base = memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: lineFeatures as never } });
  const store: AtlasStore = { ...base, stops: async () => stops, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n].places };
  data.useStore(store);
  const { handlers } = await import('./tools');
  return await handlers.combined_frequency({ agency: 'FX', from_stop: 'Alpha St', to_stop: 'Beta St', ...args }) as Record<string, any>;
}

// Halifax 82 and 84, Saturday 7 to 11 PM: waits of 40 and 20 minutes in turn, the 84's last at 10:01 PM, with the 86 between the same stops.
const HALIFAX = { 82: [1181, 1241, 1301, 1361, 1421], 84: [1141, 1201, 1261, 1321], 86: [1150, 1210, 1270, 1330] };
// Calgary 8 and 105, Sunday 6 to 10 PM, Northmount Dr at Brisebois Dr (January 10, 2027): the 105's last at 8:53 PM. The 82's times are made up.
const CALGARY = { 8: [1086, 1113, 1140, 1167, 1194, 1231, 1268, 1303], 105: [1093, 1133, 1173, 1213, 1253], 82: [1100, 1160, 1220, 1280] };

describe('combined_frequency with routes (CIV-7404)', () => {
  it('Halifax 82 and 84: the 86 is left out and named, and the 84 is said to stop at 10:01 PM', async () => {
    const out = await ask(HALIFAX, { routes: ['82', '84'], from_time: '7 PM', to_time: '11 PM' });
    expect(out.routes.map((r: string) => r.split(' ')[0]).sort()).toEqual(['82', '84']);
    expect(out.byWindow[0].combined.departures).toBe(8);
    expect(out.otherRoutesNotCounted).toMatch(/86.* also goes between these stops and is left out/);
    expect(out.byWindow[0].routesPartway).toHaveLength(2);
    expect(out.byWindow[0].routesPartway[0]).toMatch(/^The first trip on 82.* between these stops passes Alpha St at 7:41 PM\. Before it, only 84.* runs: 1 departure from 7 PM, with a longest wait of 40 min\./);
    expect(out.byWindow[0].routesPartway[1]).toMatch(/^The last trip on 84.* between these stops passes Alpha St at 10:01 PM\. After it, only 82.* runs: 1 more departure by 11 PM, with a longest wait of 40 min\./);
  });
  it('Calgary 8 and 105: the waits after the 105 stops reach 35 minutes', async () => {
    const out = await ask(CALGARY, { routes: ['8', '105'], from_time: '6 PM', to_time: '10 PM' });
    expect(out.byWindow[0].combined.departures).toBe(13);
    expect(out.byWindow[0].routesPartway.at(-1)).toMatch(/^The last trip on 105.* between these stops passes Alpha St at 8:53 PM\. After it, only 8.* runs: 2 more departures by 10 PM, with a longest wait of 35 min\./);
  });
  it('counts every route when none is named', async () => {
    const out = await ask(HALIFAX, { from_time: '7 PM', to_time: '11 PM' });
    expect(out.routes).toHaveLength(3);
    expect(out.otherRoutesNotCounted).toBeUndefined();
  });
  it('says a route stops partway with no routes named, and only when hours are given', async () => {
    expect((await ask(CALGARY, { from_time: '6 PM', to_time: '10 PM' })).byWindow[0].routesPartway.join(' ')).toMatch(/The last trip on 105/);
    expect((await ask(CALGARY, {})).byWindow.some((x: object) => 'routesPartway' in x)).toBe(false);
  });
  it('names a route asked for that has no trip between the stops, alone or beside one that does', async () => {
    const some = await ask(HALIFAX, { routes: ['82', '999'], from_time: '7 PM', to_time: '11 PM' });
    expect(some.routes).toHaveLength(1);
    expect(some.routesNotServing).toMatch(/^No route 999 serves both stops/);
    expect((await ask(HALIFAX, { routes: ['999'] })).answer).toMatch(/^No route 999 serves both stops/);
  });
});

describe('routes that stop or start partway', () => {
  const of = (o: Record<string, number[]>, start = 600, end = 660) => routesPartway(new Map(Object.entries(o).map(([k, all]) => [k, { shown: all.filter(t => t >= start && t < end), all }])), { start, end });
  it('says nothing for a route that runs on outside the hours, or where no departure is left without it', () => {
    expect(of({ A: [500, 600, 630, 700], B: [500, 610, 640, 700] })).toEqual([]);
    expect(of({ A: [500, 600, 630], B: [500, 605, 630] })).toEqual([]);
  });
  it('says until when a route stops where it runs again at 24:30, and nothing where that is written 0:30; the next morning is no same night', () => {
    const B = [1080, 1110, 1140, 1170, 1200, 1230, 1260, 1290, 1320, 1350, 1380, 1410];
    const last = (late: number) => of({ A: [1200, 1260, 1320, late], B }, 1080, 1440).filter(e => e.edge === 'last');
    expect(last(1470)).toMatchObject([{ route: 'A', at: 1320, until: 1470 }]);
    // 0:30 can be the night before's or this night's, so nothing is said.
    expect(last(30)).toEqual([]);
    expect(of({ A: [330, 1200, 1260, 1320], B }, 1080, 1440).filter(e => e.edge === 'last')).toMatchObject([{ route: 'A', at: 1320, departures: 3 }]);
  });
  it('says a route stops until later where its gap past the hours is a break, and not where it is its usual wait', async () => {
    const every = (from: number, to: number, by: number) => Array.from({ length: (to - from) / by + 1 }, (_, i) => from + i * by);
    const A = [...every(420, 540, 15), ...every(900, 1080, 15)], B = every(420, 1080, 30), hours = { from_time: '8 AM', to_time: '2 PM' };
    expect((await ask({ A, B }, hours)).byWindow[0].routesPartway).toEqual([expect.stringMatching(/^The 9 AM trip on A.* is its last at Alpha St until 3 PM\. From 9 AM to 2 PM, only B.* runs: 9 departures, with a longest wait of 30 min\./)]);
    // Every 30 min all day, its next trip just after the hours asked.
    expect((await ask({ A: every(425, 1085, 30), B }, hours)).byWindow[0]).not.toHaveProperty('routesPartway');
  });
  it('gives a last trip and a first trip, each with the departures without it', () => {
    expect(of({ A: [500, 600, 630], B: [500, 610, 640, 700] })).toEqual([{ route: 'A', edge: 'last', at: 630, others: ['B'], departures: 1, longest: 10 }]);
    expect(of({ A: [640, 700], B: [500, 605, 620, 645, 700] })).toEqual([{ route: 'A', edge: 'first', at: 640, others: ['B'], departures: 2, longest: 20 }]);
  });
  it('from 1 to 3 AM, calls no trip the first where the route already ran after midnight, and gives a real last one', async () => {
    // The timetable writes these as 24:15 to 26:15: N2 every hour from 12:15 AM to 2:15, N1 every 30 min from 11:30 PM to 2:30.
    const out = await ask({ N2: [1455, 1515, 1575], N1: [1410, 1440, 1470, 1500, 1530, 1560, 1590] }, { from_time: '1 AM', to_time: '3 AM' });
    const said = (out.byWindow[0].routesPartway ?? []).join(' ');
    expect(said).not.toMatch(/first trip/);
    expect(said).toMatch(/The last trip on N2.* between these stops passes Alpha St at 2:15 AM\. After it, only N1.* runs: 1 more departure by 3 AM/);
  });
  it('gives no longest wait where it may be the night break', () => {
    const [e] = routesPartway(new Map([['A', { shown: [1490], all: [1490] }], ['B', { shown: [1480, 1500, 1740], all: [1480, 1500, 1740] }]]), { start: 1320, end: 1800 }).filter(x => x.edge === 'last');
    expect(e).toMatchObject({ route: 'A', departures: 2, longest: null });
    expect(MCP_ANSWER_NOTES.routeRunsPartway({ ...e, until: null, at: '12:50 AM', stop: 'Alpha St', bound: '6 AM' })).toBe('The last trip on A between these stops passes Alpha St at 12:50 AM. After it, only B runs: 2 more departures by 6 AM. Say this beside the combined wait.');
  });
  it('gives each of three routes that stop, in time order, with every route still running', () => {
    expect(of({ A: [500, 610], B: [500, 630], C: [500, 620, 650, 700] })).toEqual([
      { route: 'A', edge: 'last', at: 610, others: ['B', 'C'], departures: 3, longest: 20 },
      { route: 'B', edge: 'last', at: 630, others: ['C'], departures: 1, longest: 20 },
    ]);
  });
  it('has its own words for one and for several', () => {
    const say = (others: string[], departures: number) => MCP_ANSWER_NOTES.routeRunsPartway({ route: '105', edge: 'last', at: '8:53 PM', stop: 'Alpha St', others, departures, bound: '10 PM', longest: 35 });
    expect(say(['8'], 1)).toBe('The last trip on 105 between these stops passes Alpha St at 8:53 PM. After it, only 8 runs: 1 more departure by 10 PM, with a longest wait of 35 min. Say this beside the combined wait.');
    expect(say(['8', '82'], 2)).toContain('only 8 and 82 run: 2 more departures by 10 PM');
    expect(MCP_ANSWER_NOTES.otherRoutesNotCounted(['82', '86'])).toContain('82 and 86 also go between these stops and are left out');
  });
});
