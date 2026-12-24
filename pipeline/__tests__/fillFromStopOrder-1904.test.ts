/**
 * Transit-Atlas/Atlas-Internal#1904 (CIV-6277): a route that labels only some trips' direction_id has the rest placed by the order they
 * visit stops. Bis-Man 6 labels 1 of 32 trips; its trips back to Front Avenue were read as direction 0 and were on no row.
 */
import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../types/gtfs';
import { synthesizeMissingDirections } from '../synthesize-directions';

type Run = { dir?: string; headsign: string; stops: string[] };
const OUT = ['front', 'a', 'b', 'c', 'college'];
const BACK = [...OUT].reverse();

function directions(runs: Run[]) {
  const gtfs = {
    agencies: [], calendar: [], calendarDates: [], shapes: [], frequencies: [],
    routes: [{ route_id: 'r', route_short_name: '6', route_long_name: '', route_type: '3' }],
    trips: runs.map((r, i) => ({ trip_id: `t${i}`, route_id: 'r', service_id: 's', trip_headsign: r.headsign, ...(r.dir != null ? { direction_id: r.dir } : {}) })),
    stops: [...new Set(runs.flatMap(r => r.stops))].map(id => ({ stop_id: id, stop_name: id, stop_lat: '46.8', stop_lon: '-100.8' })),
    stopTimes: runs.flatMap((r, i) => r.stops.map((stop_id, k) => ({ trip_id: `t${i}`, stop_id, stop_sequence: String(k + 1), arrival_time: '08:00:00', departure_time: '08:00:00' }))),
  } as unknown as GtfsData;
  const out = synthesizeMissingDirections(gtfs);
  return { dirs: out.trips.map(t => t.direction_id ?? ''), inferred: out.inferredDirectionRouteIds?.has('r') ?? false };
}

describe('a route with one labelled trip (#1904)', () => {
  it('gives the trips back the other direction (Bis-Man 6)', () => {
    expect(directions([
      { dir: '0', headsign: 'College', stops: OUT }, { headsign: 'College', stops: OUT },
      { headsign: 'Front Avenue', stops: BACK }, { headsign: 'Front Avenue', stops: BACK },
    ])).toEqual({ dirs: ['0', '0', '1', '1'], inferred: true });
  });

  it("keeps the feed's own number when its labelled trip runs the less common way", () => {
    expect(directions([
      { dir: '0', headsign: 'Front Avenue', stops: BACK },
      { headsign: 'College', stops: OUT }, { headsign: 'College', stops: OUT },
    ]).dirs).toEqual(['0', '1', '1']);
  });

  it('reads the blanks as direction 0 when the labelled trips disagree with the stop order (CIV-7014)', () => {
    expect(directions([
      { dir: '0', headsign: 'College', stops: OUT }, { dir: '0', headsign: 'Front Avenue', stops: BACK },
      { headsign: 'Short', stops: ['b', 'c', 'college'] },
    ])).toEqual({ dirs: ['0', '0', '0'], inferred: false });
  });

  it('reads the blanks as direction 0 when one trip cannot be placed (CIV-7014)', () => {
    expect(directions([
      { dir: '0', headsign: 'College', stops: OUT }, { headsign: 'College', stops: OUT },
      { dir: '1', headsign: 'Front Avenue', stops: BACK }, { headsign: 'Airport', stops: ['x', 'y', 'z'] },
      { headsign: 'Mall', stops: ['p', 'q', 'w'] },
    ]).dirs).toEqual(['0', '0', '1', '0', '0']);
  });
});
