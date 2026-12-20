import { describe, expect, it } from 'vitest';
import { directionStretches } from '../stretchDirections';
import { rollupDirection } from '../tripSetRollups';
import type { DirectionTrip } from '../tripSets';
import { routePartwayEdge } from '../../shared/partwayEdge';
import { routeListDisplay } from '../../shared/routeListDisplay';
import type { ShapeProperties } from '../../shared/cardTypes';

// Atlas-Internal#1888: NYC S44 toward Staten Island Mall reads "until 4:43 PM" at the middle of the route, while later
// trips keep leaving and turn back before it. The time is for part of the route, and the edge says so.
const stops = Array.from({ length: 20 }, (_, i) => `s${i}`);
const coord = (id: string): [number, number] => [40.6, -74.1 - Number(id.slice(1)) * 0.006];
const trip = (start: number, line: readonly string[]): DirectionTrip => ({ tripId: `${line.length}-${line[0]}-${start}`, visits: line.map((stopId, i) => ({ stopId, minutes: start + i * 2 })) });
const every = (from: number, to: number, step: number) => { const out: number[] = []; for (let m = from; m <= to; m += step) out.push(m); return out; };
const edgeOf = (trips: DirectionTrip[]) => rollupDirection({ ...directionStretches('S44::1::Weekday', trips, coord), headlineFromTrunk: true })!.period.pmPeak;
// The full route every 12 until 4:15 PM at its first stop.
const full = every(360, 975, 12).map(m => trip(m, stops));

describe('an end read where later short trips never reach says it is for part of the route (#1888)', () => {
  it('S44: nine later trips turn back before the measuring stop', () => {
    const plain = edgeOf(full), p = edgeOf([...full, ...every(993, 1128, 15).map(m => trip(m, stops.slice(0, 8)))]);
    expect(plain.edge?.until).toBeDefined();
    expect(p.edge).toEqual({ ...plain.edge, partOfRoute: true });
    expect(p.filterValue).toBe(plain.filterValue); // words only
  });

  it('the route really ends: no later trips, so the time stays the whole route\'s', () => {
    expect(edgeOf(full).edge).not.toHaveProperty('partOfRoute');
  });

  it('two later short trips are not a schedule', () => {
    expect(edgeOf([...full, ...[993, 1023].map(m => trip(m, stops.slice(0, 8)))]).edge).not.toHaveProperty('partOfRoute');
  });

  it('short trips that stop running before the end change nothing', () => {
    expect(edgeOf([...full, ...every(366, 900, 60).map(m => trip(m, stops.slice(0, 8)))]).edge).not.toHaveProperty('partOfRoute');
  });

  it('Bridgeport 5: later trips go by another path that skips the measuring stop and rejoin', () => {
    const around = [...stops.slice(0, 5), ...stops.slice(16)];
    const p = edgeOf([...full, ...every(993, 1113, 30).map(m => trip(m, around))]);
    expect(p.edge).toMatchObject({ until: expect.any(Number), partOfRoute: true });
    expect(p.filterValue).toBe(edgeOf(full).filterValue);
    // The same path only while the full route still runs: the time is the route's.
    expect(edgeOf([...full, ...every(400, 900, 60).map(m => trip(m, around))]).edge).not.toHaveProperty('partOfRoute');
  });

  it('a late start: earlier trips that start past the measuring stop', () => {
    const late = every(1000, 1400, 12).map(m => trip(m, stops));
    const p = edgeOf([...late, ...every(910, 985, 15).map(m => trip(m, stops.slice(13)))]);
    expect(p.edge).toMatchObject({ from: expect.any(Number), partOfRoute: true });
  });
});

describe('lists say the time is for part of the route (#1888)', () => {
  const row = (partOfRoute?: true) => [{ routeId: '5', day: 'Weekday', directionId: 0, tier: '30', headsign: 'Barnum', stretchRole: 'main',
    stretchMeta: { main: { stops: 20, refStop: 's10', period: { evening: 145 }, departuresByHour: { 19: 2, 20: 2 }, span: { first: 330, last: 1235 } } },
    directionFilterHeadwayByPeriod: { evening: 145 }, routeFilterHeadwayByPeriod: { evening: 145 },
    stretchPeriodEdge: { evening: { until: 1235, every: 30, stretch: 'main', ...(partOfRoute ? { partOfRoute } : {}) } } }] as unknown as ShapeProperties[];
  it('keeps the mark on the list row and its words', () => {
    expect(routePartwayEdge(row(true), 'evening')).toEqual({ until: 1235, every: 30, partOfRoute: true });
    expect(routeListDisplay(row(true), 'evening').edgeText).toBe('every 30 min until 8:35 PM on part of the route');
    expect(routeListDisplay(row(), 'evening').edgeText).toBe('every 30 min until 8:35 PM');
  });
});
