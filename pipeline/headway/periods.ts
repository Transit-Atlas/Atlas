import { BUNCHED_DEPARTURE_MINUTES } from '../../shared/combinedService.js';
import type { HeadwayByHour, PeriodGapSpread, PeriodTopGaps, RouteDepartureSpan } from '../../shared/routeProperties.js';
import { median } from '../../shared/segmentStats.js';
import { PERIOD_MINUTES as PERIODS, SPARKLINE_HOURS, type HeadwayByHourMaxGap, type HeadwayByPeriod, type HeadwayByPeriodMaxGap, type HeadwayByPeriodRange, type PeriodKey } from '../../shared/config.js';
import { MIN_SCHEDULE_DEPARTURES, RANGE_HOLE_MIN_EXTRA_MINUTES, RANGE_HOLE_MIN_GAPS, RANGE_HOLE_MIN_RATIO } from '../../shared/rules/frequency.js';
import { adaptiveMedianHeadwayInWindow, clockMinute, departuresInWindow, forCrossMidnightWindow, medianHeadwayInWindow, oncePerClockMinute, withNextMorning } from './windows.js';
import { isSteadyPeriodGaps, isSustainedHeadway, periodHeadwayInWindow } from './sustained.js';

/** A window the period readers read: a period, or a CIV-2013 chart window read the same way (pipeline/tripSets.ts). */
export type ReadWindow = { readonly key: string; readonly start: number; readonly end: number };
const PERIOD_READ_WINDOWS: readonly ReadWindow[] = (Object.keys(PERIODS) as PeriodKey[]).map(key => ({ key, ...PERIODS[key] }));

// The median deliberately stays based on departures inside the period. A separate max-gap value
// below captures the part of every departure gap that overlaps the period, including boundary-
// crossing gaps, without letting one large gap change the existing median.
export function computePeriodHeadways(departureTimes: number[], typical = true, windows: readonly ReadWindow[] = PERIOD_READ_WINDOWS): HeadwayByPeriod {
  const result: Record<string, number | null> = {};
  for (const { key, start, end } of windows) {
    result[key] = key in PERIODS
      ? periodHeadwayInWindow(departureTimes, key as PeriodKey, typical)
      : medianHeadwayInWindow(forCrossMidnightWindow([...departureTimes], end), start, end, MIN_SCHEDULE_DEPARTURES, typical);
  }
  return result as HeadwayByPeriod;
}

/** Worst wait across the entire period, including both window edges, rounded up to minutes.
 * Unlike the historical median and max gap, this also measures late starts and early finishes.
 * One departure is enough to measure coverage; no departure inside the window means no service.
 * A period is [start, end): a departure exactly at the end belongs to the next period. That
 * includes overnight, whose 30:00 end is the next morning's 06:00 AM-peak start, so a route's
 * 06:00 first trip no longer reads as overnight service with a 240-min wait (coast-rta TL-147).
 */
export function computePeriodCoverageHeadways(departureTimes: number[], windows: readonly ReadWindow[] = PERIOD_READ_WINDOWS): HeadwayByPeriod {
  const result: Record<string, number | null> = {};
  for (const { key, start, end } of windows) {
    const times = departuresInWindow(departureTimes, start, end, false);
    if (times.length === 0) {
      result[key] = null;
      continue;
    }
    let worstWait = Math.max(times[0] - start, end - times[times.length - 1]);
    for (let i = 1; i < times.length; i++) worstWait = Math.max(worstWait, times[i] - times[i - 1]);
    result[key] = Math.ceil(worstWait);
  }
  return result as HeadwayByPeriod;
}

/**
 * Return the longest wait represented inside each period.
 *
 * A gap crossing a period boundary is clipped to the period window. For example, a gap from
 * 8:00 to 10:00 contributes 60 minutes to the 9:00–15:00 period, because that is the portion of
 * the wait inside the period. This keeps the value useful to riders while ensuring the gap is not
 * silently dropped from both adjacent periods (#281).
 */
// BUNCHED_DEPARTURE_MINUTES lives in shared/combinedService.ts (CIV-1092), with every other combining rule.

export function computePeriodMaxGaps(departureTimes: number[]): HeadwayByPeriodMaxGap {
  const result: HeadwayByPeriodMaxGap = {};
  for (const [key, { start, end }] of Object.entries(PERIODS) as [PeriodKey, { start: number; end: number }][]) {
    // CIV-4876: the shared cleaning step (one departure per clock minute, as departuresInWindow). The Overnight
    // start-up rule stays out: a night gap ends when the first morning bus comes (accuracy first, 2026-12-09).
    const times = oncePerClockMinute([...new Set(forCrossMidnightWindow(departureTimes, end))].sort((a, b) => a - b));
    let maxGap: number | null = null;
    let gaps = 0;
    let onlyGapInside = false;
    let pairGap = 0;
    for (let i = 1; i < times.length; i++) {
      const overlapStart = Math.max(start, times[i - 1]);
      const overlapEnd = Math.min(end, times[i]);
      if (overlapEnd > overlapStart) {
        const gap = overlapEnd - overlapStart;
        maxGap = maxGap == null ? gap : Math.max(maxGap, gap);
        gaps++;
        onlyGapInside = times[i - 1] >= start && times[i] <= end;
        pairGap = times[i] - times[i - 1];
      }
    }
    // CIV-1721 (#1548): a period whose only gap lies between two departures both inside it, at most
    // BUNCHED_DEPARTURE_MINUTES apart, has one bus to a rider, so no gap: LA Metro 217's doubled school
    // trip to Washington Fairfax Hub (15:32 and 15:33) read a PM peak longest gap of 1. A pair further
    // apart keeps its gap, a real wait (St-Lévis 200 at 14:22 and 14:51 keeps 29). Coverage still shows
    // the wait across the period.
    result[key] = gaps === 1 && onlyGapInside && pairGap <= BUNCHED_DEPARTURE_MINUTES ? null : maxGap;
  }
  return result;
}

/**
 * The longest gap between two departures inside [start, end], without the clipped run from the window's start to its
 * first departure or from its last departure to the window's end (CIV-990). Null with under two departures. One
 * calculation for the published longest gap (CIV-995) and runsThroughPeriod's hole check.
 */
export function innerMaxGapInWindow(departureTimes: readonly number[], start: number, end: number): number | null {
  const t = departuresInWindow(departureTimes, start, end, true);
  let longest: number | null = null;
  for (let i = 1; i < t.length; i++) longest = Math.max(longest ?? 0, t[i] - t[i - 1]);
  return longest;
}

/**
 * CIV-4831 (Ryan, 2026-12-10, picked 1): a period's three longest gaps, longest first (0 where there are fewer), from the same
 * gaps its published longest gap reads: `clipped` as computePeriodMaxGaps has them (the runs to the window's edges count,
 * clipped to it), else as innerMaxGapInWindow (between two departures inside the window only). Null where the period has no
 * gap. The card names up to two long waits and none with three or more, so the third tells two from more.
 */
export function periodTopGaps(departureTimes: readonly number[], start: number, end: number, clipped: boolean): PeriodTopGaps | null {
  const gaps: number[] = [];
  if (clipped) {
    const times = oncePerClockMinute([...new Set(forCrossMidnightWindow([...departureTimes], end))].sort((a, b) => a - b));
    for (let i = 1; i < times.length; i++) {
      const overlap = Math.min(end, times[i]) - Math.max(start, times[i - 1]);
      if (overlap > 0) gaps.push(overlap);
    }
  } else {
    const t = departuresInWindow(departureTimes, start, end, true);
    for (let i = 1; i < t.length; i++) gaps.push(t[i] - t[i - 1]);
  }
  if (gaps.length === 0) return null;
  gaps.sort((a, b) => b - a);
  return [gaps[0], gaps[1] ?? 0, gaps[2] ?? 0];
}

/** CIV-4831: periodTopGaps for each period. */
export function computePeriodTopGaps(departureTimes: readonly number[], clipped: boolean): Partial<Record<PeriodKey, PeriodTopGaps>> {
  const result: Partial<Record<PeriodKey, PeriodTopGaps>> = {};
  for (const [key, { start, end }] of Object.entries(PERIODS) as [PeriodKey, { start: number; end: number }][]) {
    const top = periodTopGaps(departureTimes, start, end, clipped);
    if (top) result[key] = top;
  }
  return result;
}

/**
 * CIV-4731: each period's gap spread (shared PeriodGapSpread) on the same departures innerMaxGapInWindow reads: the shortest,
 * median (segmentStats' median) and longest gap between them, without the clipped edges, and how many there are. None under two.
 */
export function computePeriodGapSpread(departureTimes: readonly number[]): Partial<Record<PeriodKey, PeriodGapSpread>> {
  const result: Partial<Record<PeriodKey, PeriodGapSpread>> = {};
  for (const [key, { start, end }] of Object.entries(PERIODS) as [PeriodKey, { start: number; end: number }][]) {
    const t = departuresInWindow(departureTimes, start, end, true);
    const gaps = t.slice(1).map((x, i) => x - t[i]);
    const typical = median(gaps);
    if (typical != null) result[key] = { low: Math.min(...gaps), typical, high: Math.max(...gaps), buses: t.length };
  }
  return result;
}

/** CIV-995: innerMaxGapInWindow for each period. */
export function computePeriodInnerMaxGaps(departureTimes: readonly number[]): HeadwayByPeriodMaxGap {
  const result: HeadwayByPeriodMaxGap = {};
  for (const [key, { start, end }] of Object.entries(PERIODS) as [PeriodKey, { start: number; end: number }][]) {
    result[key] = innerMaxGapInWindow(departureTimes, start, end);
  }
  return result;
}

/**
 * The sparkline hour headways: per hour, the median over at least three departures, widening past the strict hour
 * only when it has fewer than three on its own (#282; two departures can be an accidental cluster, HRT 967). One
 * calculation for a feature's headwayByHour, the per-stop hours, the headsign terminal's hours and a stretch's rows.
 */
export function computeHourHeadways(departureTimes: number[], hours: readonly number[]): HeadwayByHour {
  const byHour: HeadwayByHour = {};
  for (const h of hours) byHour[h] = adaptiveMedianHeadwayInWindow(departureTimes, h * 60, MIN_SCHEDULE_DEPARTURES);
  return byHour;
}

/**
 * CIV-4252: the hour-by-hour figure (a stretch's rows.hourly: the card's hour chart and the MCP's hourly column). Ryan,
 * 2026-12-06: "An hour's figure is the middle gap between that hour's departures, or its average gap if that is longer.
 * Departures in the same minute count as one." Same windows as computeHourHeadways; the map's figures keep that reader.
 */
export function computeHourFigures(departureTimes: number[], hours: readonly number[]): HeadwayByHour {
  const byHour: HeadwayByHour = {};
  for (const h of hours) byHour[h] = adaptiveMedianHeadwayInWindow(departureTimes, h * 60, MIN_SCHEDULE_DEPARTURES, undefined, undefined, true);
  return byHour;
}

/** Return the largest gap that starts during each 60-minute sparkline hour. */
export function computeHourMaxGaps(departureTimes: number[], hours: readonly number[]): HeadwayByHourMaxGap {
  // CIV-4877: departures as the shared reader takes them (departuresInWindow): one per clock minute, the hour by clock minute.
  const times = oncePerClockMinute([...new Set(departureTimes)].sort((a, b) => a - b));
  const result: HeadwayByHourMaxGap = {};
  for (const hour of hours) {
    const start = hour * 60;
    const end = start + 60;
    let maxGap: number | null = null;
    for (let i = 0; i < times.length - 1; i++) {
      if (clockMinute(times[i]) < start || clockMinute(times[i]) >= end) continue;
      const gap = times[i + 1] - times[i];
      maxGap = maxGap == null ? gap : Math.max(maxGap, gap);
    }
    result[hour] = maxGap;
  }
  return result;
}

/**
 * CIV-1010: how many departures leave in each clock hour (distinct minutes), only hours with one or more. A
 * direction's last hour of the day counts too, which maxGapByHour cannot say (it needs a next departure), and an
 * hourly route counts every hour, which headwayByHour cannot (it needs three departures in a 60-90 minute window).
 */
export function computeHourDepartureCounts(departureTimes: number[], hours: readonly number[]): Record<number, number> {
  const times = [...new Set(departureTimes)];
  const result: Record<number, number> = {};
  for (const hour of hours) {
    const n = times.filter(t => t >= hour * 60 && t < hour * 60 + 60).length;
    if (n > 0) result[hour] = n;
  }
  return result;
}

/**
 * CIV-4514 (#2316): a day's departures at one stop read the way the hour bars and the last trip read them, run on into the
 * next morning's night trips (withNextMorning, CIV-3934): the hour counts and the span, from the one list. A row's own list
 * (rowHeadline, rowPeriodValues) and a stretch's reference-stop list (stretchMetaPeriods) both read through this, so a row and
 * its stretch never disagree on the after-midnight hours (CTA Brown's 4 AM trips were counted on its rows, not its stretch,
 * so the card read "runs only from 5-6 AM"). `times` is the list the counts were taken from.
 */
export function hourReadingWithNextMorning(own: readonly number[], nextMorning: readonly number[] = []): { times: number[]; byHour: Record<number, number>; span: DepartureSpan | undefined } {
  const times = withNextMorning(own, nextMorning);
  return { times, byHour: computeHourDepartureCounts(times, SPARKLINE_HOURS), span: computeDepartureSpan(times, SPARKLINE_HOURS) };
}

/**
 * #1873: how many departures a list holds over the whole service day (distinct times, as computeHourDepartureCounts
 * counts them), including those its hours leave out: AC Transit writes its All Nighters' trips 00:20-05:30 on the
 * service day, so the 800 counted 4 a direction from 5 AM on and runs 12-14.
 */
export function countDayDepartures(departureTimes: readonly number[]): number {
  return new Set(departureTimes).size;
}

/**
 * CIV-1611: the earliest and latest departure in one clock hour, from the same membership rule as
 * computeHourDepartureCounts (a time counts in [hour*60, hour*60+60)), in whole minutes. Null when the hour has none.
 */
export function departureBoundsInHour(departureTimes: readonly number[], hour: number): { first: number; last: number } | null {
  let first = Infinity;
  let last = -Infinity;
  for (const t of departureTimes) {
    if (t < hour * 60 || t >= hour * 60 + 60) continue;
    if (t < first) first = t;
    if (t > last) last = t;
  }
  return Number.isFinite(first) ? { first: Math.round(first), last: Math.round(last) } : null;
}

/** CIV-1611, CIV-1605: the published shape (shared/routeProperties.ts). */
export type DepartureSpan = RouteDepartureSpan;

/**
 * CIV-1611: the first and last departure among the hours computeHourDepartureCounts counts (its first hour's earliest
 * time, its last hour's latest), so the span and the hour counts always come from one list. CIV-1605: an end is left
 * out when the list departs earlier or later than the counted hours, and each empty hour inside the day is a gap
 * between exact times, so a bar drawn from it never shows service that isn't there. Undefined with none.
 */
export function computeDepartureSpan(departureTimes: readonly number[], hours: readonly number[]): DepartureSpan | undefined {
  // In clock order (SPARKLINE_HOURS lists 5 AM last, as the sparkline's overnight tail).
  const counted = [...hours].sort((a, b) => a - b)
    .map(h => ({ h, b: departureBoundsInHour(departureTimes, h) }))
    .filter((x): x is { h: number; b: { first: number; last: number } } => x.b != null);
  if (counted.length === 0) return undefined;
  const firstHour = counted[0].h;
  const lastHour = counted[counted.length - 1].h;
  const gaps: Array<[number, number]> = [];
  for (let i = 1; i < counted.length; i++) {
    if (counted[i].h > counted[i - 1].h + 1) gaps.push([counted[i - 1].b.last, counted[i].b.first]);
  }
  return {
    ...(departureTimes.every(t => t >= firstHour * 60) ? { first: counted[0].b.first } : {}),
    ...(departureTimes.every(t => t < lastHour * 60 + 60) ? { last: counted[counted.length - 1].b.last } : {}),
    ...(gaps.length ? { gaps } : {}),
  };
}

/**
 * CIV-2229 (#1772): the first of a route direction's trip-start departures (each trip's first stop), read with the same day
 * window and the same rule for an early end as computeDepartureSpan: undefined when a trip leaves before the window.
 */
export function computeTripStartFirst(tripStartTimes: readonly number[]): number | undefined {
  return computeDepartureSpan(tripStartTimes, SPARKLINE_HOURS)?.first;
}

/**
 * #1791: the last of them (a night service's trips read after midnight, 24:00 on), by the same window and rule for a late
 * end: undefined when a trip leaves after the window. A route that runs through the night has no last boarding; the
 * readers leave it out by the Night Service verdict (routeRunsByPeriod's Overnight, shared/routeRuns.ts).
 */
export function computeTripStartLast(tripStartTimes: readonly number[]): number | undefined {
  return computeDepartureSpan(tripStartTimes, SPARKLINE_HOURS)?.last;
}

/** Return the typical scheduled gap range for each period, excluding one exceptional hole. */
export function computePeriodHeadwayRanges(departureTimes: number[]): HeadwayByPeriodRange {
  const result: HeadwayByPeriodRange = {};
  for (const [key, { start, end }] of Object.entries(PERIODS) as [PeriodKey, { start: number; end: number }][]) {
    const times = departuresInWindow(departureTimes, start, end, true);
    if (times.length < MIN_SCHEDULE_DEPARTURES) {
      result[key] = null;
      continue;
    }
    const gaps = times.slice(1).map((time, i) => time - times[i]).sort((a, b) => a - b);
    const last = gaps[gaps.length - 1];
    const next = gaps[gaps.length - 2];
    if (gaps.length >= RANGE_HOLE_MIN_GAPS && last - next >= RANGE_HOLE_MIN_EXTRA_MINUTES && last / next >= RANGE_HOLE_MIN_RATIO) gaps.pop();
    result[key] = { min: Math.round(gaps[0]), max: Math.round(gaps[gaps.length - 1]) };
  }
  return result;
}

// A window-edge gap (period start to the first departure, or the last departure to period end)
// many times larger than the period's own internal median signals a cluster-at-one-edge pattern
// (issue #299 -- confirmed case: TTC Line 1 overnight, 3 departures tightly clustered near the
// tail of the window with nothing else in it; internal gaps alone give a clean median of 5 and
// isSustainedHeadway has nothing to object to, since it never sees the 210-minute void between
// the window's own start and that first departure). This is deliberately compared against the
// period's own median, not run through isSustainedHeadway's grace tolerance -- that tolerance is
// calibrated for gap-to-gap consistency, not for a single edge void.
//
// The ratio was tuned against real TTC data, not picked in the abstract. 4x (matching
// DOMINANT_GAP_RATIO) looked reasonable in isolation but real-feed validation against TTC+MiWay
// flagged 24 amPeak and 18 pmPeak features, including TTC route 131 direction 1 (Old
// Finch/Morningview): 9 evenly-spaced departures at a consistent 13-min headway starting 70
// minutes into the 3-hour AM Peak window -- ratio 70/13 = 5.38, a legitimately-sustained route
// that simply starts later than the window's nominal boundary, not a data problem. Raising the
// ratio to 8 let that case pass while real gaps stayed caught: TTC route 32 direction 0
// (Renforth) at ratio 72/7 = 10.3 (a genuine 40%-of-window void before frequent service starts)
// and TTC route 952 direction 1 (Lawrence) midday at ratio ~23 (an AM/PM-peak-only commuter
// branch with no midday service at all) both still fail at 8. Every real-feed flip sampled by
// hand across both directions of the check (leading-edge and trailing-edge, TTC + MiWay) matched
// a genuine service gap, not an artifact of the ratio -- see #299's closing comment for the full
// validation trail before retuning this further.
export const BOUNDARY_DOMINANT_RATIO = 8;

/**
 * Parallel to computePeriodHeadways -- flags whether each period's own reported median actually
 * describes its gaps fairly (see isSustainedHeadway above and BOUNDARY_DOMINANT_RATIO below).
 * Kept as a separate field/function rather than changing headwayByPeriod's value shape: several
 * consumers of the published headwayByPeriod field (e.g. pipeline/refresh.ts, which writes it
 * into R2 history snapshots that already exist as bare numbers; pipeline/route-report.ts;
 * Corridors) declare their own independent number-shaped type for this field rather than
 * importing HeadwayByPeriod, so an object-shaped value would silently misread with no compiler
 * error and would disagree with already-persisted history data. A purely additive parallel field
 * avoids all of that -- every existing reader of headwayByPeriod is untouched, and
 * headwayByPeriod's own numbers (including TTC Line 1's overnight "5") are unchanged; only this
 * flag now correctly says that "5" doesn't describe real sustained coverage.
 */
/**
 * #1142 (Ryan, 2026-10-27, CIV-1018): a period the settled check calls steady can still be uneven: a
 * slower stretch made of several medium gaps rather than one long hole (TTC 320 weekday overnight:
 * every 5 from 2:00 to 3:20, every 15 from 3:20 to 4:50, read "every 5"). Uneven: the gaps of at
 * least UNEVEN_GAP_RATIO times the typical gap number UNEVEN_MIN_GAPS or more and add up to
 * UNEVEN_MIN_SHARE of the period or more. A slow first hour before the peak builds up is not (MBTA 7
 * AM: every 13-15 from 6:00 to 7:00, then every 3-6): slow gaps that are all the period's first gaps
 * and total UNEVEN_FIRST_HOUR_MINUTES or less. An uneven period reads its longest wait, as an
 * unsteady one does, and publishes the typical gap for the card's range.
 */
export const UNEVEN_GAP_RATIO = 2;
export const UNEVEN_MIN_SHARE = 0.25;
export const UNEVEN_MIN_GAPS = 2;
export const UNEVEN_FIRST_HOUR_MINUTES = 60;

/** Whether a period's departures are uneven around its typical gap (see UNEVEN_GAP_RATIO). */
export function isUnevenPeriod(departureTimes: readonly number[], start: number, end: number, typical: number | null | undefined): boolean {
  if (typical == null || typical <= 0) return false;
  const t = departuresInWindow(departureTimes, start, end, false);
  const gaps = t.slice(1).map((x, i) => x - t[i]);
  // #1432: three departures read their longest wait when the two gaps are not even (isSteadyPeriodGaps).
  if (gaps.length === 2) return !isSteadyPeriodGaps(gaps, typical);
  const slow = gaps.map((g, i) => ({ g, i })).filter(({ g }) => g >= UNEVEN_GAP_RATIO * typical);
  if (slow.length < UNEVEN_MIN_GAPS) return false;
  const total = slow.reduce((n, { g }) => n + g, 0);
  if (total < UNEVEN_MIN_SHARE * (end - start)) return false;
  const firstHour = slow.every(({ i }, k) => i === k) && total <= UNEVEN_FIRST_HOUR_MINUTES;
  return !firstHour;
}

export function computePeriodSustained(departureTimes: number[], windows: readonly ReadWindow[] = PERIOD_READ_WINDOWS): Partial<Record<PeriodKey, boolean>> {
  const result: Record<string, boolean> = {};
  for (const { key, start, end } of windows) {
    const dt = forCrossMidnightWindow(departureTimes, end);
    const times = departuresInWindow(departureTimes, start, end, true);
    const value = medianHeadwayInWindow(dt, start, end, MIN_SCHEDULE_DEPARTURES);
    if (value == null) continue;
    const gaps: number[] = [];
    for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
    // CIV-1958: the boundary waits in clock minutes (TTC 939 AM's 6:40:59 start is the timetable's 40 minutes).
    const leadingGap = clockMinute(times[0]) - start;
    const trailingGap = end - clockMinute(times[times.length - 1]);
    const boundarySustained = value > 0
      && leadingGap / value <= BOUNDARY_DOMINANT_RATIO
      && trailingGap / value <= BOUNDARY_DOMINANT_RATIO;
    result[key] = isSustainedHeadway(gaps, value) && boundarySustained;
  }
  return result as Partial<Record<PeriodKey, boolean>>;
}
