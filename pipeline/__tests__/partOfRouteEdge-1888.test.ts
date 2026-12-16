import { describe, expect, it } from 'vitest';
import { directionStretches } from '../stretchDirections';
import { rollupDirection } from '../tripSetRollups';
import type { DirectionTrip } from '../tripSets';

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

  it('a late start: earlier trips that start past the measuring stop', () => {
    const late = every(1000, 1400, 12).map(m => trip(m, stops));
    const p = edgeOf([...late, ...every(910, 985, 15).map(m => trip(m, stops.slice(13)))]);
    expect(p.edge).toMatchObject({ from: expect.any(Number), partOfRoute: true });
  });
});
