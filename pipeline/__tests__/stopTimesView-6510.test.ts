// CIV-6510 (CIV-6497 step 1): the stop_times view reads exactly what the row objects hold.
import { describe, expect, it } from 'vitest';
import type { GtfsStopTime } from '../../types/gtfs.js';
import { readFileSync } from 'node:fs';
import { readStopTimes, stopTimesOf, TripStopTimes } from '../stopTimesView.js';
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

// CIV-6514 (CIV-6497 step 5): the trip map read through the view holds what the hand-built map of row lists held.
describe('TripStopTimes (CIV-6514)', () => {
  const rows = [row('B', '1', 's1', '08:00'), row('A', '2', 's2', '09:05'), row('B', '2', 's2', '08:05'), row('A', '1', 's1', '09:00')];
  const built = new Map<string, GtfsStopTime[]>();
  for (const r of rows) built.set(r.trip_id, [...(built.get(r.trip_id) ?? []), r]);
  const map = new TripStopTimes(stopTimesOf({ stopTimes: rows }));

  it('gives each trip its own rows in file order, trips in first-seen order', () => {
    expect([...map]).toEqual([...built]);
    expect([...map.keys()]).toEqual(['B', 'A']);
    expect(map.get('A')![0]).toBe(rows[1]);
    expect(map.size).toBe(2);
  });
  it('knows a trip with no rows', () => {
    expect(map.get('Z')).toBeUndefined();
    expect(map.has('Z')).toBe(false);
    expect(map.has('A')).toBe(true);
  });
  it('hands out a fresh list each time, so a caller sorting it changes nothing for the next', () => {
    map.get('A')!.sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
    expect(map.get('A')!.map(r => r.stop_sequence)).toEqual(['2', '1']);
  });
});

// CIV-6512 (CIV-6497 step 3): readers loop through readStopTimes, so the store can change under them.
describe('readStopTimes (CIV-6512)', () => {
  it('yields every row in file order, and nothing for a feed without stop_times', () => {
    const rows = [row('A', '1', 's1', '08:00'), row('B', '1', 's2', '09:00')];
    expect([...readStopTimes({ stopTimes: rows })]).toEqual(rows);
    expect([...readStopTimes({})]).toEqual([]);
  });

  const MOVED = ['transit-phase1', 'resultAssembly', 'convergingOrigins', 'directionSplitRoutes', 'feedCompare', 'historyShapes',
    'nearDuplicateTrips', 'noTripPeriods', 'runningTime', 'shape-selection', 'stoppedRoutes', 'stopsMeta', 'stopFeatures', 'bookedRoutes',
    // CIV-6513: the second half.
    'stopToStop', 'synthesize-directions', 'timetable', 'vehiclesNeeded', 'preprocess/merge-identical-shapes', 'preprocess/same-name-routes',
    'preprocess/split-routes', 'transforms/cta-loop-directions', 'transforms/eugene-emx-patterns', 'transforms/last-stop-destinations',
    'transforms/long-name-destinations', 'transforms/wvu-prt-shapes'];
  it.each(MOVED)('%s no longer loops over the stop_times array itself', file => {
    const source = readFileSync(`pipeline/${file}.ts`, 'utf8');
    expect(source).not.toMatch(/of (?:gtfs\.|feed\.)?stopTimes\b/);
    expect(source).not.toMatch(/\(gtfs\.stopTimes \?\? \[\]\)\.map/);
  });
});
