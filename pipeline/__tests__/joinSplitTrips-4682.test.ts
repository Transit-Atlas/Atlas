import { describe, expect, it } from 'vitest';
import { joinSplitTrips } from '../transforms/join-split-trips';
import { buildTripsLookup } from '../resultExtras';
import { buildShapeSelectionContext } from '../shape-selection';
import type { GtfsData } from '../../types/gtfs';

// CIV-4682: TTC's feed cuts every 63 Ossington run at Ossington Station (northbound: King to Ossington Bay 2, then Bay 2 to
// Cedarvale, same block, 2 minutes apart), so the 63's rows stopped at Ossington.
type T = { id: string; route?: string; dir?: string; block?: string; stops: Array<[string, string, string?]>; shape?: string };
const feed = (trips: T[]): GtfsData => ({
  trips: trips.map(t => ({ trip_id: t.id, route_id: t.route ?? '63', service_id: 'wk', direction_id: t.dir ?? '1', block_id: t.block ?? 'b1', trip_headsign: 'North - 63A Ossington towards Cedarvale Station', ...(t.shape ? { shape_id: t.shape } : {}) })),
  stopTimes: trips.flatMap(t => t.stops.map(([stop_id, arr, dep], i) => ({ trip_id: t.id, stop_id, stop_sequence: String(i + 1), arrival_time: arr, departure_time: dep ?? arr }))),
  shapes: [{ id: 's1', points: [[43.64, -79.42], [43.66, -79.42]] }, { id: 's2', points: [[43.66, -79.42], [43.70, -79.43]] }],
  frequencies: [],
} as unknown as GtfsData);

describe('split trips joined back into one run (CIV-4682)', () => {
  it('joins the 63 halves at Ossington: one trip, one stop time there, both lines end to end', () => {
    const r = joinSplitTrips(feed([
      { id: 'n1', shape: 's1', stops: [['KING', '08:00:00'], ['DUNDAS', '08:05:00'], ['OSS_BAY2', '08:12:00']] },
      { id: 'n2', shape: 's2', stops: [['OSS_BAY2', '08:14:00'], ['STCLAIR', '08:22:00'], ['CEDARVALE', '08:30:00']] },
    ]), new Set(['63']));
    expect(r.joined).toBe(1);
    expect(r.byRoute).toEqual({ 63: 1 });
    expect(r.gtfs.trips.map(t => t.trip_id)).toEqual(['n1']);
    const rows = r.gtfs.stopTimes.filter(s => s.trip_id === 'n1').sort((a, b) => +a.stop_sequence - +b.stop_sequence);
    expect(rows.map(s => s.stop_id)).toEqual(['KING', 'DUNDAS', 'OSS_BAY2', 'STCLAIR', 'CEDARVALE']);
    expect([rows[2].arrival_time, rows[2].departure_time]).toEqual(['08:12:00', '08:14:00']);
    expect(r.gtfs.trips[0].shape_id).toBe('s1+s2');
    expect(r.gtfs.shapes.find(s => s.id === 's1+s2')!.points).toHaveLength(3);
  });

  it('names the joined run by where it ends, its last half\'s headsign (CIV-5205, Niagara 115)', () => {
    const data = feed([
      { id: 'm1', route: '115', stops: [['HUB', '07:15:00'], ['VQ', '07:26:00']] },
      { id: 'm2', route: '115', stops: [['VQ', '07:26:00'], ['TERM', '07:28:00']] },
    ]);
    data.trips[0].trip_headsign = 'Morrison/Dorchester - Bus Terminal';
    data.trips[1].trip_headsign = 'Bus Terminal';
    const r = joinSplitTrips(data, new Set(['115']));
    expect(r.joined).toBe(1);
    expect(r.gtfs.trips.map(t => [t.trip_id, t.trip_headsign])).toEqual([['m1', 'Bus Terminal']]);
  });

  it('Niagara 115: the joined run is the full row, and a stand-alone trip from the split stop is left as it is (CIV-5205)', () => {
    const data = feed([
      { id: 'm1', route: '115', shape: 's1', stops: [['HUB', '07:15:00'], ['DORCH', '07:20:00'], ['VQ', '07:26:00']] },
      { id: 'm2', route: '115', shape: 's2', stops: [['VQ', '07:26:00', '07:27:00'], ['FERRY', '07:30:00'], ['TERM', '07:33:00']] },
      { id: 'short', route: '115', block: 'b9', stops: [['VQ', '06:26:00'], ['FERRY', '06:29:00'], ['TERM', '06:32:00']] },
    ]);
    data.trips[0].trip_headsign = 'Morrison/Dorchester - Bus Terminal';
    for (const t of data.trips.slice(1)) t.trip_headsign = 'Bus Terminal';
    const r = joinSplitTrips(data, new Set(['115']));
    expect(r.byRoute).toEqual({ 115: 1 });
    // One name for the direction: the full run and the short trip share "Bus Terminal", so they read as one row on the whole route.
    expect(r.gtfs.trips.map(t => [t.trip_id, t.trip_headsign]).sort()).toEqual([['m1', 'Bus Terminal'], ['short', 'Bus Terminal']]);
    const rows = r.gtfs.stopTimes.filter(s => s.trip_id === 'm1').sort((a, b) => +a.stop_sequence - +b.stop_sequence);
    expect(rows.map(s => s.stop_id)).toEqual(['HUB', 'DORCH', 'VQ', 'FERRY', 'TERM']);
    expect(rows.map(s => +s.stop_sequence)).toEqual([1, 2, 3, 4, 5]);
    expect([rows[2].arrival_time, rows[2].departure_time]).toEqual(['07:26:00', '07:27:00']);
    expect(r.gtfs.trips.find(t => t.trip_id === 'm1')!.shape_id).toBe('s1+s2');
    expect(r.gtfs.stopTimes.filter(s => s.trip_id === 'short').map(s => s.stop_id)).toEqual(['VQ', 'FERRY', 'TERM']);
  });

  it('the trips lookup answers for a second half with its joined run\'s direction, destination and last stop (CIV-3044)', () => {
    const r = joinSplitTrips(feed([
      { id: 'n1', shape: 's1', stops: [['KING', '08:00:00'], ['DUNDAS', '08:05:00'], ['OSS_BAY2', '08:12:00']] },
      { id: 'n2', shape: 's2', stops: [['OSS_BAY2', '08:14:00'], ['STCLAIR', '08:22:00'], ['CEDARVALE', '08:30:00']] },
    ]), new Set(['63']));
    const byTrip = new Map<string, GtfsData['stopTimes']>();
    for (const st of r.gtfs.stopTimes) (byTrip.get(st.trip_id) ?? byTrip.set(st.trip_id, []).get(st.trip_id)!).push(st);
    const lookup = buildTripsLookup(r.gtfs, byTrip);
    const run = { d: 1, h: 'North - 63A Ossington towards Cedarvale Station', e: 'CEDARVALE' };
    expect(lookup).toEqual({ n1: run, n2: run });
    // A recorded piece whose run is gone adds nothing, as before.
    expect(buildTripsLookup({ ...r.gtfs, joinedSplitTripHeads: { ghost: 'missing-head' } }, byTrip)).toEqual({ n1: run });
  });

  it('leaves apart a turnaround, a wait over 5 minutes, another block, a loop lap and a route not listed', () => {
    const half = (id: string, extra: Partial<T> = {}): T => ({ id, stops: [['A', '08:00:00'], ['B', '08:10:00']], ...extra });
    const cases: T[][] = [
      [half('a'), { id: 'c', dir: '0', stops: [['B', '08:12:00'], ['A', '08:20:00']] }],
      [half('a'), { id: 'c', stops: [['B', '08:16:00'], ['C', '08:20:00']] }],
      [half('a'), { id: 'c', block: 'b2', stops: [['B', '08:12:00'], ['C', '08:20:00']] }],
      [{ id: 'a', stops: [['HUB', '08:00:00'], ['X', '08:10:00'], ['HUB', '08:20:00']] }, { id: 'c', stops: [['HUB', '08:21:00'], ['X', '08:30:00'], ['HUB', '08:40:00']] }],
      [half('a', { route: '29' }), { id: 'c', route: '29', stops: [['B', '08:12:00'], ['C', '08:20:00']] }],
    ];
    for (const trips of cases) expect(joinSplitTrips(feed(trips), new Set(['63'])).joined).toBe(0);
  });

  // CIV-7637: at Pearson Terminal 3 the TTC's 52, 300 and 352 wait up to 23 minutes before going on.
  const ttcWaits = [{ routes: ['52', '300'], stopId: 'T3', minutes: 30 }];
  const toT3 = (route: string): T => ({ id: 'a', route, stops: [['T1', '08:00:00'], ['T3', '08:03:00']] });
  const onward = (route: string, leaves: string): T => ({ id: 'b', route, stops: [['T3', leaves], ['LAWRENCE', '09:40:00']] });
  const both = new Set(['52', '900']);

  it('joins a trip that waits longer at the one stop its settings name, up to that limit (CIV-7637)', () => {
    const r = joinSplitTrips(feed([toT3('52'), onward('52', '08:26:00')]), both, ttcWaits);
    expect(r.byRoute).toEqual({ 52: 1 });
    expect(r.leftAtStop).toEqual({});
    const rows = r.gtfs.stopTimes.filter(s => s.trip_id === 'a');
    expect(rows.map(s => [s.stop_id, s.departure_time])).toEqual([['T1', '08:00:00'], ['T3', '08:26:00'], ['LAWRENCE', '09:40:00']]);
    expect(joinSplitTrips(feed([toT3('52'), onward('52', '08:33:00')]), both, ttcWaits).joined).toBe(1);
  });

  it('counts a trip still left at that stop, so a longer wait in a new schedule is noticed (CIV-7637)', () => {
    const r = joinSplitTrips(feed([toT3('52'), onward('52', '08:34:00')]), both, ttcWaits);
    expect([r.joined, r.leftAtStop]).toEqual([0, { 52: 1 }]);
  });

  it('keeps the usual 5 minutes on other routes there and at other stops of the same route (CIV-7637)', () => {
    expect(joinSplitTrips(feed([toT3('900'), onward('900', '08:26:00')]), both, ttcWaits)).toMatchObject({ joined: 0, leftAtStop: {} });
    expect(joinSplitTrips(feed([toT3('900'), onward('900', '08:06:00')]), both, ttcWaits).joined).toBe(1);
    const elsewhere = (leaves: string): T[] => [
      { id: 'a', route: '52', stops: [['WESTWOOD', '08:00:00'], ['T1', '08:20:00']] },
      { id: 'b', route: '52', stops: [['T1', leaves], ['T3', '08:40:00']] },
    ];
    expect(joinSplitTrips(feed(elsewhere('08:26:00')), both, ttcWaits).joined).toBe(0);
    expect(joinSplitTrips(feed(elsewhere('08:20:00')), both, ttcWaits).joined).toBe(1);
  });

  it('the joined stop takes riders on as its second half does and lets them off as its first half does (CIV-7642, TTC 354)', () => {
    const data = feed([
      { id: 'a', route: '354', stops: [['STARSPRAY', '02:00:00'], ['ROUGE', '02:10:00']] },
      { id: 'b', route: '354', stops: [['ROUGE', '02:13:00'], ['LAWRENCE_E', '03:00:00']] },
    ]);
    data.stopTimes[1].pickup_type = '1';
    data.stopTimes[2].drop_off_type = '1';
    const at = (d: GtfsData) => joinSplitTrips(d, new Set(['354'])).gtfs.stopTimes.find(s => s.stop_id === 'ROUGE')!;
    expect(at(data).pickup_type ?? '0').toBe('0');
    expect(at(data).drop_off_type ?? '0').toBe('0');
    data.stopTimes[2].pickup_type = '1';
    expect(at(data).pickup_type).toBe('1');
  });

  it('joins a route only at the stop its settings name where they say so: the 354 at its eastern loop, not at Rouge Hill GO (CIV-7642)', () => {
    const waits = [{ routes: ['354'], stopId: 'LOOP', minutes: 30, onlyHere: true as const }];
    const at = (stop: string, w: typeof waits | []) => joinSplitTrips(feed([
      { id: 'a', route: '354', stops: [['X', '02:00:00'], [stop, '02:10:00']] },
      { id: 'b', route: '354', stops: [[stop, '02:13:00'], ['Y', '03:00:00']] },
    ]), new Set(['354']), w).joined;
    expect([at('LOOP', waits), at('ROUGE', waits), at('ROUGE', [])]).toEqual([1, 0, 1]);
  });

  it('keeps the first half\'s sign where the settings say so, so a morning 133 names the hospital it stops at (CIV-7642)', () => {
    const halves = (route: string) => {
      const data = feed([
        { id: 'a', route, stops: [['KENNEDY', '07:00:00'], ['HOSPITAL', '07:20:00'], ['FINCH', '07:40:00']] },
        { id: 'b', route, stops: [['FINCH', '07:50:00'], ['LOOP', '08:00:00']] },
      ]);
      data.trips[0].trip_headsign = 'via Scarborough Centre Stn and Centenary Hospital';
      data.trips[1].trip_headsign = 'via Scarborough Centre Stn';
      return data;
    };
    const waits = [{ routes: ['133'], stopId: 'FINCH', minutes: 30, headsign: 'first' as const }, { routes: ['54'], stopId: 'FINCH', minutes: 30 }];
    const sign = (route: string) => joinSplitTrips(halves(route), new Set(['133', '54']), waits).gtfs.trips.map(t => t.trip_headsign);
    expect(sign('133')).toEqual(['via Scarborough Centre Stn and Centenary Hospital']);
    expect(sign('54')).toEqual(['via Scarborough Centre Stn']);
  });

  it('joins a route on weekdays only where its settings say so, and leaves its weekend trips as the feed has them (CIV-7642, TTC 133)', () => {
    const joined = (flags: Record<string, string>, weekdaysOnly: boolean, route = '133', leaves = '07:50:00') => {
      const data = feed([
        { id: 'a', route, stops: [['KENNEDY', '07:00:00'], ['FINCH', '07:40:00']] },
        { id: 'b', route, stops: [['FINCH', leaves], ['LOOP', '08:00:00']] },
      ]);
      const none = { monday: '0', tuesday: '0', wednesday: '0', thursday: '0', friday: '0', saturday: '0', sunday: '0' };
      data.calendar = [{ service_id: data.trips[0].service_id, ...none, ...flags, start_date: '20261220', end_date: '20270102' }];
      const r = joinSplitTrips(data, new Set(['133', '54']), [{ routes: ['133'], stopId: 'FINCH', minutes: 30, ...(weekdaysOnly ? { weekdaysOnly: true as const } : {}) }, { routes: ['54'], stopId: 'FINCH', minutes: 30 }]);
      return [r.joined, r.leftAtStop];
    };
    expect(joined({ monday: '1', friday: '1' }, true)).toEqual([1, {}]);
    for (const day of ['saturday', 'sunday']) {
      expect(joined({ [day]: '1' }, true)).toEqual([0, {}]);
      expect(joined({ [day]: '1' }, true, '133', '07:42:00')).toEqual([0, {}]);
      expect(joined({ [day]: '1' }, false)).toEqual([1, {}]);
      expect(joined({ [day]: '1' }, true, '54')).toEqual([1, {}]);
      expect(joined({ monday: '1', [day]: '1' }, true)).toEqual([0, {}]);
    }
  });

  it('a trip that simply ends at that stop is not reported as left apart (CIV-7642)', () => {
    const ends = joinSplitTrips(feed([toT3('52')]), both, ttcWaits);
    const roundAgain = joinSplitTrips(feed([toT3('52'), { id: 'back', route: '52', dir: '0', stops: [['T3', '08:40:00'], ['T1', '08:44:00']] }, onward('52', '10:30:00')]), both, ttcWaits);
    const otherBus = joinSplitTrips(feed([toT3('52'), { ...onward('52', '08:34:00'), block: 'b2' }]), both, ttcWaits);
    for (const r of [ends, roundAgain, otherBus]) expect(r.leftAtStop).toEqual({});
  });

  it('joining at a stated stop leaves the route\'s other version in: the 52 trips that skip the airport keep their line (CIV-7637)', () => {
    // The halves are 6 and 10 long, the other version 11: under 75% of the joined 16, over 75% of the longer half.
    const line = (id: string, from: number, to: number, lon = 0) => ({ id, points: [[43 + from / 100, lon], [43 + to / 100, lon]] as [number, number][] });
    const data = feed([
      { id: 'a', route: '52', dir: '0', shape: 'west', stops: [['T1', '08:00:00'], ['T3', '08:05:00']] },
      { id: 'b', route: '52', dir: '0', shape: 'east', stops: [['T3', '08:15:00'], ['LAWRENCE', '09:00:00']] },
      { id: 'c', route: '52', dir: '0', block: 'b2', shape: 'other', stops: [['MARTIN_GROVE', '08:10:00'], ['LAWRENCE', '09:10:00']] },
    ]);
    data.shapes = [line('west', 0, 6), line('east', 6, 16), line('other', 5, 16, 0.1)];
    for (const t of data.trips) t.trip_headsign = 'Lawrence';
    const picked = (waits: { routes: string[]; stopId: string; minutes: number }[]) => {
      const r = joinSplitTrips(data, new Set(['52']), waits);
      const ctx = buildShapeSelectionContext(r.gtfs, new Map(), new Set(['wk']));
      return { joined: r.joined, shapes: [...ctx.shapeFilterForPhase1.get('52::0::Lawrence')!].sort(), drawn: ctx.routeDirToDisplayShape.get('52::0') };
    };
    expect(picked([{ routes: ['52'], stopId: 'T3', minutes: 30 }])).toEqual({ joined: 1, shapes: ['other', 'west+east'], drawn: 'other' });
  });
});
