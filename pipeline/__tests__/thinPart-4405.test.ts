import { describe, expect, it } from 'vitest';
import { decodeStopRuns } from '../../shared/stopRuns';
import { THIN_PART } from '../pieceParams';
import { directionPieceReadings } from '../pieces';
import type { Stretch } from '../tripSets';
import type { PeriodKey } from '../../shared/rules/periods';
import { thinEnds, directionStretches } from '../stretchDirections';
import { stretchFilterValue, stretchPeriods } from '../stretchPeriods';
import { stopPeriodValues, stopPeriodReads, type DirectionTrip } from '../tripSets';
import { rollupDirection } from '../tripSetRollups';

/** A stretch's own all-day value: the direction rolled up with that stretch alone. */
const stretchesAllDay = (main: NonNullable<ReturnType<typeof directionStretches>['main']>) =>
  rollupDirection({ key: 'b16::0::Weekday', main, tails: [], regularPatternCount: 1, variantTripCount: 0 })!.allDay;

// CIV-4405 (Ryan's pick 1): an end part of a route that runs clearly less often than the rest of the same line gets its
// own figure and map colour, like a branch. NYCT B16 toward Fort Hamilton: 59 stops, the Dahill Rd end (27 stops) and the
// Shore Rd end (10 stops) run less often than the busy middle.

const KM_PER_STOP = 0.5;
const coords = new Map<string, [number, number]>();
const stopIds = Array.from({ length: 59 }, (_, i) => {
  const id = `s${i}`;
  coords.set(id, [47 + (i * KM_PER_STOP) / 111.19, -122]);
  return id;
});
const coord = (id: string) => coords.get(id);

/** A trip serving the given stop indexes; it is at stop i `i` minutes after `atZero` (so every stop's times are the same grid shifted). */
const trip = (id: string, atZero: number, indexes: readonly number[]): DirectionTrip => ({
  tripId: id,
  visits: indexes.map(i => ({ stopId: stopIds[i], minutes: atZero + i })),
});
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** Each variant trip skips its own pair of stops, so no two share a pattern and none is a regular pattern of its own. */
const skipping = (stops: readonly number[], n: number, a: readonly number[], b: readonly number[]) =>
  stops.filter(s => s !== a[n % a.length] && s !== b[Math.floor(n / a.length) % b.length]);

/** Full trips every 30 (Dahill end reads 30); the Shore end (stops 49-58) adds trips every 30 offset by 10 and 20 (reads 10); the middle (27-48) adds trips at the odd 5-minute slots (reads 5). */
function b16Like(): DirectionTrip[] {
  const out: DirectionTrip[] = [];
  let n = 0;
  // Service starts at 04:00, before the AM peak, as real service does: a start inside a period would make later stops look thin.
  for (let t = 240; t <= 1200; t += 30) {
    out.push(trip(`f${t}`, t, range(0, 58)));
    for (const off of [10, 20]) {
      out.push(trip(`v${t + off}`, t + off, skipping(range(27, 58), n, range(28, 37), range(40, 47))));
      n++;
    }
    for (const off of [5, 15, 25]) {
      out.push(trip(`m${t + off}`, t + off, skipping(range(27, 48), n, range(28, 37), range(40, 47))));
      n++;
    }
  }
  return out;
}

describe('a thin end part gets its own section (CIV-4405)', () => {
  const d = directionStretches('b16::0::Weekday', b16Like(), coord);
  const midday = (s: NonNullable<typeof d.main>) => stretchPeriods(s).midday;

  it('the busy middle keeps the route figure; each thin end is a tail of its own', () => {
    expect(d.main!.stops).toEqual(stopIds.slice(27, 49));
    expect(stretchFilterValue(midday(d.main!))).toBe(5);
    expect(d.tails.map(t => [t.stops.length, t.position, t.thin])).toEqual([[27, 'before', true], [10, 'after', true]]);
    expect(d.tails.map(t => stretchFilterValue(midday(t)))).toEqual([30, 10]);
  });

  it('neither thin tail votes for the direction', () => {
    expect(midday(d.main!).counts).toBe(true);
    for (const t of d.tails) expect(midday(t).counts).toBe(false);
  });

  it("the direction's all-day value is the busier part's, never a thin end's (cttransit 52 Saturday read 60, not 30)", () => {
    const r = rollupDirection(d)!;
    expect(r.allDay).toBe(stretchesAllDay(d.main!));
    expect(r.allDay).toBeLessThan(10);
  });

  it('an end every trip serves is never split off, however its spacing reads (Summit Stage X Flyer 19, not 59)', () => {
    // Every trip runs the whole line; at stops 0-28 they come in pairs (a few minutes apart), from stop 29 on they are evenly
    // spaced, so the even end reads sparser by spacing alone.
    const trips: DirectionTrip[] = [];
    for (let t = 240; t <= 1200; t += 60) {
      trips.push(trip(`a${t}`, t, range(0, 58)));
      trips.push({ tripId: `b${t}`, visits: range(0, 58).map(i => ({ stopId: stopIds[i], minutes: t + i + (i < 29 ? 3 : 30) })) });
    }
    const paired = directionStretches('x::0::Weekday', trips, coord);
    const reads = stopPeriodReads(paired.main!.stops, paired.throughTimesAlong!, ['amPeak', 'midday', 'pmPeak'], undefined, undefined, true);
    expect(thinEnds(paired.main!.stops, reads, run => run.length * KM_PER_STOP)).not.toEqual({ head: 0, foot: 0, middleRuns: 0 });
    expect(paired.main!.stops).toEqual(stopIds);
    expect(paired.tails.filter(t => t.thin)).toEqual([]);
  });

  it('extra trips over a few stops of the busier part never make an end every trip serves thin (Summit Stage X Flyer, dry run 4)', () => {
    // As above, plus two short trips over stops 5-14 only, so those stops count more trips than the even end. Every whole-line
    // trip still serves the end: it is not split off.
    const trips: DirectionTrip[] = [];
    for (let t = 240; t <= 1200; t += 60) {
      trips.push(trip(`a${t}`, t, range(0, 58)));
      trips.push({ tripId: `b${t}`, visits: range(0, 58).map(i => ({ stopId: stopIds[i], minutes: t + i + (i < 29 ? 3 : 30) })) });
      if (t <= 300) trips.push({ tripId: `c${t}`, visits: range(5, 15).map(i => ({ stopId: stopIds[i], minutes: t + i + 15 })) });
    }
    const extra = directionStretches('x::0::Weekday', trips, coord);
    expect(extra.main!.stops).toEqual(stopIds);
    expect(extra.tails.filter(t => t.thin)).toEqual([]);
  });

  it('the main stretch keeps a reference stop inside itself', () => {
    expect(d.main!.stops).toContain(d.main!.refStop);
    for (const t of d.tails) expect(t.stops).toContain(t.refStop);
  });

  it('an even route is not split', () => {
    const even = directionStretches('even::0::Weekday', range(0, 200).map(k => trip(`e${k}`, 240 + k * 5, range(0, 58))), coord);
    expect(even.main!.stops).toEqual(stopIds);
    expect(even.tails).toEqual([]);
  });
});

describe('thinEnds size and ratio rules (CIV-4405)', () => {
  const stops = Array.from({ length: 30 }, (_, i) => `s${i}`);
  const km = (run: readonly string[]) => run.length * 0.5;
  /** Reads per stop for one period: `busy` everywhere, `slow` at the stops in `slowAt`. */
  const reads = (busy: number, slow: number, slowAt: (i: number) => boolean) =>
    stops.map((_, i) => ({ midday: slowAt(i) ? slow : busy }));
  const ends = (n: number) => (i: number) => i < n || i >= stops.length - n;

  it('uses the shared piece size and a 1.5 ratio', () => {
    expect(THIN_PART).toEqual({ minStops: 5, minKm: 1, ratio: 1.5 });
  });

  it('splits both ends at the ratio exactly', () => {
    expect(thinEnds(stops, reads(10, 15, ends(6)), km)).toEqual({ head: 6, foot: 6, middleRuns: 0 });
  });

  it('does not split below the ratio (1.4)', () => {
    expect(thinEnds(stops, reads(10, 14, ends(6)), km)).toEqual({ head: 0, foot: 0, middleRuns: 0 });
  });

  it('does not split a thin end of 4 stops', () => {
    expect(thinEnds(stops, reads(10, 30, i => i < 4), km)).toEqual({ head: 0, foot: 0, middleRuns: 0 });
  });

  it('does not split a thin end under 1 km', () => {
    expect(thinEnds(stops, reads(10, 30, ends(6)), run => run.length * 0.15)).toEqual({ head: 0, foot: 0, middleRuns: 0 });
  });

  it('splits only the end that is big enough', () => {
    expect(thinEnds(stops, reads(10, 30, i => i < 6 || i >= 28), km)).toEqual({ head: 6, foot: 0, middleRuns: 0 });
  });

  it('does not split when the busier part left is too short', () => {
    expect(thinEnds(stops, reads(10, 30, i => i < 14 || i >= 18), km)).toEqual({ head: 0, foot: 0, middleRuns: 0 });
  });

  it('leaves a thin run in the middle alone and counts it', () => {
    expect(thinEnds(stops, reads(10, 30, i => i >= 10 && i < 20), km)).toEqual({ head: 0, foot: 0, middleRuns: 1 });
  });

  it('a stop thin in every daytime period with a read counts', () => {
    const r = stops.map((_, i) => ({ amPeak: i < 6 ? 30 : 10, midday: i < 6 ? 20 : 10, pmPeak: i < 6 ? null : 10 }));
    expect(thinEnds(stops, r, km)).toEqual({ head: 6, foot: 0, middleRuns: 0 });
  });

  it('a stop thin in one period only is not thin (FX3: a peak overlay; DDOT 3: service starting inside the AM window)', () => {
    const r = stops.map((_, i) => ({ amPeak: i < 6 ? 30 : 10, midday: 10, pmPeak: 10 }));
    expect(thinEnds(stops, r, km)).toEqual({ head: 0, foot: 0, middleRuns: 0 });
  });

  it('a stop no trip passes is not thin', () => {
    expect(thinEnds(stops, stops.map((_, i) => ({ midday: i < 6 ? null : 10 })), km)).toEqual({ head: 0, foot: 0, middleRuns: 0 });
  });
});

describe('stopPeriodValues is unchanged by the shared helper (CIV-4405)', () => {
  it('encodes exactly the helper reads for every period', () => {
    const d = directionStretches('b16::0::Weekday', b16Like(), coord);
    const line = d.main!.stops;
    const encoded = stopPeriodValues(line, d.throughTimesAlong!);
    const reads = stopPeriodReads(line, d.throughTimesAlong!, ['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight']);
    for (const key of ['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight'] as const) {
      expect(decodeStopRuns(encoded[key])).toEqual(reads.map(r => r[key]));
    }
  });
});

describe('the route figure is read where it was before the split (CIV-4405, dry run 5)', () => {
  it("keeps the old reference stop when it is in the busier part (LA Metro 720 Saturday late 76 read 85, Laketran 10 PM 100 read 110)", () => {
    // Whole-line trips 3 an hour and short trips 2 an hour over stops 0-38: most trips still pass the thin end (39-58), so the whole
    // line was read at s29. The busier part alone has its middle at s19, where the first and last trips of a period fall differently.
    const trips: DirectionTrip[] = [];
    let n = 0;
    for (let t = 240; t <= 1200; t += 60) {
      for (const off of [0, 20, 40]) trips.push(trip(`f${t + off}`, t + off, range(0, 58)));
      for (const off of [10, 30]) { trips.push(trip(`e${t + off}`, t + off, skipping(range(0, 38), n, range(5, 14), range(20, 27)))); n++; }
    }
    const d = directionStretches('l::0::Weekday', trips, coord);
    expect(d.main!.stops).toEqual(stopIds.slice(0, 39));
    expect(d.tails.filter(t => t.thin).map(t => t.stops.length)).toEqual([20]);
    expect(d.main!.refStop).toBe('s29');
  });
});

describe("a split route's busier piece shows the route's figure (CIV-4405, dry run 6)", () => {
  // WMATA F81 weekday AM: the route read every 11 from its busier part while that piece read limited (its trips bunch: 4, 6, 3 an
  // hour) and the thin end read 20. The busier piece's AM departures here bunch the same way, so the piece test alone says limited.
  const busy = [360, 362, 364, 366, 368, 370, 372, 374, 430, 470, 500, 530];
  const piece = (kind: Stretch['kind'], times: number[], thin?: boolean) =>
    ({ kind, stops: ['a', 'b'], refStop: 'a', lengthKm: 3, times, nightTimes: [], tripCount: times.length, ...(thin ? { position: 'after', thin } : {}) }) as unknown as Stretch;
  const main = piece('main', busy);
  const value = (s: Stretch, k: PeriodKey) => (k === 'amPeak' ? (s === main ? 11 : 20) : null);
  it('the busier piece reads the route figure where a thin end is split off', () => {
    const r = directionPieceReadings({ main, tails: [piece('tail', [360, 380, 400, 420, 440, 460, 480, 500, 520], true)] }, value)!;
    expect(r.pieces[0].periods.amPeak).toEqual({ t: 'reading', v: 11 });
    expect(r.pieces[1].periods.amPeak).toMatchObject({ v: 20 });
  });
  it('a busier piece with fewer trips than a card row needs stays limited (3 trips read "Irregular", CIV-2232)', () => {
    const few = piece('main', [360, 362, 470]);
    const r = directionPieceReadings({ main: few, tails: [piece('tail', [360, 380, 400, 420, 440, 460, 480, 500, 520], true)] }, (s, k) => (k === 'amPeak' ? (s === few ? 11 : 20) : null))!;
    expect(r.pieces[0].periods.amPeak).toEqual({ t: 'limited' });
  });
  it('a route with no thin end: the trunk piece reads its stretch figure too, and a branch keeps the piece test (CIV-4744)', () => {
    const branch = piece('tail', busy);
    const r = directionPieceReadings({ main, tails: [branch] }, (s, k) => (k === 'amPeak' ? 11 : null))!;
    expect(r.pieces[0].periods.amPeak).toEqual({ t: 'reading', v: 11 });
    expect(r.pieces[1].periods.amPeak).toEqual({ t: 'limited' });
  });
});
