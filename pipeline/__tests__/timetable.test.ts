import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../types/gtfs';
import { buildTimetable } from '../timetable';
import { agencyProcessOptions } from '../agencyFeeds';
import { normalizeGtfs } from '../preprocess/run';
import { stopToStopRuns } from '../stopToStop';
import { departuresFrom, mergeTimetables, splitTimetable, tripsBetween, shardFor, type Timetable } from '../../shared/timetable';
import { serviceAmountsOf } from '../../shared/serviceAmounts';

// CIV-3205: the hosted MCP's timetable gives the trips stopToStop reads from the schedule itself.
const all = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '1', sunday: '1' };
const weekdays = { ...all, saturday: '0', sunday: '0' };
const st = (trip: string, stop: string, seq: number, time: string, dep = time) => ({ trip_id: trip, stop_id: stop, stop_sequence: String(seq), arrival_time: time, departure_time: dep });
const gtfs = {
  routes: [{ route_id: 'r', route_short_name: '9' }, { route_id: 'f', route_short_name: 'F' }],
  trips: [
    { trip_id: 't1', route_id: 'r', service_id: 's', trip_headsign: 'To B' },
    { trip_id: 't2', route_id: 'r', service_id: 's', trip_headsign: 'To B' },
    { trip_id: 'back', route_id: 'r', service_id: 's', trip_headsign: 'To A' },
    { trip_id: 'wk', route_id: 'r', service_id: 'w', trip_headsign: 'To C' },
    { trip_id: 'freq', route_id: 'f', service_id: 's' },
  ],
  stops: [{ stop_id: 'A1', stop_name: 'A platform', parent_station: 'A' }, { stop_id: 'B', stop_name: 'B' }, { stop_id: 'C', stop_name: 'C' }],
  stopTimes: [
    st('t1', 'A1', 1, '10:00:00'), st('t1', 'B', 2, '10:30:00'),
    st('t2', 'A1', 1, '10:20:00'), st('t2', 'B', 2, '10:45:00', '10:46:00'), st('t2', 'C', 3, '11:00:00'),
    st('back', 'B', 1, '11:00:00'), st('back', 'A1', 2, '11:30:00'),
    st('wk', 'A1', 1, '07:00:00'), st('wk', 'C', 2, '07:40:00'),
    st('freq', 'A1', 1, '00:00:00'), st('freq', 'C', 2, '00:12:00'),
  ],
  frequencies: [{ trip_id: 'freq', start_time: '08:00:00', end_time: '09:00:00', headway_secs: '1200' }],
  calendar: [{ service_id: 's', ...all, start_date: '20260101', end_date: '20271231' }, { service_id: 'w', ...weekdays, start_date: '20260101', end_date: '20271231' }],
  calendarDates: [],
} as unknown as GtfsData;

const read = (t: Timetable) => {
  const { index, shards } = splitTimetable(t);
  return { index, at: (p: string) => shards[shardFor(index, p)].places[p] };
};

describe('timetable (CIV-3205)', () => {
  const t = buildTimetable(gtfs);
  const { index, at } = read(t);

  it('gives the same trips between two places as stopToStop, on each day type', () => {
    for (const [from, to] of [[['A'], ['B']], [['A'], ['C']], [['B'], ['A']], [['A'], ['B', 'C']]] as const) {
      for (const day of ['Weekday', 'Saturday', 'Sunday'] as const) {
        const want = stopToStopRuns(gtfs, new Set(from), new Set(to), day).runs.map(r => [r.start, r.minutes]).sort();
        const got = tripsBetween(index, at, from, to, day).map(r => [r.start, r.minutes]).sort();
        expect(got, `${from}→${to} ${day}`).toEqual(want);
      }
    }
  });

  it('expands frequency trips and keeps weekday-only trips off weekends', () => {
    expect(tripsBetween(index, at, ['A'], ['C'], 'Saturday').filter(r => r.route === 'F').map(r => r.start)).toEqual([480, 500, 520]);
    expect(tripsBetween(index, at, ['A'], ['C'], 'Saturday').some(r => r.start === 420)).toBe(false);
    expect(tripsBetween(index, at, ['A'], ['C'], 'Weekday').some(r => r.start === 420)).toBe(true);
  });

  it('names routes and headsigns, and counts departures that have somewhere to go', () => {
    expect(tripsBetween(index, at, ['A'], ['B'], 'Saturday').map(r => [r.route, r.headsign])).toEqual([['9', 'To B'], ['9', 'To B']]);
    // The return trip ends at A, so A's departures are t1, t2 and the three frequency starts.
    expect(departuresFrom(index, at, ['A'], 'Saturday').map(d => d.start)).toEqual([480, 500, 520, 600, 620]);
  });

  it("reads the week processing read when given it, so an expired feed's timetable isn't empty (CIV-3205)", () => {
    const old = { ...gtfs, calendar: [{ service_id: 's', ...all, start_date: '20240101', end_date: '20240301' }, { service_id: 'w', ...weekdays, start_date: '20240101', end_date: '20240301' }] } as unknown as GtfsData;
    const ids = (d: string) => new Set(d === 'Saturday' || d === 'Sunday' ? ['s'] : ['s', 'w']);
    const byDay = new Map((['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const).map(d => [d, ids(d)]));
    const withWeek = buildTimetable(old, { referenceDate: '20240214', byDay });
    expect(withWeek.referenceDate).toBe('20240214');
    expect(withWeek.trips.length).toBe(t.trips.length);
    expect(withWeek.days.Saturday).toBe('Saturday');
  });

  it('keeps which feed each route came from when a supplemental feed is merged in', () => {
    const extra: Timetable = { ...t, routes: [['rail', 'Red'], ['r', '9']], routeFeeds: undefined };
    const merged = mergeTimetables(t, extra);
    expect(merged.routes.map(r => r[0])).toEqual(['r', 'f', 'rail']);
    expect(merged.routeFeeds).toEqual([0, 0, 1]);
    expect(splitTimetable(merged).index.routeFeeds).toEqual([0, 0, 1]);
  });

  it('puts places near each other in the same shard when it knows where they are, and lists each place\'s shard', () => {
    // A and B a block apart downtown, C 20 km away: with ten visits a shard, A (7) and B (3) share one, C has its own.
    const at: Record<string, { lat: number; lon: number }> = { A: { lat: 43.6500, lon: -79.3800 }, B: { lat: 43.6505, lon: -79.3805 }, C: { lat: 43.8300, lon: -79.2000 } };
    const { index, shards } = splitTimetable(t, p => at[p], 10);
    expect(index.placeShards!.A).toBe(index.placeShards!.B);
    expect(index.placeShards!.C).not.toBe(index.placeShards!.A);
    for (const p of ['A', 'B', 'C']) expect(shards[shardFor(index, p)].places[p]?.length).toBeGreaterThan(0);
    const visits = shards.reduce((n, s) => n + Object.values(s.places).reduce((m, l) => m + l.length / 4, 0), 0);
    expect(visits).toBe(t.trips.reduce((n, x) => n + x[3].length / 3, 0));
  });

  it('keys no child stops where a station has only one (CIV-4513)', () => {
    expect(t.childStops).toBeUndefined();
  });

  it('keys each child stop where a station has several, in its station\'s shard, and keeps them through a merge (CIV-4513, #2315)', () => {
    const twoBays = { ...gtfs, stops: [...gtfs.stops!, { stop_id: 'A2', stop_name: 'A bay 2', parent_station: 'A' }], stopTimes: gtfs.stopTimes!.map(s => (s.trip_id === 'back' && s.stop_id === 'A1' ? { ...s, stop_id: 'A2' } : s)) } as unknown as GtfsData;
    const tt = buildTimetable(twoBays);
    expect(Object.keys(tt.childStops!).sort()).toEqual(['A1', 'A2']);
    const { index, shards } = splitTimetable(tt);
    const a1 = (p: string) => shards[shardFor(index, 'A')].places[p];
    // The station still pools both bays (trip times and the place answers are unchanged); A1 alone has the departures.
    expect(departuresFrom(index, a1, ['A'], 'Saturday').map(d => d.start)).toEqual([480, 500, 520, 600, 620]);
    expect(departuresFrom(index, a1, ['A1'], 'Saturday').map(d => d.start)).toEqual([480, 500, 520, 600, 620]);
    expect(departuresFrom(index, a1, ['A2'], 'Saturday')).toEqual([]);
    expect(a1('A2')!.length / 4).toBe(1);
    const merged = mergeTimetables(tt, tt);
    expect(merged.childStops!.A2).toEqual([...tt.childStops!.A2, tt.childStops!.A2[0] + tt.trips.length, tt.childStops!.A2[1]]);
  });

  it('splits into shards that hold every visit once', () => {
    const { shards } = splitTimetable(t);
    const visits = shards.reduce((n, s) => n + Object.values(s.places).reduce((m, l) => m + l.length / 4, 0), 0);
    expect(visits).toBe(t.trips.reduce((n, x) => n + x[3].length / 3, 0));
  });
});

describe('a trip the file lists twice (CIV-6327)', () => {
  const build = (trips: object[], stopTimes: object[], sameTimeTrips?: 'repeats' | string[]) => buildTimetable({ ...gtfs, frequencies: [], trips, stopTimes, sameTimeTrips } as unknown as GtfsData);
  const ab = [{ trip_id: 'a', route_id: 'r', service_id: 's' }, { trip_id: 'b', route_id: 'r', service_id: 's' }];
  const at10 = (trip: string, end = '10:30:00') => [st(trip, 'A1', 1, '10:00:00'), st(trip, 'B', 2, end)];
  const pair = (second: Record<string, string> = {}, first: Record<string, string> = {}, end?: string, kind?: 'repeats' | string[]) => build([{ ...ab[0], ...first }, { ...ab[1], ...second }], [...at10('a'), ...at10('b', end)], kind);
  const totals = (t: Timetable, day: 'Weekday' | 'Saturday' = 'Weekday') => { const a = serviceAmountsOf(splitTimetable(t).index, day)!.get('r')!; return [a.trips, a.tripMinutes, a.sameTime.trips, a.sameTime.tripMinutes]; };
  const one = { block_id: '1' }, two = { block_id: '2' };
  it('counts once, with nothing beside it, when one vehicle has both, whatever calendar or sign the copy has', () => {
    for (const second of [one, { ...one, service_id: 'w' }, { ...one, trip_headsign: 'To B via C' }]) expect(totals(pair(second, one))).toEqual([1, 30, 0, 0]);
  });
  it('counts once, with the other beside it, when another vehicle has the copy or none is named', () => {
    expect(totals(pair(two, one))).toEqual([1, 30, 1, 30]);
    expect(totals(pair())).toEqual([1, 30, 1, 30]);
  });
  it('tells a repeat from a possible extra bus among three', () => {
    expect(totals(build([{ ...ab[0], ...one }, { ...ab[1], ...two }, { ...ab[1], trip_id: 'c', ...two }], [...at10('a'), ...at10('b'), ...at10('c')]))).toEqual([1, 30, 1, 30]);
  });
  it('compares only trips that run the same day', () => {
    const t = pair({ ...two, service_id: 'w' }, one);
    expect(totals(t)).toEqual([1, 30, 1, 30]);
    expect(totals(t, 'Saturday')).toEqual([1, 30, 0, 0]);
  });
  it('counts two trips that differ by direction or any time', () => {
    for (const t of [pair({ ...one, direction_id: '1' }, one), pair(one, one, '10:35:00')]) expect(totals(t).slice(0, 3)).toEqual([2, expect.any(Number), 0]);
  });
  it('an agency whose own timetable gives each bus once has nothing beside its total (Whitehorse)', () => {
    expect(totals(pair(two, one, undefined, 'repeats'))).toEqual([1, 30, 0, 0]);
    expect(totals(pair(two, one, undefined, ['r']))).toEqual([1, 30, 0, 0]);
  });
  it('still gives a route the setting leaves out its possible extra buses (Dutchess E sends three at 5:15 AM)', () => {
    expect(totals(pair(two, one, undefined, ['f']))).toEqual([1, 30, 1, 30]);
  });
  it('hands the agency\'s setting from its config to the timetable', () => {
    const options = agencyProcessOptions({ slug: 'x', sameTimeTrips: 'repeats' } as never);
    const g = { ...gtfs, frequencies: [], trips: [{ ...ab[0], ...one }, { ...ab[1], ...two }], stopTimes: [...at10('a'), ...at10('b')] } as unknown as GtfsData;
    expect(normalizeGtfs(g, options).sameTimeTrips).toBe('repeats');
  });
  it('keeps every trip in the timetable, and the marks after feeds are joined', () => {
    const t = pair(one, one);
    expect(t.trips).toHaveLength(2);
    expect(t.repeats).toEqual([1, 7]);
    expect(mergeTimetables(t, t).repeats).toEqual([1, 7, 3, 7]);
    // None known is written down too: a timetable with no list was built before the marks.
    const none = pair(two, one);
    expect([none.repeats, splitTimetable(none).index.repeats, mergeTimetables(none, none).repeats]).toEqual([[], [], []]);
    const { repeats: _, ...before } = t;
    expect([mergeTimetables(t, before).repeats, mergeTimetables(before, t).repeats]).toEqual([undefined, undefined]);
  });
});
