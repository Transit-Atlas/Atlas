/**
 * CIV-7322 (Atlas-Internal#2303): Redwood Coast 199 and River Valley 421 (one or two trips each way) answered with an empty stop list
 * and no starting stop, because their rows carry no stopOrder. Their stops are in the timetable.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { currentStore, useStore, stopsInOrderOf } from './atlasData';
import { directionSpansFor } from './atlasData/cardLines';
import type { RouteRows } from './atlasData/routes';
import { memoryStore } from '../shared/mcpMemoryStore';
import { handlers } from './tools';
import { directionsWithoutStops, timetableStopsFor } from './timetableStops';

const before = currentStore();
afterEach(() => useStore(before));

const stop = (id: string, name: string, parent: string | null = null) => ({ id, name, lat: 0, lon: 0, routeIds: ['199'], parent });
/** Eastbound (0) A, B, C twice on weekdays, once from B; westbound (1) C, A once. A Saturday trip and another route's trip never count. */
const places: Record<string, number[]> = {
  A: [0, 0, 398, 398, 1, 0, 930, 930, 3, 1, 460, 460, 4, 0, 500, 500],
  B: [0, 1, 410, 410, 1, 1, 940, 940, 2, 0, 600, 600, 5, 0, 700, 700],
  C: [0, 2, 420, 420, 1, 2, 950, 950, 2, 1, 610, 610, 3, 0, 433, 433, 4, 1, 510, 510, 5, 1, 710, 710],
};
const use = (over: Record<string, unknown> = {}) => useStore({
  ...before,
  stops: async () => [stop('A', 'Grocery Outlet'), stop('B', 'Walmart'), stop('C1', 'Visitor Center', 'C')],
  stopNames: async () => ({}), stopParents: async () => ({}), meta: async () => new Map(),
  timetableIndex: async () => ({
    v: 1, shards: 1, routes: [['199', '199'], ['20', '20']], headsigns: [], tripDirections: [0, 0, 0, 1, 0, 0],
    trips: [[0, -1, 1, 3, 398], [0, -1, 1, 3, 930], [0, -1, 1, 2, 600], [0, -1, 1, 2, 433], [0, -1, 2, 2, 500], [1, -1, 1, 2, 700]],
  }),
  timetableShard: async () => places, ...over,
} as never);
const rows = [{ routeId: '199', directionId: 0, headsign: 'Gasquet', departuresInDay: 3, departuresByHour: { 6: 1, 10: 1, 15: 1 } }, { routeId: '199', directionId: 1, headsign: 'Crescent City', departuresInDay: 1, departuresByHour: { 7: 1 } }] as unknown as RouteRows['rows'];

describe('a route whose rows carry no stop list gets its stops from the timetable (CIV-7322)', () => {
  it('lists each direction in order, the pattern most trips run first', async () => {
    use();
    const read = await timetableStopsFor('redwood', ['199'], 'Weekday', rows);
    expect(read?.patterns).toEqual([
      { directionId: 0, stopOrder: ['A', 'B', 'C'], departuresInDay: 2, headsign: null },
      { directionId: 0, stopOrder: ['B', 'C'], departuresInDay: 1, headsign: null },
      { directionId: 1, stopOrder: ['C', 'A'], departuresInDay: 1, headsign: null },
    ]);
    const lists = await stopsInOrderOf({ slug: 'redwood' } as never, 'Weekday', { rows } as RouteRows, read);
    expect(lists.map(d => d.stopsInOrder)).toEqual([['Grocery Outlet', 'Walmart', 'Visitor Center'], ['Visitor Center', 'Grocery Outlet']]);
    expect(lists.map(d => d.stopCount)).toEqual([3, 2]);
  });
  it('names the starting stop, or each one where its trips start at several', async () => {
    use();
    const spans = directionSpansFor({ rows }, undefined, () => null, null, null, null, await timetableStopsFor('redwood', ['199'], 'Weekday', rows));
    expect(spans[0]).toMatchObject({ from: null, origins: ['Grocery Outlet', 'Walmart'] });
    expect(spans[1]).toMatchObject({ from: 'Visitor Center' });
  });
  it('leaves a direction that has its own list alone', async () => {
    const listed = [{ ...rows[0]!, stopOrder: ['A', 'C'] }, rows[1]!];
    expect([...directionsWithoutStops(listed)]).toEqual([1]);
    use();
    expect((await timetableStopsFor('redwood', ['199'], 'Weekday', listed))?.patterns.map(p => p.directionId)).toEqual([1]);
    expect(await timetableStopsFor('redwood', ['199'], 'Weekday', listed.map(r => ({ ...r, stopOrder: ['A', 'C'] })))).toBeNull();
  });
  it('gives no list with a gap in it: a trip whose stops aren\'t all found is left out', async () => {
    use({ stops: async () => [stop('A', 'Grocery Outlet'), stop('C', 'Visitor Center')] });
    expect((await timetableStopsFor('redwood', ['199'], 'Weekday', rows))?.patterns).toEqual([{ directionId: 1, stopOrder: ['C', 'A'], departuresInDay: 1, headsign: null }]);
  });
  it('gives none without a timetable that knows each trip\'s direction', async () => {
    use({ timetableIndex: async () => null });
    expect(await timetableStopsFor('redwood', ['199'], 'Weekday', rows)).toBeNull();
  });
  it('names the direction by the trips that run its stops, never by another branch\'s row', async () => {
    const branch = [{ ...rows[0]!, headsign: 'Short Town' }, { ...rows[0]!, headsign: 'Far City' }, rows[1]!];
    const trips = [[0, 1, 1, 3, 398], [0, 1, 1, 3, 930], [0, 0, 1, 2, 600], [0, -1, 1, 2, 433], [0, -1, 2, 2, 500], [1, -1, 1, 2, 700]];
    const indexOf = (headsigns: string[], signed = trips) => async () => ({ v: 1, shards: 1, routes: [['199', '199'], ['20', '20']], headsigns, tripDirections: [0, 0, 0, 1, 0, 0], trips: signed });
    const labels = async () => (await stopsInOrderOf({ slug: 'redwood' } as never, 'Weekday', { rows: branch } as RouteRows, await timetableStopsFor('redwood', ['199'], 'Weekday', branch))).map(d => d.direction);
    use({ timetableIndex: indexOf(['SHORT TOWN', 'FAR CITY']) });
    expect((await labels())[0]).toContain('Far City');
    // No signs in the timetable, and rows that disagree: neither name is claimed.
    use({ timetableIndex: indexOf([], trips.map(t => [t[0], -1, ...t.slice(2)])) });
    const [first] = await labels();
    expect(first).not.toContain('Short Town');
    expect(first).not.toContain('Far City');
  });
  it('keeps the rows\' own sign where the timetable writes the route number into it (River Valley 421)', async () => {
    const own = [{ ...rows[0]!, headsign: 'FF RD Express' }, rows[1]!];
    use({ timetableIndex: async () => ({ v: 1, shards: 1, routes: [['199', '199'], ['20', '20']], headsigns: ['199-FF RD Express'], tripDirections: [0, 0, 0, 1, 0, 0], trips: [[0, 0, 1, 3, 398], [0, 0, 1, 3, 930], [0, 0, 1, 2, 600], [0, -1, 1, 2, 433], [0, -1, 2, 2, 500], [1, -1, 1, 2, 700]] }) });
    const [first] = await stopsInOrderOf({ slug: 'redwood' } as never, 'Weekday', { rows: own, shortName: '199', longName: 'Fort Smith' } as unknown as RouteRows, await timetableStopsFor('redwood', ['199'], 'Weekday', own));
    expect(first!.direction).toContain('FF RD Express');
    expect(first!.direction).not.toContain('199');
  });
  it('reads a direction whose only listed row has no trips that day', () => {
    expect([...directionsWithoutStops([{ ...rows[0]!, stopOrder: ['A', 'C'], departuresInDay: 0 }, rows[0]!])]).toEqual([0]);
  });
  it('route_frequency gives those stops', async () => {
    const feature = (r: object) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { routeShortName: '199', routeLongName: 'Gasquet', day: 'Weekday', ...r } });
    const base = memoryStore({ catalog: [{ slug: 'redwood', name: 'Redwood Coast', region: 'California', lastFeedExpiry: '20271231' }] as never, meta: { redwood: { shortName: null, parentAgency: null } } as never, files: { redwood: rows.map(feature) as never } });
    use();
    const { stops, timetableIndex, timetableShard } = currentStore();
    useStore({ ...base, stops, timetableIndex, timetableShard });
    const res = await handlers.route_frequency({ agency: 'Redwood Coast', route: '199', day: 'Weekday', stops: true }) as { stops: Array<{ stopsInOrder: string[] }> };
    expect(res.stops.map(d => d.stopsInOrder)).toEqual([['Grocery Outlet', 'Walmart', 'Visitor Center'], ['Visitor Center', 'Grocery Outlet']]);
  });
});
