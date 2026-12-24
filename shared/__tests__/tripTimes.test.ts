import { describe, expect, it } from 'vitest';
import { addStopTime, buildRouteTripTimes, measureLateness, mergeRouteTripTimes, routeTripTimesFile, sameTimetableStopPlace, tripStopNames, type TimesByTrip } from '../tripTimes';
import { lastStopDelay, type ScheduledStopTime } from '../stopDelay';
import { serviceDayStartEpoch } from '../liveVehicleDelay';
import { buildShape } from '../shapeProjection';

// CIV-2033: a straight line along latitude 43.65 with stops A-D every 1 km (as stopDelay's last-stop test), timetable
// leaving A at 08:00:00, B 08:02, C 08:04, D 08:06.
const LAT = 43.65;
const lonAt = (m: number) => -79.4 + m / 80_500;
const stopAt = { A: 0, B: 1000, C: 2000, D: 3000 } as const;
const gtfs = () => {
  const timesByTrip: TimesByTrip = new Map();
  (['A', 'B', 'C', 'D'] as const).forEach((id, i) => addStopTime(timesByTrip, { trip_id: 't1', stop_id: id, departure_time: `08:0${i * 2}:00`, stop_sequence: String(i + 1), timepoint: i % 2 ? '1' : '0' }));
  return {
    routes: [{ route_id: 'r504', route_short_name: '504' }, { route_id: 'rX', route_short_name: '5 A' }],
    trips: [{ trip_id: 't1', route_id: 'r504', shape_id: 's1', direction_id: '0' }, { trip_id: 't2', route_id: 'rX', shape_id: 's1', direction_id: '0' }],
    timesByTrip,
    stops: (Object.keys(stopAt) as (keyof typeof stopAt)[]).map(id => ({ stop_id: id, stop_name: `Stop ${id}`, stop_lat: String(LAT), stop_lon: String(lonAt(stopAt[id])) })),
    shapes: [0, 1500, 3000].map((m, i) => ({ shape_id: 's1', shape_pt_sequence: String(i), shape_pt_lat: String(LAT), shape_pt_lon: String(lonAt(m)) })),
  };
};

describe('trip-times files (CIV-2033)', () => {
  it('names a file only for a plain route number, so the Live files filter always passes it', () => {
    expect(routeTripTimesFile('ttc', '504')).toBe('ttc-504-trips.json');
    expect(routeTripTimesFile('ttc', '5 A')).toBeNull();
    expect(routeTripTimesFile('TTC', '504')).toBeNull();
  });

  it('builds one file per route: the pattern placed along its shape, every trip\'s departures and the stop names', () => {
    const files = buildRouteTripTimes('ttc', gtfs());
    expect(files.map(f => f.route)).toEqual(['504']);
    const f = files[0];
    expect(f.patterns.s1.stops.map(([id, along]) => [id, Math.round(along / 10) * 10])).toEqual([['A', 0], ['B', 1000], ['C', 2000], ['D', 3000]]);
    expect(f.trips.t1).toEqual({ p: 's1', t: [['A', 28800, 0], ['B', 28920, 1], ['C', 29040, 0], ['D', 29160, 1]] });
    expect(f.stops.C).toBe('Stop C');
  });

  it("measures the vehicle exactly as History's lastStopDelay does, with the stop's name", () => {
    const f = buildRouteTripTimes('ttc', gtfs())[0];
    const day = serviceDayStartEpoch(Date.parse('2026-12-03T17:00:00Z') / 1000, 'America/Toronto');
    // 10 m/s from A at 08:01: leaves C (2025 m) at 08:04:22.5, 22.5 s late.
    const samples = Array.from({ length: 6 }, (_, i) => ({ t: day + 28800 + 60 + i * 50, lat: LAT, lon: lonAt(i * 500) }));
    const m = measureLateness(f, 't1', samples, 'America/Toronto');
    const times: ScheduledStopTime[] = f.trips.t1.t.map(([stopId, dep, tp]) => ({ stopId, dep, tp: tp === 1 }));
    const pattern = { id: 's1', directionId: 0, shape: buildShape(f.patterns.s1.pts), stops: f.patterns.s1.stops.map(([stopId, along]) => ({ stopId, along })) };
    const history = lastStopDelay(samples, pattern, times, day)!;
    expect(m).toMatchObject({ stopId: 'C', stopName: 'Stop C', delaySec: Math.round(history.delaySec), leftAt: Math.round(history.t) });
    // CIV-5300: every stop it left on the trip, in order; the last is the one above.
    expect(m!.stops.at(-1)).toEqual({ stopId: 'C', delaySec: m!.delaySec, leftAt: m!.leftAt });
    expect(m!.stops.map(st => st.stopId)).toEqual([...m!.stops.map(st => st.stopId)].sort());
    expect(m!.stops.length).toBeGreaterThanOrEqual(2);
    expect(m!.delaySec).toBeGreaterThanOrEqual(20);
    expect(m!.delaySec).toBeLessThanOrEqual(25);
  });

  it('names a stop from its own timetable when the map renumbered the id (CIV-6091)', () => {
    // Real TTC example: id 161 in the trip-times file is Overlea Blvd at William Morgan Dr West Side,
    // but the map's published stops carry Bathurst St at King St West under the same id.
    const timetable = { '161': 'Overlea Blvd at William Morgan Dr West Side' };
    const map = new Map([['161', { name: 'Bathurst St at King St West', lonLat: [-79.388, 43.648] as [number, number] }]]);
    expect(sameTimetableStopPlace('161', timetable, map)).toEqual({ name: 'Overlea Blvd at William Morgan Dr West Side', lonLat: null });
    // No map stop at all still names the stop from the timetable, with no place.
    expect(sameTimetableStopPlace('161', timetable, new Map())).toEqual({ name: 'Overlea Blvd at William Morgan Dr West Side', lonLat: null });
    expect(sameTimetableStopPlace('161', timetable, null)).toEqual({ name: 'Overlea Blvd at William Morgan Dr West Side', lonLat: null });
  });

  it("uses the map's name and place only where the two files agree on the stop, read as the card reads it", () => {
    const timetable = { '161': 'OVERLEA BLVD AT WILLIAM MORGAN DR WEST SIDE' };
    const map = new Map([['161', { name: 'Overlea Blvd at William Morgan Dr West Side', lonLat: [-79.32, 43.71] as [number, number] }]]);
    expect(sameTimetableStopPlace('161', timetable, map)).toEqual({ name: 'Overlea Blvd at William Morgan Dr West Side', lonLat: [-79.32, 43.71] });
  });

  it('gives no name the timetable does not have, never the map name alone', () => {
    const map = new Map([['161', { name: 'Bathurst St at King St West', lonLat: [-79.388, 43.648] as [number, number] }]]);
    expect(sameTimetableStopPlace('161', {}, map)).toEqual({ name: null, lonLat: null });
    expect(sameTimetableStopPlace('161', { '161': '161' }, map)).toEqual({ name: null, lonLat: null });
  });

  it('keeps an older timetable\'s trip with its own pattern and stop names when the timetable changes', () => {
    // Old timetable: stop C is Oldford Road, and tOld runs only in it. New timetable: C is Newbridge Road, tOld gone.
    const oldGtfs = gtfs();
    oldGtfs.trips.push({ trip_id: 'tOld', route_id: 'r504', shape_id: 's1', direction_id: '0' });
    (['A', 'B', 'C', 'D'] as const).forEach((id, i) => addStopTime(oldGtfs.timesByTrip, { trip_id: 'tOld', stop_id: id, departure_time: `08:0${i * 2}:00`, stop_sequence: String(i + 1), timepoint: i % 2 ? '1' : '0' }));
    for (const s of oldGtfs.stops) if (s.stop_id === 'C') s.stop_name = 'Oldford Road';
    const newGtfs = gtfs();
    for (const s of newGtfs.stops) if (s.stop_id === 'C') s.stop_name = 'Newbridge Road';
    const [f] = mergeRouteTripTimes([[buildRouteTripTimes('ttc', oldGtfs)[0]], [buildRouteTripTimes('ttc', newGtfs)[0]]]);
    // The old-only trip keeps its own pattern version (not the newest timetable's plain key) and its own names.
    expect(f.trips.tOld).toBeDefined();
    expect(f.trips.t1.p).toBe('s1');
    expect(f.trips.tOld.p).not.toBe('s1');
    expect(Object.keys(f.patterns).sort()).toEqual(['s1', 's1#1']);
    expect(f.patterns[f.trips.tOld.p].names).toEqual({ C: 'Oldford Road' });
    expect(f.stops.C).toBe('Newbridge Road');
    expect(tripStopNames(f, 'tOld').C).toBe('Oldford Road');
    expect(tripStopNames(f, 't1').C).toBe('Newbridge Road');
    // Measured on the same positions, each trip names stop C from its own timetable.
    const day = serviceDayStartEpoch(Date.parse('2026-12-03T17:00:00Z') / 1000, 'America/Toronto');
    const samples = Array.from({ length: 6 }, (_, i) => ({ t: day + 28800 + 60 + i * 50, lat: LAT, lon: lonAt(i * 500) }));
    expect(measureLateness(f, 'tOld', samples, 'America/Toronto')).toMatchObject({ stopId: 'C', stopName: 'Oldford Road' });
    expect(measureLateness(f, 't1', samples, 'America/Toronto')).toMatchObject({ stopId: 'C', stopName: 'Newbridge Road' });
  });

  it('shares one pattern when two timetables repeat it unchanged, so merging them adds nothing', () => {
    const [f] = mergeRouteTripTimes([[buildRouteTripTimes('ttc', gtfs())[0]], [buildRouteTripTimes('ttc', gtfs())[0]]]);
    expect(Object.keys(f.patterns)).toEqual(['s1']);
    expect(f.patterns.s1.names).toBeUndefined();
    expect(f.stops.C).toBe('Stop C');
  });

  it('gives nothing for a trip not in the timetable or with under two positions (never a guessed "on time")', () => {
    const f = buildRouteTripTimes('ttc', gtfs())[0];
    const day = serviceDayStartEpoch(Date.parse('2026-12-03T17:00:00Z') / 1000, 'America/Toronto');
    const samples = [{ t: day + 28860, lat: LAT, lon: lonAt(0) }, { t: day + 28960, lat: LAT, lon: lonAt(1100) }];
    expect(measureLateness(f, 'nope', samples, 'America/Toronto')).toBeNull();
    expect(measureLateness(f, 't1', samples.slice(0, 1), 'America/Toronto')).toBeNull();
  });
});
