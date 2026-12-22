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
const places = { coords: new Map<string, { lat: number; lon: number }>(), parentOf: new Map([['A1', 'A'], ['D2', 'D']]) };
const entry = (tripId: string, mins: number, late = mins): TripStartEntry => ({ tripId, mins, late });
const row = { stopOrder: ['A', 'B', 'C', 'D'] };

describe('fullRouteBoardings', () => {
  it('skips a short trip before the first full one', () => {
    const result = fullRouteBoardings(row, [entry('shortEarly', 6 * 60), entry('full1', 7 * 60), entry('full2', 22 * 60)], endsOf, places);
    expect(result).toEqual({ fullTripFirst: 7 * 60, fullTripLast: 22 * 60 });
  });

  it('skips a short trip after the last full one', () => {
    const result = fullRouteBoardings(row, [entry('full1', 7 * 60), entry('full2', 22 * 60), entry('shortLate', 23 * 60)], endsOf, places);
    expect(result).toEqual({ fullTripFirst: 7 * 60, fullTripLast: 22 * 60 });
  });

  it('counts a trip starting at a child stop of the row first station', () => {
    const result = fullRouteBoardings(row, [entry('platform', 6 * 60 + 30), entry('full1', 7 * 60)], endsOf, places);
    expect(result?.fullTripFirst).toBe(6 * 60 + 30);
    // ...and a row whose stopOrder ends at a platform of the trips' last station.
    expect(fullRouteBoardings({ stopOrder: ['A', 'B', 'C', 'D2'] }, [entry('full1', 7 * 60)], endsOf, places))
      .toEqual({ fullTripFirst: 7 * 60, fullTripLast: 7 * 60 });
  });

  it("reads a night-only trip as the night it ends (#1791's late start), with no first before the day window", () => {
    // 00:45 under a night-only service: addTripStart's late value is 24:45 of the service day.
    const result = fullRouteBoardings(row, [entry('full1', 6 * 60), entry('night', 45, 24 * 60 + 45)], endsOf, places);
    expect(result).toEqual({ fullTripFirst: null, fullTripLast: 24 * 60 + 45 });
  });

  it('leaves the fields unset for a row with no full trips', () => {
    expect(fullRouteBoardings(row, [entry('shortEarly', 6 * 60), entry('shortLate', 23 * 60)], endsOf, places)).toBeUndefined();
    expect(fullRouteBoardings({}, [entry('full1', 7 * 60)], endsOf, places)).toBeUndefined();
  });

  it("uses the row's endStopId where an agency's branchEnds sets one past the stop list", () => {
    expect(fullRouteBoardings({ stopOrder: ['A', 'B', 'C'], endStopId: 'D' }, [entry('shortLate', 6 * 60), entry('full1', 7 * 60)], endsOf, places))
      .toEqual({ fullTripFirst: 7 * 60, fullTripLast: 7 * 60 });
  });
});

describe('applyFullRouteBoardings', () => {
  it('sets the fields per row from its group, reading trip ends by stop_sequence', () => {
    const full = { properties: { stopOrder: ['A', 'B', 'C', 'D'] } as Record<string, unknown> };
    const none = { properties: { stopOrder: ['X', 'Y'] } as Record<string, unknown> };
    const slot = { shortName: '1', dirId: '0', day: 'Weekday' };
    const unordered = new Map(Object.entries(tripStops).map(([id, list]) => [id, [...list].reverse()]));
    applyFullRouteBoardings([[full, slot], [none, slot]], new Map([['1::0::Weekday', [entry('shortEarly', 6 * 60), entry('full1', 7 * 60)]]]), unordered, places);
    expect(full.properties).toMatchObject({ fullTripFirst: 7 * 60, fullTripLast: 7 * 60 });
    expect('fullTripFirst' in none.properties).toBe(false);
  });
});

// CIV-6739 (Atlas-Internal#2014): the reported routes' own ends, stop counts and trip times (GTFS, Dec 23 and 27, 2026).
describe('full-route trips at another platform, or back from the other branch', () => {
  type Pattern = { dir: '0' | '1'; from: string; to: string; stops: number; first: number; last: number };
  const at = (lat: number, lon: number) => ({ lat, lon });
  const near = at(43.677, -79.358), nearBy = at(43.678, -79.358), far = at(43.75, -79.34);
  const line = (from: string, to: string, count: number) => [from, ...Array.from({ length: count - 2 }, (_, i) => `${from}>${to}${i}`), to];
  const run = (rows: { dir: string; order: string[] }[], patterns: Pattern[], coords: [string, { lat: number; lon: number }][]) => {
    const features = rows.map(r => [{ properties: { stopOrder: r.order } as Record<string, unknown> }, { shortName: 'R', dirId: r.dir, day: 'Weekday' }] as [{ properties: Record<string, unknown> }, { shortName: string; dirId: string; day: string }]);
    const times = new Map<string, ReturnType<typeof stops>>();
    const starts = new Map<string, TripStartEntry[]>();
    patterns.forEach((p, i) => [p.first, p.last].forEach((mins, j) => {
      times.set(`${i}-${j}`, stops(...line(p.from, p.to, p.stops)));
      starts.set(`R::${p.dir}::Weekday`, [...(starts.get(`R::${p.dir}::Weekday`) ?? []), entry(`${i}-${j}`, mins)]);
    }));
    applyFullRouteBoardings(features, starts, times, { coords: new Map(coords), parentOf: new Map() });
    return features.map(([f]) => [f.properties.fullTripFirst, f.properties.fullTripLast]);
  };

  it('TTC 25 Sunday: the early trips from the street stops at Broadview Station are full trips; the Don Mills short turns are not', () => {
    expect(run(
      [{ dir: '0', order: line('2646', '14637', 54) }, { dir: '1', order: line('14637', '2646', 58) }],
      [
        { dir: '0', from: '2646', to: '14637', stops: 52, first: 433, last: 1516 }, { dir: '0', from: '2646', to: '11926', stops: 52, first: 343, last: 403 },
        { dir: '0', from: '2646', to: '1978', stops: 32, first: 1531, last: 1531 },
        { dir: '1', from: '14637', to: '2646', stops: 56, first: 483, last: 1563 }, { dir: '1', from: '11925', to: '2646', stops: 55, first: 358, last: 418 },
      ],
      [['2646', far], ['14637', near], ['11925', nearBy], ['11926', nearBy], ['1978', at(43.72, -79.34)]],
    )).toEqual([[343, 1516], [358, 1563]]);
  });

  it('MBTA 33: both River St & Milton St stops are the one end, so the day runs 5:12 AM to 7:50 PM', () => {
    expect(run(
      [{ dir: '0', order: line('185', '18975', 32) }, { dir: '1', order: line('18974', '185', 34) }],
      [
        { dir: '0', from: '185', to: '18974', stops: 34, first: 312, last: 790 }, { dir: '0', from: '185', to: '18975', stops: 31, first: 815, last: 1156 },
        { dir: '1', from: '18974', to: '185', stops: 33, first: 341, last: 825 }, { dir: '1', from: '18975', to: '185', stops: 36, first: 848, last: 1190 },
      ],
      [['185', far], ['18974', near], ['18975', nearBy]],
    )).toEqual([[312, 1156], [341, 1190]]);
  });

  it('MBTA 411: the Kennedy Dr trips, on the longer row\'s own line, stay short turns; CT3\'s other end still counts', () => {
    expect(run(
      [{ dir: '0', order: line('53271', '8336', 23) }, { dir: '0', order: line('53271', '4761', 61) }, { dir: '1', order: [...line('4761', '8336', 38), ...line('8336', '53271', 23).slice(1)] }],
      [
        { dir: '0', from: '53271', to: '8336', stops: 22, first: 360, last: 1167 }, { dir: '0', from: '53271', to: '4761', stops: 59, first: 565, last: 957 },
        { dir: '1', from: '4761', to: '53271', stops: 58, first: 561, last: 1044 }, { dir: '1', from: '8336', to: '53271', stops: 23, first: 380, last: 1197 },
      ], [],
    )).toEqual([[360, 1167], [565, 957], [561, 1044]]);
    expect(run(
      [{ dir: '0', order: line('13', '11802', 11) }, { dir: '0', order: line('13', '1805', 12) }, { dir: '1', order: line('1805', '13', 12) }],
      [
        { dir: '0', from: '13', to: '11802', stops: 9, first: 840, last: 1200 }, { dir: '0', from: '13', to: '1805', stops: 10, first: 360, last: 800 },
        { dir: '1', from: '1805', to: '13', stops: 10, first: 390, last: 833 }, { dir: '1', from: '11802', to: '13', stops: 11, first: 862, last: 1230 },
      ], [],
    )).toEqual([[840, 1200], [360, 800], [390, 1230]]);
  });

  it('Cleveland 26 weekday: trips from Westgate, on the row\'s own line and with a row the other way, are short turns', () => {
    // Trips toward Downtown: from Tri-C Westshore (111 stops) and from Westgate (62), which the line passes.
    const long = ['tric', ...line('x', 'y', 48), 'westgate', ...line('p', 'q', 59), 'rockwell'];
    expect(run(
      [{ dir: '0', order: long }, { dir: '1', order: line('rockwell', 'westgate', 62) }, { dir: '1', order: [...long].reverse() }],
      [{ dir: '0', from: 'tric', to: 'rockwell', stops: 111, first: 352, last: 1186 }, { dir: '0', from: 'westgate', to: 'rockwell', stops: 62, first: 200, last: 1580 }], [],
    )[0]).toEqual([352, 1186]);
  });

  it('Decatur 52: the 5:45 AM and 6:00 AM short trips still do not count', () => {
    expect(run(
      [{ dir: '1', order: line('1089', '100998', 48) }, { dir: '0', order: line('100998', '1089', 39) }],
      [
        { dir: '1', from: '1089', to: '100998', stops: 48, first: 375, last: 1095 }, { dir: '1', from: '1089', to: '356', stops: 33, first: 345, last: 345 },
        { dir: '0', from: '100998', to: '1089', stops: 39, first: 407, last: 1127 }, { dir: '0', from: '735', to: '1089', stops: 33, first: 360, last: 360 },
      ],
      [['1089', near], ['100998', far], ['356', at(43.7, -79.35)], ['735', at(43.7, -79.351)]],
    )).toEqual([[375, 1095], [407, 1127]]);
  });

  it('a short piece whose ends sit beside the row ends is still a short turn, and a second row of the direction keeps its own trips', () => {
    expect(run([{ dir: '0', order: line('A', 'D', 20) }], [{ dir: '0', from: 'A', to: 'D', stops: 20, first: 420, last: 1200 }, { dir: '0', from: 'A2', to: 'D', stops: 6, first: 330, last: 1300 }],
      [['A', near], ['A2', nearBy], ['D', at(43.679, -79.358)]])).toEqual([[420, 1200]]);
    expect(run(
      [{ dir: '1', order: line('4761', '53271', 60) }, { dir: '1', order: line('8336', '53271', 23) }, { dir: '0', order: line('53271', '8336', 23) }],
      [{ dir: '1', from: '4761', to: '53271', stops: 58, first: 561, last: 1044 }, { dir: '1', from: '8336', to: '53271', stops: 23, first: 380, last: 1197 }], [],
    )).toEqual([[561, 1044], [380, 1197], [undefined, undefined]]);
  });
});
