import { describe, expect, it } from 'vitest';
import { createShapeLegLookup } from '../shapeLegLookup';
import type { AnalysisResult, GtfsData } from '../../types/gtfs';

// CIV-4275: the dedupe's stop-order lookups, moved out of featureDedupe.ts. A route with a trunk shape A (s1-s4), a
// short leg B (s1-s2) whose stops all lie on A, a leg C ending at its own stop s9, and a loop L (s1-s5-s1).
type Trip = NonNullable<GtfsData['trips']>[number];
type StopTime = GtfsData['stopTimes'][number];

const trip = (trip_id: string, shape_id: string, over: Partial<Trip> = {}): Trip =>
  ({ trip_id, route_id: 'R', service_id: 'wk', direction_id: '0', shape_id, trip_headsign: 'Downtown', ...over } as Trip);
const times = (tripId: string, stops: string[]): StopTime[] =>
  stops.map((stop_id, i) => ({ trip_id: tripId, stop_id, stop_sequence: String(i + 1), departure_time: `08:0${i}:00`, arrival_time: `08:0${i}:00` } as StopTime));

const trips = [trip('a', 'A'), trip('b', 'B'), trip('c', 'C'), trip('l', 'L'), trip('x', 'A', { direction_id: '1' })];
const stopTimesByTripId = new Map<string, StopTime[]>([
  ['a', times('a', ['s1', 's2', 's3', 's4'])],
  ['b', times('b', ['s1', 's2'])],
  ['c', times('c', ['s1', 's2', 's9'])],
  ['l', times('l', ['s1', 's5', 's1'])],
  ['x', times('x', ['s4', 's3'])],
]);
const stopsById = new Map(['s1', 's2', 's3', 's4', 's5', 's9'].map(id => [id, { lat: 0, lon: 0 }]));
const routeById = new Map([['R', { route_id: 'R', route_short_name: '7', route_long_name: 'Main' } as NonNullable<GtfsData['routes']>[number]]]);
const lookup = () => createShapeLegLookup(trips, stopTimesByTripId, stopsById, routeById);

describe('createShapeLegLookup (CIV-4275)', () => {
  it("reads each shape's stop sequence by route and direction", () => {
    const l = lookup();
    expect(l.stopSequenceOfShape('R', '0', 'A')).toEqual(['s1', 's2', 's3', 's4']);
    expect(l.stopSequenceOfShape('R', 1, 'A')).toEqual(['s4', 's3']);
    expect(l.stopSequenceOfShape('R', '0', 'nope')).toEqual([]);
  });

  it('a leg runs on other patterns only when every stop is on another shape, the excluded ones left out', () => {
    const l = lookup();
    expect(l.legRunsOnOtherPatterns('R', '0', 'B', ['B'])).toBe(true);
    expect(l.legRunsOnOtherPatterns('R', '0', 'B', ['A', 'B', 'C', 'L'])).toBe(false);
    expect(l.legRunsOnOtherPatterns('R', '0', 'nope', [])).toBe(false);
  });

  it('a leg ends on its own stop when no other shape ends there', () => {
    const l = lookup();
    expect(l.endsOnOwnStop('R', '0', 'C', ['C'])).toBe(true);
    expect(l.endsOnOwnStop('R', '0', 'B', ['B'])).toBe(true);
    expect(l.endsOnOwnStop('R', '0', 'A', [])).toBe(false);
  });

  it('a shape whose trips end where they start is a loop', () => {
    const l = lookup();
    expect(l.shapeIsLoop('R', '0', 'L')).toBe(true);
    expect(l.shapeIsLoop('R', '0', 'A')).toBe(false);
  });

  it("a no-shape result's stop order comes from its longest matching trip", () => {
    const result = { route: 'R', dir: '0', headsign: 'Downtown', serviceIds: ['wk'] } as unknown as AnalysisResult;
    expect(lookup().maplessStopSequenceForResult(result)).toEqual(['s1', 's2', 's3', 's4']);
    expect(lookup().maplessStopSequenceForResult({ ...result, serviceIds: ['sat'] } as AnalysisResult)).toEqual([]);
  });
});
