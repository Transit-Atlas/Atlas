/**
 * Transit-Atlas/Atlas-Internal#1654 (CIV-5381): a visit where riders can't board (GTFS pickup_type 1) is an arrival, not a
 * departure. TTC's Kennedy Station Drop-off Platform: routes 20, 21, 38 and others set riders down there before their bus
 * bay (no pickup), while 943 picks up there. Only the no-pickup visits stop counting; every other departure is unchanged.
 */
import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../types/gtfs';
import { buildTimetable } from '../timetable';
import { departuresFrom, mergeTimetables, shardFor, splitTimetable, tripsBetween, type Timetable } from '../../shared/timetable';

const all = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '1', sunday: '1' };
const st = (trip: string, stop: string, seq: number, time: string, pickup?: string) => ({ trip_id: trip, stop_id: stop, stop_sequence: String(seq), arrival_time: time, departure_time: time, ...(pickup != null ? { pickup_type: pickup } : {}) });
const gtfs = {
  routes: [{ route_id: '20', route_short_name: '20' }, { route_id: '943', route_short_name: '943' }],
  trips: [
    { trip_id: 'in20', route_id: '20', service_id: 's', trip_headsign: 'Kennedy Station' },
    { trip_id: 'in20b', route_id: '20', service_id: 's', trip_headsign: 'Kennedy Station' },
    { trip_id: 'x943', route_id: '943', service_id: 's', trip_headsign: 'Kennedy Station' },
  ],
  stops: [{ stop_id: 'MAIN', stop_name: 'Eglinton Ave East at Midland Ave' }, { stop_id: 'DROP', stop_name: 'Kennedy Station Drop-off Platform' }, { stop_id: 'BAY', stop_name: 'Kennedy Station at Bus Bay 11' }],
  stopTimes: [
    // Route 20 sets riders down at the drop-off platform (pickup_type 1), then ends at its bay.
    st('in20', 'MAIN', 1, '08:00:00'), st('in20', 'DROP', 2, '08:10:00', '1'), st('in20', 'BAY', 3, '08:12:00'),
    st('in20b', 'MAIN', 1, '08:30:00', '0'), st('in20b', 'DROP', 2, '08:40:00', '1'), st('in20b', 'BAY', 3, '08:42:00'),
    // 943 picks up at the drop-off platform (pickup_type 0).
    st('x943', 'MAIN', 1, '08:05:00'), st('x943', 'DROP', 2, '08:15:00', '0'), st('x943', 'BAY', 3, '08:20:00'),
  ],
  calendar: [{ service_id: 's', ...all, start_date: '20260101', end_date: '20271231' }],
  calendarDates: [],
} as unknown as GtfsData;

const read = (t: Timetable) => {
  const { index, shards } = splitTimetable(t);
  return { index, at: (p: string) => shards[shardFor(index, p)].places[p] };
};

describe('no-pickup visits are not departures (#1654)', () => {
  const t = buildTimetable(gtfs);
  const { index, at } = read(t);

  it('records each no-pickup visit the trip goes on from, and the index carries them', () => {
    expect(t.noPickup).toEqual([0, 1, 1, 1]);
    expect(index.noPickup).toEqual(t.noPickup);
  });

  it('leaves route 20 out of the drop-off platform\'s departures, and 943 still boards there', () => {
    expect(departuresFrom(index, at, ['DROP'], 'Weekday').map(d => [d.route, d.start])).toEqual([['943', 495]]);
  });

  it('keeps every departure at a normal stop', () => {
    expect(departuresFrom(index, at, ['MAIN'], 'Weekday').map(d => d.route)).toEqual(['20', '943', '20']);
  });

  it('leaves trip_time between stops as it was', () => {
    expect(tripsBetween(index, at, ['MAIN'], ['BAY'], 'Weekday').length).toBe(3);
  });

  it('reads an index built before the field as before', () => {
    const { noPickup: _n, ...old } = index;
    expect(departuresFrom(old, at, ['DROP'], 'Weekday').map(d => d.route)).toEqual(['20', '943', '20']);
  });

  it('keeps a supplemental feed\'s no-pickup visits on its trips\' new numbers', () => {
    const merged = mergeTimetables(t, t);
    expect(merged.noPickup).toEqual([0, 1, 1, 1, 3, 1, 4, 1]);
  });
});
