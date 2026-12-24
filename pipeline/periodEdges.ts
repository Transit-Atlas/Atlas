/**
 * Period edge readings (CIV-4123, split out of tripSets.ts): a period's late start, early end, slow start,
 * slow end, partial run or one gap, read at a stretch's reference stop. Pure: no I/O.
 */
import type { PeriodEdge } from '../shared/periodEdge.js';
import { PERIOD_COVERAGE_MAX_HEADWAY } from '../shared/periodEligibility.js';
import { isLongWait, namedLongWaits, oneLongWait } from '../shared/oneLongWait.js';
import { ROW_GAP_WORDS_RATIO, SLOW_START_MIN_DEPARTURES, SLOW_START_STEADY_RATIO, SLOW_START_RAGGED_RATIO, SLOW_START_RAGGED_MIN_SHARE } from '../shared/rules/frequency.js';
import {
  departuresInWindow,
  innerMaxGapInWindow,
  medianHeadwayInWindow,
  isSustainedHeadway,
  UNEVEN_GAP_RATIO,
  HEADLINE_MIN_DEPARTURES,
  clockTimes,
} from './headway-utils.js';
import type { StretchPeriod } from './stretchPeriods.js';

/**
 * #934: a period whose value is a late start or an early end around steady service (SF Muni 8BX
 * AM: every 8-11 from 7:17, so a 77-minute wait). `from` is the first departure when the start gap
 * sets the value, `until` the last when the end gap does, `every` the median gap between them.
 */
export interface StretchPeriodEdge extends PeriodEdge {
  /** #1276: the stretch the edge is read on: 'main', or a tail's index (a row's stretchIndex when its stretchRole is 'tail'). */
  stretch?: 'main' | number;
  /** #1888: read on the main stretch, but trips that never serve its measuring stop run on past the time (short trips, NYC S44; another path, Bridgeport 5): it is for part of the route. */
  partOfRoute?: true;
}

/**
 * The edge reading of one period at a stretch's reference stop, or null. Only when `value` (the
 * direction's filter value) is that stretch's full-window wait, an edge gap sets it (a steady
 * period reads its spacing, not its wait, so it never does), and the gaps between departures pass
 * the steadiness gap test: the card can then say when service starts or ends instead of "every
 * 77". One edge only: a period that both starts late and ends early keeps the plain reading.
 * Read like computePeriodCoverageHeadways' window.
 */
export function periodEdge(stretchTimes: readonly number[], start: number, end: number, value: number | null): StretchPeriodEdge | null {
  if (value == null) return null;
  const t = departuresInWindow(stretchTimes, start, end, false);
  if (t.length < HEADLINE_MIN_DEPARTURES) return null;
  return lateStartOrEarlyEnd(t, start, end, value, stretchTimes)
    ?? (slowStartFromEnabled() ? slowStartEdge(t, start, end, value) : null)
    ?? (slowEndUntilEnabled() ? slowEndEdge(t, start, end, value, stretchTimes.some(x => x >= end)) : null);
}

function lateStartOrEarlyEnd(t: readonly number[], start: number, end: number, value: number, all: readonly number[] = t): StretchPeriodEdge | null {
  const gaps = t.slice(1).map((x, i) => x - t[i]);
  const lead = t[0] - start;
  const trail = end - t[t.length - 1];
  const inner = Math.max(...gaps);
  if (Math.ceil(Math.max(lead, trail, inner)) !== value || inner >= value) return null;
  const every = medianHeadwayInWindow([...t], start, end, HEADLINE_MIN_DEPARTURES, true);
  if (every == null || every <= 0 || !isSustainedHeadway(gaps, every)) return null;
  // The wait is rounded up to whole minutes; frequencies.txt spacing can leave fractional times.
  const fromEdge = Math.ceil(lead) === value, untilEdge = Math.ceil(trail) === value;
  if (fromEdge === untilEdge) return null;
  // CIV-3121 (#1906): service that runs on across the period's edge at the same spacing neither starts nor stops there.
  // TransLink R2 toward Park Royal runs every 8 through 3 PM, so the wait from 3:00 to its 3:10 bus is the period line,
  // not a late start: no "every 8 min from 3:10 PM". The same steadiness test, with the gap across the edge added.
  const prev = fromEdge ? Math.max(-Infinity, ...all.filter(x => x < t[0] && x < start)) : -Infinity;
  const next = untilEdge ? Math.min(Infinity, ...all.filter(x => x > t[t.length - 1] && x >= end)) : Infinity;
  if (fromEdge && Number.isFinite(prev) && isSustainedHeadway([t[0] - prev, ...gaps], every)) return null;
  if (untilEdge && Number.isFinite(next) && isSustainedHeadway([...gaps, next - t[t.length - 1]], every)) return null;
  return fromEdge ? { from: t[0], every } : { until: t[t.length - 1], every };
}

/**
 * CIV-1411 (Ryan, 2026-11-13): on by default; ATLAS_SLOW_START_FROM=0 turns it off for comparisons.
 * Card wording only; the filter value and the map are unchanged.
 */
export function slowStartFromEnabled(): boolean {
  return !(typeof process !== 'undefined' && process.env?.ATLAS_SLOW_START_FROM === '0');
}

/** A slow start's steady run must cover at least this many departures (#571: 4 after an allowance). Shared with the card (#773). */
// SLOW_START_STEADY_RATIO: no gap in the steady run is over this many times its typical gap. Tighter than the settled
// steadiness test, which lets LA Metro 165 AM's every 15 from 8:17 pass against every 8 from 7:04: the card would say
// "every 8 from 7:04" for a run that slows again. Stop times are whole minutes, so Line 5's every 3.6 reads gaps of 3 to 5
// against 4.
export { SLOW_START_MIN_DEPARTURES, SLOW_START_STEADY_RATIO };

/**
 * CIV-1411 (Ryan, 2026-11-13: "dont we have a 'x mins from x time' fix for this"): the #1277 / #934
 * "every N from <time>" reading, extended from a period with no service before that time to one
 * that starts slowly. TTC Line 5 westbound AM at Laird leaves 6:06, 6:26, 6:46, every 8.5 to 7:27,
 * then every 3.6 to 9:00: the period reads its longest wait (20), and the card can say "every N
 * from 7:27 AM" instead of a bare 20, N being the longest wait from 7:27 to 9:00. A period starts slowly when all of these hold:
 * - the period's value (its longest wait) is set before the time T: by the wait from the period's
 *   start to its first departure or by a gap between departures before T;
 * - from T to the period's end, SLOW_START_MIN_DEPARTURES departures or more, and no gap (the
 *   wait after the last departure to the period's end included) over SLOW_START_STEADY_RATIO (1.5)
 *   times their own typical gap: steady service to the end, no slowdown and no early end;
 * - the value is over UNEVEN_GAP_RATIO times that typical gap (a real slow start, not noise), and the
 *   service before T is slow too: its middle wait (the wait to the first departure included) is over
 *   SLOW_START_STEADY_RATIO times that gap. A single hole in steady service keeps the one-gap reading;
 * - T is at or before the period's midpoint: the steady run covers at least half of it (D8's
 *   midpoint, as periodPartialEdge). A start that stays slow longer keeps its plain longest wait
 *   (Hamilton 51 AM: every 20 until 7:54).
 * T is the earliest departure that passes, so the card names the first time it holds.
 */
export function slowStartEdge(t: readonly number[], start: number, end: number, value: number): StretchPeriodEdge | null {
  return slowStartEdgeStrict(t, start, end, value)
    ?? slowStartRagged(t, start, end, value);
}

/**
 * CIV-5484 (CIV-4372, Ryan 2026-12-11: "The wait before the first bus or after the last bus is never counted as a gap"):
 * a slow start's slower part reads the longest gap between its buses, rounded up like the period's own value. `waits` is
 * [the wait from the period's start to the first bus, then each gap up to the steady run's first bus]; the first is left out.
 */
export function slowerPartGap(waits: readonly number[]): number {
  const between = waits.slice(1);
  return between.length ? Math.ceil(Math.max(...between)) : 0;
}

/**
 * CIV-6272: the `k` buses before a slow start's steady run, where there are two or more and the longest of their waits (`slower`)
 * reads as a single one (no second wait as long fits after the period's start): the words name these, never `from` less that wait.
 */
const earlyBuses = (t: readonly number[], k: number, start: number, slower: number): { early?: number[] } =>
  (k > 1 && t[k] - slower - start < slower ? { early: t.slice(0, k) } : {});

/**
 * CIV-4372 (Ryan, 2026-12-11, picked 1: "When a part of the day starts slowly and then settles, the card reads 'every N from
 * [time]': [time] is when buses start coming steadily, and N is the longest gap after it. The wait before the first bus or
 * after the last bus is never counted as a gap."): fallback where no start passes the 1.5x test. A ragged but steady run (no gap over 2x its
 * typical gap, the wait to the period's end too) reads "every N from T", N being its longest gap between buses (never
 * the wait to the period's end). T is the earliest start giving the smallest N: where the steady run begins. No
 * midpoint test. The value-set-before-T tests are slowStartEdge's.
 */
export function slowStartRagged(t: readonly number[], start: number, end: number, value: number): StretchPeriodEdge | null {
  // Two passes, earliest start first in each: a strictly steady run (1.5x) covering a third of the period (the
  // midpoint test, relaxed), then a ragged run (no gap over 2x its typical gap).
  for (const [ratio, minShare] of [[SLOW_START_STEADY_RATIO, SLOW_START_RAGGED_MIN_SHARE], [SLOW_START_RAGGED_RATIO, 0]] as const) {
    for (let k = 1; k < t.length; k++) {
      const rest = t.slice(k);
      if (rest.length < SLOW_START_MIN_DEPARTURES) break;
      if (end - rest[0] < minShare * (end - start)) break;
      const every = medianHeadwayInWindow([...rest], rest[0], end, HEADLINE_MIN_DEPARTURES, true);
      if (every == null || every <= 0) continue;
      const gaps = rest.slice(1).map((x, i) => x - rest[i]);
      const inner = Math.max(...gaps);
      // The run begins where it is steady: its first gap must be under 2x the typical gap, so a slow gap is never the start of the run (RTD 120X: 60, 30, 30, 30 starts at the 30s).
      if (gaps[0] >= SLOW_START_RAGGED_RATIO * every) continue;
      // No hole at the end: the last gap and the wait to the period's end are held to 1.5x, so N is never an end wait.
      if (inner > ratio * every || Math.max(gaps[gaps.length - 1], end - rest[rest.length - 1]) > SLOW_START_STEADY_RATIO * every) continue;
      const n = Math.ceil(inner);
      const before = [t[0] - start, ...t.slice(1, k + 1).map((x, i) => x - t[i])];
      const sorted = [...before].sort((a, b) => a - b);
      if (value <= UNEVEN_GAP_RATIO * every || sorted[Math.floor(sorted.length / 2)] <= SLOW_START_STEADY_RATIO * every) return null;
      // Buses before T that already ran at this pace are not a slow start, only a hole (#934: 8, 8, 30, then 8s). The
      // median above counts the wait to the first bus, which can tip it; the gaps between those buses decide alone.
      const between = before.slice(1).sort((a, b) => a - b);
      if (between.length >= 2 && between[Math.floor((between.length - 1) / 2)] <= SLOW_START_STEADY_RATIO * every) return null;
      // CIV-5484 (CIV-4372: the wait before the first bus is never a gap): the slower part reads its longest gap between
      // buses, not the wait from the period's start (TransLink 99 eastbound AM read "every 23 min" for its 6:00 to 6:23 wait).
      const slower = slowerPartGap(before);
      if (Math.ceil(Math.max(...before)) !== value || n >= value) return null;
      // Only the wait to the first bus was slow: a late start at the first bus, at the longest gap from there (CIV-4372).
      return slower > n ? { from: t[k], every: n, before: slower, ...earlyBuses(t, k, start, slower) } : { from: t[0], every: Math.max(n, slower) };
    }
  }
  return null;
}

export function slowStartEdgeStrict(t: readonly number[], start: number, end: number, value: number): StretchPeriodEdge | null {
  const mid = (start + end) / 2;
  for (let k = 1; k < t.length && t[k] <= mid; k++) {
    const rest = t.slice(k);
    if (rest.length < SLOW_START_MIN_DEPARTURES) return null;
    const every = medianHeadwayInWindow([...rest], rest[0], end, HEADLINE_MIN_DEPARTURES, true);
    if (every == null || every <= 0) continue;
    const gaps = rest.slice(1).map((x, i) => x - rest[i]);
    const longest = Math.max(...gaps, end - rest[rest.length - 1]);
    if (longest > SLOW_START_STEADY_RATIO * every) continue;
    if (value <= UNEVEN_GAP_RATIO * every) return null;
    const before = [t[0] - start, ...t.slice(1, k + 1).map((x, i) => x - t[i])];
    // A hole in service that already ran at that pace is not a slow start; it keeps the one-gap reading.
    const sorted = [...before].sort((a, b) => a - b);
    if (sorted[Math.floor(sorted.length / 2)] <= SLOW_START_STEADY_RATIO * every) return null;
    // Ryan (2026-11-13): the card names the longest wait from T on, rounded up like the period's own
    // value, not the typical gap, so it never reads better than the service runs.
    // CIV-5484 (CIV-4372): the slower part's number is its longest gap between buses, never the wait to the first bus.
    const slower = slowerPartGap(before);
    if (Math.ceil(Math.max(...before)) !== value) return null;
    // Only the wait to the first bus was slow: a late start at the first bus, at the longest gap from there (CIV-4372).
    return slower > Math.ceil(longest) ? { from: t[k], every: Math.ceil(longest), before: slower, ...earlyBuses(t, k, start, slower) } : { from: t[0], every: Math.max(Math.ceil(longest), slower) };
  }
  return null;
}

/** CIV-1913: on by default; ATLAS_SLOW_END_UNTIL=0 turns it off for comparisons. Card wording only. */
export function slowEndUntilEnabled(): boolean {
  return !(typeof process !== 'undefined' && process.env?.ATLAS_SLOW_END_UNTIL === '0');
}

/**
 * CIV-1913 (Ryan: "We already have wording for this"): slowStartEdge's mirror, for a period that runs
 * steadily and then slows down. Kingston 701 weekday evening runs every 15 to about 9 PM, then every
 * 30: the period reads its longest wait (30), and the card says "every 15 until <T>, then every 30"
 * with the settled CIV-1241 "until" words. The same tests as slowStartEdge, with no new numbers:
 * - the period's value is set after T: by a gap after T or, where the value counts it, the wait from
 *   the last departure to the period's end;
 * - from the period's start to T, SLOW_START_MIN_DEPARTURES departures or more, and no gap (the wait
 *   from the period's start to the first departure included) over SLOW_START_STEADY_RATIO times their
 *   own typical gap: steady service from the start;
 * - the steady run's longest wait is under the value, so the card names two different numbers;
 * - the service after T is slow: its middle wait (on the same list that sets the value) is over
 *   SLOW_START_STEADY_RATIO times that typical gap. A single hole in steady service keeps the one-gap
 *   reading. slowStartEdge's UNEVEN_GAP_RATIO test is left out: it would drop every 15 then every 30,
 *   the pattern this reading is for (Kingston 701), and the middle-wait test already rules out noise.
 * T is the latest departure that passes, so the card names the last time the faster service holds.
 * Both numbers are longest waits rounded up, as slowStartEdge's (Ryan, 2026-11-13), so neither part
 * reads better than it runs; `then` is the period's value. No midpoint test: both parts are named.
 */
/** CIV-1913: departures after T that a slow-end reading needs before it names a later cadence. */
export const SLOW_END_MIN_LATER_DEPARTURES = 2;

export function slowEndEdge(t: readonly number[], start: number, end: number, value: number, continuesAfter = true): StretchPeriodEdge | null {
  for (let k = t.length - 2; k >= SLOW_START_MIN_DEPARTURES - 1; k--) {
    const head = t.slice(0, k + 1);
    const every = medianHeadwayInWindow([...head], start, head[head.length - 1], HEADLINE_MIN_DEPARTURES, true);
    if (every == null || every <= 0) continue;
    const gaps = head.slice(1).map((x, i) => x - head[i]);
    // CIV-6567 (CIV-4372, Ryan 2026-12-11: "The wait before the first bus or after the last bus is never counted as a gap"):
    // the steady run is judged and named by the gaps between its buses, not the wait from the period's start to its first
    // (RFTA BRT toward 27th St at Rubey Park, midday: first bus 9:20, then every 15 to 10:50 read "every 20").
    const longest = Math.max(...gaps);
    if (longest > SLOW_START_STEADY_RATIO * every) continue;
    if (Math.ceil(longest) >= value) continue;
    // The value is set after T: by the wait to the period's end where the value counts it, else by a gap
    // between departures there (CapMetro 300 southbound: 30 with a 38-minute wait to 11 PM). The middle
    // wait reads the same list.
    const inner = t.slice(k + 1).map((x, i) => x - t[k + i]);
    // "Then every N" is a cadence, so it needs at least two departures after T. One trip after a long hole is a
    // hole, not slower service (CyRide midday: every 15 until 9:45 AM, then one bus at 2:30 PM read "then every 285").
    if (inner.length < SLOW_END_MIN_LATER_DEPARTURES) continue;
    // The wait to the period's end counts only where service runs on past it. Where the last trip ends the day,
    // that wait is not a cadence (BART Grey weekday late: every 7 until 11:51 PM, then trains 15–33 min apart until
    // 12:59 AM, and the 61 is 12:59 to 2 AM), so the card keeps its plain reading.
    const withEnd = continuesAfter ? [...inner, end - t[t.length - 1]] : inner;
    // CIV-6567: a wait to the period's end that is a hole, not the later cadence (over SLOW_START_STEADY_RATIO times the
    // longest gap between the later buses), is the wait after the last bus (CIV-4372): the later part reads its own gaps.
    // RFTA BRT toward 27th St at Rubey Park, midday: every 30 from 10:50 to 12:50, then none to 3 PM read "then every 130".
    const trailingHole = continuesAfter && end - t[t.length - 1] > SLOW_START_STEADY_RATIO * Math.max(...inner);
    const after = trailingHole ? inner
      : Math.ceil(Math.max(...withEnd)) === value ? withEnd : Math.ceil(Math.max(...inner)) === value ? inner : null;
    if (after == null) continue;
    const sorted = [...after].sort((a, b) => a - b);
    // A later T whose steady run already takes in the slower service reads that service's own spacing as
    // typical (CapMetro 300: every 15 to 7:54 PM, then every 30): look earlier.
    const typical = sorted[Math.floor(sorted.length / 2)];
    if (typical <= SLOW_START_STEADY_RATIO * every) continue;
    // #1724 (Ryan, 2026-11-23, "1"): one long wait in otherwise steadier later service is named as a gap, with #773's gap
    // words (ROW_GAP_WORDS_RATIO, no gap over PERIOD_COVERAGE_MAX_HEADWAY), not read as the later cadence (Brampton 1 eastbound
    // weekday evening: every 12 until 7:42 PM, then 18-25 minutes apart with one 37: "then every 25 min, with one 37 min gap").
    // `then` is then the longest of the other waits, so it still never reads better than the service runs; the period's
    // value (the colour and the filter) is unchanged.
    const long = after.filter(w => w > typical * ROW_GAP_WORDS_RATIO);
    if (long.length === 1 && value <= PERIOD_COVERAGE_MAX_HEADWAY) {
      const rest = after.filter(w => w !== long[0]);
      if (rest.length > 0) return { until: t[k], every: Math.ceil(longest), then: Math.ceil(Math.max(...rest)), thenGap: trailingHole ? Math.ceil(long[0]) : value };
    }
    return { until: t[k], every: Math.ceil(longest), then: trailingHole ? Math.ceil(Math.max(...after)) : value };
  }
  return null;
}

/**
 * #934 (Ryan, 2026-10-16): a period the main stretch covers only part of (D8: no departure on one
 * side of its midpoint) with steady spacing where it runs reads "from 7:17am, every 9 min" or
 * "until 5:40pm, every 10 min" instead of "limited".
 */
export function periodPartialEdge(stretchTimes: readonly number[], start: number, end: number): StretchPeriodEdge | null {
  const t = departuresInWindow(stretchTimes, start, end, false);
  if (t.length < HEADLINE_MIN_DEPARTURES) return null;
  const mid = (start + end) / 2;
  const after = t[0] >= mid;
  const before = t[t.length - 1] < mid;
  if (!after && !before) return null;
  const gaps = t.slice(1).map((x, i) => x - t[i]);
  const every = medianHeadwayInWindow(t, start, end, HEADLINE_MIN_DEPARTURES, true);
  if (every == null || every <= 0 || !isSustainedHeadway(gaps, every)) return null;
  return after ? { from: t[0], every } : { until: t[t.length - 1], every };
}

/** D6, narrowed (Ryan, 2026-10-16): service through the period, steady but for one gap inside it. */
export interface StretchPeriodGap {
  every: number;
  gap: number;
}

/** CIV-5029: a row's D6 reading, with both long waits where there are two (`gap` is the longer). */
export type RowPeriodGap = StretchPeriodGap & { gaps?: number[] };

/**
 * The one-gap reading of a period at a stretch's reference stop, or null: departures on both sides
 * of the period's midpoint, exactly one of the gaps a long wait by the shared one-long-wait test (CIV-4837). The caller applies it only to periods that run (D8 and the dominant
 * hole check). `every` is the median gap, `gap` the longest.
 */
export function periodOneGap(stretchTimes: readonly number[], start: number, end: number): StretchPeriodGap | null {
  const steady = steadyPeriodGaps(stretchTimes, start, end);
  return steady && oneLongWait(steady.gaps, steady.every);
}

/**
 * CIV-5029 (Ryan, 2026-12-10, CIV-4831, picked 1: "A card names up to two long waits"): a row's own D6 reading with up to two
 * long waits, on periodOneGap's steady-service checks. `gap` is the longest (the row's own wait), `gaps` both where there
 * are two. Null with none, or with three or more (the card names none). Card wording only: the stretch's D6 reading
 * (periodOneGap) still takes exactly one.
 */
export function periodLongGaps(times: readonly number[], start: number, end: number): RowPeriodGap | null {
  const steady = steadyPeriodGaps(times, start, end);
  const long = steady && namedLongWaits(steady.gaps, steady.every);
  if (!steady || !long || long.length === 0) return null;
  const gap = Math.max(...long);
  return long.length === 2 ? { every: steady.every, gap, gaps: long } : { every: steady.every, gap };
}

/**
 * CIV-6261 (Ryan, 2026-12-16, Metro Transit 54: "shouldn't it be 15 mins with one 23 minute wait or 30 min wait"): steady service
 * whose only long wait (CIV-4837's test) starts in the period and ends after it, at its real length: 10:38 to 11:08 PM is 30, though
 * the filter counts it only to 11 PM. It belongs to the period it starts in, so no wait is named twice. Null where service stops there
 * (no later bus within PERIOD_COVERAGE_MAX_HEADWAY) or the period has a long wait inside it. Words only: no number rule reads it.
 */
export function periodWaitAcross(times: readonly number[], start: number, end: number): StretchPeriodGap | null {
  const steady = steadyPeriodGaps(times, start, end);
  if (!steady || steady.gaps.some(g => isLongWait(g, steady.every))) return null;
  const inside = departuresInWindow(times, start, end, false);
  const wait = Math.min(Infinity, ...times.filter(x => x >= end)) - inside[inside.length - 1];
  return wait <= PERIOD_COVERAGE_MAX_HEADWAY && isLongWait(wait, steady.every) ? { every: steady.every, gap: wait } : null;
}

/** D6's steady-service checks: a period's gaps and median wait, or null where it is not steady service with gaps in it. */
function steadyPeriodGaps(stretchTimes: readonly number[], start: number, end: number): { every: number; gaps: number[] } | null {
  const t = departuresInWindow(stretchTimes, start, end, false);
  if (t.length < 4) return null;
  const mid = (start + end) / 2;
  if (!(t[0] < mid && t[t.length - 1] >= mid)) return null;
  const gaps = t.slice(1).map((x, i) => x - t[i]);
  // One gap inside steady service only where the plain median and the #772 reading agree: where
  // the gaps alternate, the reading rises toward the long gaps (GO 33 PM: every 69, with a 158 min
  // gap), which is not steady service with one gap, so no wording and the card keeps its wait.
  const every = medianHeadwayInWindow(t, start, end, 3, true);
  if (every !== medianHeadwayInWindow(t, start, end, 3)) return null;
  if (every == null || every <= 0) return null;
  return { every, gaps };
}

/** #1749: a period reading set only by the wait to the window's edge: coverage over the cap with no gap inside over it. */
export function edgeOnlyReading(times: readonly number[], start: number, end: number, p: StretchPeriod): boolean {
  // CIV-1958: both yes/no tests in clock minutes (JTA 4's 10:36:10 to 11:36:24 is the timetable's hourly gap).
  const capped = p.coverageClock !== undefined ? p.coverageClock : p.coverage;
  if (capped == null || capped <= PERIOD_COVERAGE_MAX_HEADWAY) return false;
  return (innerMaxGapInWindow(clockTimes(times), start, end) ?? 0) <= PERIOD_COVERAGE_MAX_HEADWAY;
}
