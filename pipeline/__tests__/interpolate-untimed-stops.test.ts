import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GtfsData, GtfsStopTime } from '../../types/gtfs';
import { interpolateUntimedStops } from '../transforms/interpolate-untimed-stops';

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

  // UGA times 48 of its 117 stops and All Points Transit 25 of its 70; every blank stop between
  // timepoints (2,392 rows at UGA, 528 at All Points, counted in the live feeds) dropped out of
  // the stop cards until these configs opted in. Distances increase on every affected trip in both.
  it('is switched on for UGA and All Points Transit, whose feeds leave most stops untimed', () => {
    for (const slug of ['uga', 'all-points-transit']) {
      const config = JSON.parse(readFileSync(resolve(__dirname, `../../config/agencies/${slug}.json`), 'utf8')) as { preprocess?: unknown };
      const steps = Array.isArray(config.preprocess) ? config.preprocess : [config.preprocess];
      expect(steps, slug).toContain('interpolate-untimed-stops');
    }
  });

  it('reads a timed HH:MM row as timed, not blank', () => {
    const { gtfs, filled } = run([st(1, '07:00:00'), st(2, '07:05'), st(3, '07:10:00')]);
    expect(filled).toBe(0);
    expect(gtfs.stopTimes[1].departure_time).toBe('07:05');
  });
});
