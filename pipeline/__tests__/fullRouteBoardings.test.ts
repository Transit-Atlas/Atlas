import { describe, expect, it } from 'vitest';
import { applyFullRouteBoardings, fullRouteBoardings, tripEndStops, type TripStartEntry } from '../fullRouteBoardings.js';

// CIV-4165: a row's first and last boarding over only the trips that run its whole line.
const stops = (...ids: string[]) => ids.map((stop_id, i) => ({ stop_id, stop_sequence: String(i + 1) }));
const tripStops: Record<string, ReturnType<typeof stops>> = {
  full1: stops('A', 'B', 'C', 'D'),
  full2: stops('A', 'B', 'C', 'D'),
  shortEarly: stops('B', 'C', 'D'),
  shortLate: stops('A', 'B', 'C'),
  platform: stops('A1', 'B', 'C', 'D'),
  night: stops('A', 'B', 'C', 'D'),
};
const endsOf = (tripId: string) => tripEndStops(tripStops[tripId]);
const childToParent = new Map([['A1', 'A'], ['D2', 'D']]);
const entry = (tripId: string, mins: number, late = mins): TripStartEntry => ({ tripId, mins, late });
const row = { stopOrder: ['A', 'B', 'C', 'D'] };

describe('fullRouteBoardings', () => {
  it('skips a short trip before the first full one', () => {
    const result = fullRouteBoardings(row, [entry('shortEarly', 6 * 60), entry('full1', 7 * 60), entry('full2', 22 * 60)], endsOf, childToParent);
    expect(result).toEqual({ fullTripFirst: 7 * 60, fullTripLast: 22 * 60 });
  });

  it('skips a short trip after the last full one', () => {
    const result = fullRouteBoardings(row, [entry('full1', 7 * 60), entry('full2', 22 * 60), entry('shortLate', 23 * 60)], endsOf, childToParent);
    expect(result).toEqual({ fullTripFirst: 7 * 60, fullTripLast: 22 * 60 });
  });

  it('counts a trip starting at a child stop of the row first station', () => {
    const result = fullRouteBoardings(row, [entry('platform', 6 * 60 + 30), entry('full1', 7 * 60)], endsOf, childToParent);
    expect(result?.fullTripFirst).toBe(6 * 60 + 30);
    // ...and a row whose stopOrder ends at a platform of the trips' last station.
    expect(fullRouteBoardings({ stopOrder: ['A', 'B', 'C', 'D2'] }, [entry('full1', 7 * 60)], endsOf, childToParent))
      .toEqual({ fullTripFirst: 7 * 60, fullTripLast: 7 * 60 });
  });

  it("reads a night-only trip as the night it ends (#1791's late start), with no first before the day window", () => {
    // 00:45 under a night-only service: addTripStart's late value is 24:45 of the service day.
    const result = fullRouteBoardings(row, [entry('full1', 6 * 60), entry('night', 45, 24 * 60 + 45)], endsOf, childToParent);
    expect(result).toEqual({ fullTripFirst: null, fullTripLast: 24 * 60 + 45 });
  });

  it('leaves the fields unset for a row with no full trips', () => {
    expect(fullRouteBoardings(row, [entry('shortEarly', 6 * 60), entry('shortLate', 23 * 60)], endsOf, childToParent)).toBeUndefined();
    expect(fullRouteBoardings({}, [entry('full1', 7 * 60)], endsOf, childToParent)).toBeUndefined();
  });

  it("uses the row's endStopId where an agency's branchEnds sets one past the stop list", () => {
    expect(fullRouteBoardings({ stopOrder: ['A', 'B', 'C'], endStopId: 'D' }, [entry('shortLate', 6 * 60), entry('full1', 7 * 60)], endsOf, childToParent))
      .toEqual({ fullTripFirst: 7 * 60, fullTripLast: 7 * 60 });
  });
});

describe('applyFullRouteBoardings', () => {
  it('sets the fields per row from its group, reading trip ends by stop_sequence', () => {
    const full = { properties: { stopOrder: ['A', 'B', 'C', 'D'] } as Record<string, unknown> };
    const none = { properties: { stopOrder: ['X', 'Y'] } as Record<string, unknown> };
    const slot = { shortName: '1', dirId: '0', day: 'Weekday' };
    const unordered = new Map(Object.entries(tripStops).map(([id, list]) => [id, [...list].reverse()]));
    applyFullRouteBoardings([[full, slot], [none, slot]], new Map([['1::0::Weekday', [entry('shortEarly', 6 * 60), entry('full1', 7 * 60)]]]), unordered, childToParent);
    expect(full.properties).toMatchObject({ fullTripFirst: 7 * 60, fullTripLast: 7 * 60 });
    expect('fullTripFirst' in none.properties).toBe(false);
  });
});
