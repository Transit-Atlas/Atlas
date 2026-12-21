// CIV-6510 (CIV-6497 step 1): the stop_times view reads exactly what the row objects hold.
import { describe, expect, it } from 'vitest';
import type { GtfsStopTime } from '../../types/gtfs.js';
import { stopTimesOf } from '../stopTimesView.js';
import { t2m } from '../transit-utils.js';

const row = (trip_id: string, stop_sequence: string, stop_id: string, time: string, extra: Partial<GtfsStopTime> = {}): GtfsStopTime =>
  ({ trip_id, stop_sequence, stop_id, arrival_time: time, departure_time: time, ...extra });

describe('stopTimesOf (CIV-6510)', () => {
  const rows = [
    row('A', '2', 's2', '08:05:00'),
    row('B', '1', 's1', '25:10:30', { pickup_type: '2', stop_headsign: 'North' }),
    row('A', '1', 's1', '08:00:00'),
    row('A', '', 's3', '', { atlasEstimated: true, shape_dist_traveled: '1.5' }),
  ];
  const v = stopTimesOf({ stopTimes: rows });

  it('reads every field as the row holds it', () => {
    expect(v.length).toBe(4);
    rows.forEach((r, i) => {
      expect(v.tripId(i)).toBe(r.trip_id);
      expect(v.stopId(i)).toBe(r.stop_id);
      expect(v.sequenceText(i)).toBe(r.stop_sequence);
      expect(v.sequence(i)).toBe(Number(r.stop_sequence));
      expect(v.arrivalTime(i)).toBe(r.arrival_time);
      expect(v.departureTime(i)).toBe(r.departure_time);
      expect(v.arrivalMinutes(i)).toBe(t2m(r.arrival_time));
      expect(v.departureMinutes(i)).toBe(t2m(r.departure_time));
      for (const f of ['stop_headsign', 'pickup_type', 'drop_off_type', 'location_id', 'shape_dist_traveled'] as const) expect(v.field(i, f)).toBe(r[f]);
      expect(v.estimated(i)).toBe(r.atlasEstimated === true);
    });
  });

  it('lists a trip\'s rows in file order, and none for an unknown trip', () => {
    expect(v.rowsOfTrip('A')).toEqual([0, 2, 3]);
    expect(v.rowsOfTrip('B')).toEqual([1]);
    expect(v.rowsOfTrip('Z')).toEqual([]);
  });

  it('keeps one view per array, and a new one for a replaced array', () => {
    const gtfs = { stopTimes: rows };
    expect(stopTimesOf(gtfs)).toBe(v);
    gtfs.stopTimes = rows.filter(r => r.trip_id === 'B');
    expect(stopTimesOf(gtfs)).not.toBe(v);
    expect(stopTimesOf(gtfs).length).toBe(1);
    expect(stopTimesOf({}).length).toBe(0);
  });
});
