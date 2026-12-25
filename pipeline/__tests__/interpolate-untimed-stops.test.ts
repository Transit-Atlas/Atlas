import { describe, expect, it } from 'vitest';
import type { GtfsData, GtfsStopTime } from '../../types/gtfs';
import { fillPartlyTimedStops, interpolateUntimedStops } from '../transforms/interpolate-untimed-stops';

const st = (seq: number, time: string, dist?: number): GtfsStopTime => ({
  trip_id: 't1', stop_id: `s${seq}`, stop_sequence: String(seq), arrival_time: time, departure_time: time,
  shape_dist_traveled: dist == null ? undefined : String(dist),
});
const run = (stopTimes: GtfsStopTime[]) => interpolateUntimedStops({ stopTimes } as GtfsData);

// #753: Amarillo times only its timepoints; the other stops need interpolated times.
describe('interpolateUntimedStops', () => {
  it('fills untimed stops between timepoints by distance travelled', () => {
    const { gtfs, filled } = run([st(1, '07:00:00', 0), st(2, '', 1), st(3, '', 3), st(4, '07:10:00', 4)]);
    expect(filled).toBe(2);
    expect(gtfs.stopTimes.map(s => s.departure_time)).toEqual(['07:00:00', '07:02:30', '07:07:30', '07:10:00']);
  });

  it('falls back to stop order without usable distances, and past midnight', () => {
    const { gtfs } = run([st(1, '24:50:00'), st(2, ''), st(3, ''), st(4, '25:20:00')]);
    expect(gtfs.stopTimes.map(s => s.arrival_time)).toEqual(['24:50:00', '25:00:00', '25:10:00', '25:20:00']);
  });

  it('leaves stops before the first and after the last timepoint blank', () => {
    const { gtfs, filled } = run([st(1, ''), st(2, '08:00:00'), st(3, '08:05:00'), st(4, '')]);
    expect(filled).toBe(0);
    expect(gtfs.stopTimes.map(s => s.departure_time)).toEqual(['', '08:00:00', '08:05:00', '']);
  });

  // CIV-4443: Evansville METS frequency loops are timed only on the first and last row, which share one stop.
  it('gives a frequency loop timed only at its ends every stop, in order', () => {
    const loop = (seq: number, stop: string, time = ''): GtfsStopTime => ({ trip_id: 'loop', stop_id: stop, stop_sequence: String(seq), arrival_time: time, departure_time: time });
    const { gtfs, filled } = run([loop(0, '860', '06:00:00'), loop(10, 'a'), loop(20, 'b'), loop(30, 'c'), loop(140, '860', '06:40:00')]);
    expect(filled).toBe(3);
    expect(gtfs.stopTimes.map(s => s.stop_id)).toEqual(['860', 'a', 'b', 'c', '860']);
    expect(gtfs.stopTimes.map(s => s.departure_time)).toEqual(['06:00:00', '06:10:00', '06:20:00', '06:30:00', '06:40:00']);
  });

  it('reads a timed HH:MM row as timed, not blank', () => {
    const { gtfs, filled } = run([st(1, '07:00:00'), st(2, '07:05'), st(3, '07:10:00')]);
    expect(filled).toBe(0);
    expect(gtfs.stopTimes[1].departure_time).toBe('07:05');
  });
});

// CIV-6277: Bangor A's stop 161052 has a time on every other bus only, and read as a part of the route with half the buses.
describe('fillPartlyTimedStops', () => {
  const trip = (trip_id: string, times: string[], stops = times.map((_, i) => `s${i}`)) => times.map((time, i): GtfsStopTime => ({
    trip_id, stop_id: stops[i], stop_sequence: String(i + 1), arrival_time: time, departure_time: time, shape_dist_traveled: undefined,
  }));
  const fill = (...trips: GtfsStopTime[][]) => {
    const { gtfs, filled } = fillPartlyTimedStops({ trips: trips.map(t => ({ trip_id: t[0].trip_id, route_id: 'A' })), stopTimes: trips.flat() } as unknown as GtfsData);
    return { filled, times: gtfs.stopTimes.map(s => s.departure_time) };
  };

  it('fills a stop another trip of the same stops is timed at', () => {
    expect(fill(trip('t1', ['07:15:00', '', '07:25:00']), trip('t2', ['07:45:00', '07:53:00', '07:55:00'])))
      .toEqual({ filled: 1, times: ['07:15:00', '07:20:00', '07:25:00', '07:45:00', '07:53:00', '07:55:00'] });
  });

  it('leaves a route the agency keeps as the feed has it (Bangor A, until CIV-7051)', () => {
    const trips = [trip('t1', ['07:15:00', '', '07:25:00']), trip('t2', ['07:45:00', '07:53:00', '07:55:00'])];
    const gtfs = { trips: trips.map(t => ({ trip_id: t[0].trip_id, route_id: 'A' })), stopTimes: trips.flat() } as unknown as GtfsData;
    expect(fillPartlyTimedStops(gtfs, ['A']).filled).toBe(0);
    expect(fillPartlyTimedStops(gtfs, ['V']).filled).toBe(1);
  });

  it('leaves a stop no trip is timed at blank', () => {
    expect(fill(trip('t1', ['07:15:00', '', '07:25:00']), trip('t2', ['07:45:00', '', '07:55:00'])).filled).toBe(0);
  });

  it("leaves a stop blank where only a trip on other stops is timed there", () => {
    expect(fill(trip('t1', ['07:15:00', '', '07:25:00']), trip('t2', ['07:45:00', '07:53:00', '07:55:00'], ['s0', 's1', 's9'])).filled).toBe(0);
  });
});
