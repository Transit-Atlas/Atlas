/** CIV-8259 (Strategy, 2027-01-02): no Studio tool gives a wait for a route that runs on demand; the tools below read waits from the rows or straight from the timetable. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitTimetable, type Timetable } from '../shared/timetable';
import * as data from './atlasData';
import { ON_DEMAND_NO_WAIT } from './onDemandRoutes';
import { handlers } from './tools';

type Out = Record<string, any>;
const WAIT = /\bevery (about )?\d|\bEvery \d|[wW]ait[A-Za-z]*":\s*(\d|"\d)|\d min, between/;
const CATALOG = [{ slug: 'fixture', name: 'Fixture Transit', region: 'Quebec', lastFeedExpiry: '20271231' }] as never, META = { fixture: { shortName: 'FX', parentAgency: null } };

describe('route_frequency, on real rows', () => {
  const ROWS = (JSON.parse(readFileSync(new URL('../shared/__tests__/fixtures/on-demand-8259.json', import.meta.url), 'utf8')) as { rows: Array<{ properties: Out }> }).rows;
  const ask = async (route: string, change: (p: Out) => void = () => {}) => {
    const rows = structuredClone(ROWS.filter(r => r.properties.routeShortName === route)).map(({ properties }) => { change(properties); return { geometry: { type: 'LineString', coordinates: [[-72.5, 45.9], [-72.4, 45.8]] }, properties }; });
    data.useStore(memoryStore({ catalog: CATALOG, meta: META, files: { fixture: rows } as never, index: [] }));
    // The notes on how to read an answer quote other routes' waits.
    return JSON.stringify(await handlers.route_frequency({ agency: 'FX', route, day: 'Weekday' }), (key, value) => (/Note$|^periodsRead$/.test(key) ? undefined : value));
  };
  it.each(['A400', 'T-20', 'CS8'])('%s: no wait, and one without the rule', async route => {
    expect(await ask(route)).not.toMatch(WAIT);
    expect(await ask(route, p => { delete p.onDemand; })).toMatch(WAIT);
  });
  it('a route listed by hand, as WVU PRT is: no wait', async () => expect(await ask('A400', p => { delete p.bookingRequired; })).not.toMatch(WAIT));
  it('an ordinary exo bus keeps its figures', async () => expect(await ask('140')).toMatch(WAIT));
});

describe('the tools that read the timetable', () => {
  const line = (route: string, onDemand: boolean) => ({ geometry: { type: 'LineString', coordinates: [[-79.3, 43.7], [-79.1, 43.8]] as never }, properties: {
    routeId: route, routeShortName: route, routeLongName: `Route ${route}`, routeType: 3, day: 'Weekday', directionId: 0, headsign: 'Bay', stopOrder: ['A', 'B', 'C'], stopHeadways: { A: 20, B: 20 }, stopPeriodHeadways: { A: { amPeak: 20 }, B: { amPeak: 20 } },
    departuresByHour: { 7: 3, 8: 3 }, ...(onDemand ? { onDemand: true, bookingRequired: true, headway: null, tier: 'span', serviceClass: 'irregular' } : { headway: 20, tier: '20', headwayByPeriod: { amPeak: 20 } }),
  } });
  const stop = (stopId: string, lon: number) => ({ geometry: { type: 'Point', coordinates: [lon, 43.7] as [number, number] }, properties: { stopId, stopName: `Stop ${stopId}`, routeIds: ['20', '943'] } });
  // Each route leaves A every 20 min from 7:00 (the 943 ten minutes later), and calls at B and C.
  const trips = [0, 1].flatMap(route => [420, 440, 460, 480, 500, 520].map(at => at + route * 10).map(at => [route, 0, 1, [0, at, at, 1, at + 5, at + 5, 2, at + 10, at + 10], 1]));
  const use = (onDemand: readonly string[]) => {
    const { index, shards } = splitTimetable({ v: 1, referenceDate: '20270106', days: { Weekday: 'Wednesday', Saturday: null, Sunday: null }, places: ['A', 'B', 'C'], routes: [['20', '20'], ['943', '943']], headsigns: ['Bay'], trips } as never as Timetable);
    data.useStore({ ...memoryStore({ catalog: CATALOG, meta: META, files: { fixture: [line('20', onDemand.includes('20')), line('943', onDemand.includes('943')), stop('A', -79.3), stop('B', -79.2), stop('C', -79.1)] } as never, index: [] }),
      routeNames: async () => ['20', '943'].map((r): [string, string, string | null, string] => [r, r, `Route ${r}`, 'Bus']), timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n]?.places ?? null });
  };
  const ask = async (tool: string, more: object) => await handlers[tool]({ agency: 'FX', day: 'Weekday', ...more }) as Out;
  const BETWEEN = { from_stop: 'Stop A', to_stop: 'Stop C' };
  const am = (a: Out) => a.byWindow.find((w: Out) => w.window.startsWith('AM peak'));
  const the = (a: Out, route: string) => Object.entries(am(a).eachRoute as Out).find(([name]) => name.startsWith(route))![1];

  it('combined_frequency: an on-demand route gives its trips, and is in no combined wait', async () => {
    use([]);
    expect(am(await ask('combined_frequency', BETWEEN)).combined).toMatchObject({ trips: 12, every: expect.stringContaining('every 10 min') });
    use(['20']);
    const mixed = await ask('combined_frequency', BETWEEN);
    expect(am(mixed).combined).toMatchObject({ trips: 6, every: expect.stringContaining('every 20 min') });
    expect(the(mixed, '20')).toEqual({ trips: 6, departures: 6, first: '7 AM', last: '8:40 AM' });
    expect(the(mixed, '943')).toMatchObject({ every: expect.stringContaining('every 20 min') });
    expect(mixed.onDemandRoutes).toMatchObject({ routes: [expect.stringMatching(/^20/)], note: ON_DEMAND_NO_WAIT });
    use(['20', '943']);
    const both = await ask('combined_frequency', BETWEEN);
    expect(am(both).combined).toEqual({ trips: 12, departures: 12, first: '7 AM', last: '8:50 AM' });
    expect(JSON.stringify(both.byWindow)).not.toMatch(WAIT);
  });
  it('routes_at_frequency: an on-demand route keeps its trip count, not only "Irregular"', async () => {
    use(['20']);
    expect((await ask('routes_at_frequency', { period: 'AM peak', every: 30 })).someTripsOnly).toEqual([expect.objectContaining({ schedule: 'some trips (6), but no regular frequency' })]);
  });
  it('transfer_waits: none to or from an on-demand route', async () => {
    const change = { from_route: '20', to_route: '943', stop: 'Stop B' };
    use([]);
    expect(JSON.stringify(await ask('transfer_waits', change))).toMatch(WAIT);
    for (const one of ['20', '943']) {
      use([one]);
      const a = await ask('transfer_waits', change);
      expect(a.noWaits).toBe(ON_DEMAND_NO_WAIT);
      expect(JSON.stringify(a)).not.toMatch(WAIT);
    }
  });
  it('stop_frequency: no longest wait for it, asked by route or for the whole stop', async () => {
    use([]);
    expect(JSON.stringify(await ask('stop_frequency', { stop: 'Stop A', route: '20' }))).toMatch(WAIT);
    use(['20']);
    expect(JSON.stringify(await ask('stop_frequency', { stop: 'Stop A', route: '20' }))).not.toMatch(WAIT);
    const whole = await ask('stop_frequency', { stop: 'Stop A' });
    expect(JSON.stringify(whole.routes.filter((r: Out) => r.route === '20'))).not.toMatch(WAIT);
    expect(whole.onDemandNote).toBe(ON_DEMAND_NO_WAIT);
    use(['20', '943']);
    expect(JSON.stringify(await ask('stop_frequency', { stop: 'Stop A' }))).not.toMatch(WAIT);
  });
});
