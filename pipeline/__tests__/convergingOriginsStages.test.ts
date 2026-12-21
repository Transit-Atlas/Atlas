import { describe, expect, it } from 'vitest';
import { MIN_TRIPS, buildPatterns, indexStops, indexTrips, pairConverging, planDays, readSlot, type FeedIndex } from '../convergingOrigins';
import type { GtfsData } from '../../types/gtfs';

// Pins two stages of labelConvergingOrigins on a small feed shaped like the one in converging-origins.test.ts:
// two starts, 400 m apart per stop along one line, that run one trunk to one destination under one headsign.
const ids = (n: number, prefix = 's') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const trunk = ids(10);
const patterns = [{ shape: 'A', stops: ['a1', 'a2', ...trunk], trips: MIN_TRIPS + 2 }, { shape: 'B', stops: ['b1', 'b2', ...trunk], trips: MIN_TRIPS + 2 }];
const stopIds = ['a1', 'a2', 'b1', 'b2', ...trunk];
function feedOf(): GtfsData {
  const trips: any[] = []; const stopTimes: any[] = [];
  for (const p of patterns) for (let i = 0; i < p.trips; i++) {
    const id = `${p.shape}-${i}`;
    trips.push({ trip_id: id, route_id: 'R', service_id: 'S', direction_id: '0', trip_headsign: 'Downtown', shape_id: p.shape });
    p.stops.forEach((stopId, seq) => stopTimes.push({ trip_id: id, stop_id: stopId, stop_sequence: String(seq + 1), arrival_time: '08:00:00', departure_time: '08:00:00' }));
  }
  return { agencies: [], routes: [{ route_id: 'R', route_short_name: 'R', route_type: '3' }], trips, stopTimes, calendar: [], calendarDates: [], shapes: [],
    stops: stopIds.map((id, i) => ({ stop_id: id, stop_name: `Stop ${id}`, stop_lat: String(43.6 + i * 0.0036), stop_lon: '-79.4' })) } as unknown as GtfsData;
}
function index(g: GtfsData): FeedIndex {
  const routeGroupKey = new Map([['R', 'R']]);
  const stops = indexStops(g);
  const { tripById, seqs } = indexTrips(g);
  return { routeGroupKey, at: stops.at, tripById, ...buildPatterns(g, routeGroupKey, seqs, stops) };
}

describe('labelConvergingOrigins stages', () => {
  it('buildPatterns makes one pattern per shape, named from its first stop', () => {
    const feed = index(feedOf());
    expect(feed.slots.size).toBe(1);
    const [slot] = [...feed.slots.values()];
    expect([...slot.values()].map(p => [p.shapeId, p.first, p.firstName, p.trips.length])).toEqual([['A', 'a1', 'Stop a1', MIN_TRIPS + 2], ['B', 'b1', 'Stop b1', MIN_TRIPS + 2]]);
  });

  it('readSlot and pairConverging find the two origins that meet on the trunk', () => {
    const feed = index(feedOf());
    const read = readSlot([...feed.slots.values()][0], feed, {});
    expect(read).not.toBeNull();
    const converging = pairConverging(read!.ctx, read!.patterns);
    expect([...converging].map(p => p.first).sort()).toEqual(['a1', 'b1']);
  });

  it('planDays draws one Weekday without a calendar and three day types with one', () => {
    expect(planDays(null).days.map(d => d.day)).toEqual(['Weekday']);
    expect(planDays(new Map()).days.map(d => d.day)).toEqual(['Weekday', 'Saturday', 'Sunday']);
  });
});
