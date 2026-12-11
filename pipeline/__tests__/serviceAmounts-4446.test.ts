/**
 * CIV-4446: service amounts count each departure once, so an "every X minutes" schedule (frequencies.txt) reads the same
 * as the same service written out trip by trip; km are measured on the shape between the first and last stop.
 */
import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../types/gtfs';
import { buildTimetable } from '../timetable';
import { kmAlongShape, shapeFromLatLon } from '../tripKm';
import { firstDepartureOf, mergeTimetables, serviceAmountsOf, splitTimetable } from '../../shared/timetable';

const all = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '1', sunday: '1' };
const st = (trip: string, stop: string, seq: number, time: string) => ({ trip_id: trip, stop_id: stop, stop_sequence: String(seq), arrival_time: time, departure_time: time });
// A straight line north, about 2.2 km from A to C ([lat, lon], as processing holds shapes).
const shapes = [{ id: 'sh', points: [[43.7, -79.4], [43.71, -79.4], [43.72, -79.4]] as [number, number][] }];
const stops = [{ stop_id: 'A', stop_name: 'A', stop_lat: '43.7', stop_lon: '-79.4' }, { stop_id: 'C', stop_name: 'C', stop_lat: '43.72', stop_lon: '-79.4' }];
const base = { routes: [{ route_id: 'f', route_short_name: 'F' }], stops, shapes, calendar: [{ service_id: 's', ...all, start_date: '20260101', end_date: '20271231' }], calendarDates: [] };

const asFrequencies = {
  ...base,
  trips: [{ trip_id: 'freq', route_id: 'f', service_id: 's', shape_id: 'sh' }],
  stopTimes: [st('freq', 'A', 1, '00:00:00'), st('freq', 'C', 2, '00:12:00')],
  frequencies: [{ trip_id: 'freq', start_time: '08:00:00', end_time: '09:00:00', headway_secs: '1200' }],
} as unknown as GtfsData;
const asTrips = {
  ...base,
  trips: ['08', '0820', '0840'].map(id => ({ trip_id: id, route_id: 'f', service_id: 's', shape_id: 'sh' })),
  stopTimes: [['08', '08:00:00', '08:12:00'], ['0820', '08:20:00', '08:32:00'], ['0840', '08:40:00', '08:52:00']].flatMap(([id, a, c]) => [st(id, 'A', 1, a), st(id, 'C', 2, c)]),
  frequencies: [],
} as unknown as GtfsData;

const amounts = (g: GtfsData) => serviceAmountsOf(splitTimetable(buildTimetable(g)).index, 'Weekday')!.get('f');

describe('service amounts (CIV-4446)', () => {
  it('an every-20-minutes window reads the same as its three trips written out: 3 trips, 36 trip minutes, the same km', () => {
    const f = amounts(asFrequencies), t = amounts(asTrips);
    expect(f).toEqual(t);
    expect([f!.trips, f!.tripMinutes, f!.tripsWithoutKm]).toEqual([3, 36, 0]);
    expect(f!.km).toBeCloseTo(3 * 2.2, 1);
  });

  it('a trip with no shape is counted as a trip but left out of km', () => {
    const noShape = { ...asTrips, trips: asTrips.trips.map(t => ({ ...t, shape_id: undefined })) } as unknown as GtfsData;
    expect(amounts(noShape)).toMatchObject({ trips: 3, km: 0, tripsWithoutKm: 3 });
  });

  it('a loop that ends where it starts reads its whole length, not zero', () => {
    const loop = shapeFromLatLon([[43.7, -79.4], [43.71, -79.4], [43.71, -79.39], [43.7, -79.39], [43.7, -79.4]]);
    const km = kmAlongShape(loop, [{ lat: 43.7, lon: -79.4 }, { lat: 43.71, lon: -79.39 }, { lat: 43.7, lon: -79.4 }]);
    expect(km).toBeCloseTo(loop.total / 1000, 1);
  });

  it('a loop whose first stop sits a few metres nearer the closing segment still reads its whole length (Grand Junction R1)', () => {
    const loop = shapeFromLatLon([[43.7, -79.4], [43.71, -79.4], [43.71, -79.39], [43.7, -79.39], [43.7, -79.4]]);
    const start = { lat: 43.70002, lon: -79.39995 }; // about 2 m from the closing segment, 4 m from the opening one
    const km = kmAlongShape(loop, [start, { lat: 43.71, lon: -79.39 }, start]);
    expect(km).toBeGreaterThan(loop.total / 1000 - 0.1);
  });

  it('an index released before service amounts gives none', () => {
    expect(serviceAmountsOf({ routes: [['f', 'F']], trips: [[0, -1, 1, 2, 480]] }, 'Weekday')).toBeNull();
  });

  // #1568 (CIV-5095): the MCP can tell a timetable built before km (no km anywhere) from trips with no shape.
  it('marks a timetable that measured km, through the merge of supplemental feeds and into the split index', () => {
    const t = buildTimetable(asTrips);
    expect(t.kmMeasured).toBe(true);
    expect(splitTimetable(t).index.kmMeasured).toBe(true);
    expect(mergeTimetables(t, buildTimetable(asTrips)).kmMeasured).toBe(true);
    const { kmMeasured: _k, ...old } = t;
    expect(mergeTimetables(t, old).kmMeasured).toBeUndefined();
    expect(splitTimetable(old).index.kmMeasured).toBeUndefined();
  });

  // #1576: each trip's GTFS direction, so a direction's own first trip can be read (Ottawa 7's 4:30 AM is one direction's).
  it('records each trip\'s direction, through the merge and the split, and reads one direction\'s first start', () => {
    const two = { ...asTrips, trips: (asTrips.trips as Array<Record<string, string>>).map((t, i) => ({ ...t, direction_id: i === 0 ? '1' : '0' })) } as unknown as GtfsData;
    const t = buildTimetable(two);
    expect(t.directions).toEqual([1, 0, 0]);
    const index = splitTimetable(t).index;
    expect(index.directions).toEqual([1, 0, 0]);
    expect(firstDepartureOf(index, ['f'], 'Weekday', 0)).toBe(8 * 60 + 20);
    expect(firstDepartureOf(index, ['f'], 'Weekday', 1)).toBe(8 * 60);
    expect(firstDepartureOf(index, ['f'], 'Weekday')).toBe(8 * 60);
    expect(mergeTimetables(t, buildTimetable(asTrips)).directions).toEqual([1, 0, 0, -1, -1, -1]);
    expect(buildTimetable(asTrips).directions).toBeUndefined();
  });
});
