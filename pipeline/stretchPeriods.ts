/**
 * Stretch periods: what a stretch reads in each period (stretchPeriods) and the readers built on it (the section
 * values, row values and card metadata). Split out of tripSets.ts (CIV-4107); the code is unchanged.
 */
import { PERIOD_KEYS, PERIOD_MINUTES, SPARKLINE_HOURS, MINUTES_PER_DAY, type PeriodKey } from '../shared/config.js';
import { PERIOD_COVERAGE_MAX_HEADWAY, periodFilterValue } from '../shared/periodEligibility.js';
import { edgeWaitFailMask } from '../shared/edgeWaits.js';
import type { StretchRowValues } from '../shared/routeProperties.js';
import { DEFAULT_CRITERIA } from './defaults.js';
import { ALL_DAY_MIN_COVERAGE, BURST_MAX_SPAN_MINUTES, MIN_PEAK_BLOCK_DEPARTURES, MIN_SCHEDULE_DEPARTURES } from './scheduleShapeRules.js';
import { departuresInWindow, hourReadingWithNextMorning, type DepartureSpan, computeHourFigures, computePeriodInnerMaxGaps, innerMaxGapInWindow, computePeriodCoverageHeadways, computePeriodMaxGaps, computePeriodHeadways, isSteadyPeriodGaps, BOUNDARY_DOMINANT_RATIO, computePeriodSustained, forCrossMidnightWindow, isSustainedHeadway, isUnevenPeriod, medianHeadwayInWindow, headlineDeparturesInWindow, HEADLINE_MIN_DEPARTURES, clockTimes, keepingStartUpTrips } from './headway-utils.js';
import { boardingMainStretchWait, riderWait } from './routeGrading.js';
import { PUBLIC_TIER_MAXES, publicTierOf } from '../shared/rules/frequency.js';
import { computePeriodGapSpread, computePeriodTopGaps } from './headway/periods.js';
import { FREQUENT_SERVICE_WINDOW_END_MIN, FREQUENT_SERVICE_WINDOW_START_MIN } from '../shared/rules/periods.js';
import { type StretchPeriodEdge, periodEdge, slowEndUntilEnabled, slowEndEdge, periodPartialEdge } from './periodEdges.js';
import type { Stretch, DirectionStretches } from './tripSets.js';
import { pooledReadingInWindow } from './stopPools.js';

/**
 * The stretch selector's pattern rule on trips' first departures: at least MIN_SCHEDULE_DEPARTURES, not all within
 * BURST_MAX_SPAN_MINUTES, and a block inside one peak needs MIN_PEAK_BLOCK_DEPARTURES (CIV-3748: shared with rowSteadyByPeriod).
 */
export function tripsFormSchedule(starts: readonly number[]): boolean {
  if (starts.length < MIN_SCHEDULE_DEPARTURES) return false;
  if (Math.max(...starts) - Math.min(...starts) <= BURST_MAX_SPAN_MINUTES) return false;
  const onePeak = PERIOD_WINDOWS.some(w => (w.key === 'amPeak' || w.key === 'pmPeak') && starts.every(t => t >= w.start && t < w.end));
  return !onePeak || starts.length >= MIN_PEAK_BLOCK_DEPARTURES;
}

export interface StretchPeriod {
  /** Whether the stretch speaks for its direction in the period. */
  counts: boolean;
  /**
   * Whether it would count by the settled steadiness test alone, without CIV-1156's two-gap check on
   * tails. The all-day branch test reads this, so a branch that runs all day keeps deciding the
   * all-day value and Frequent Service (SEPTA T3 Saturday's 12-trip Darby branch: 91).
   */
  countsSettled: boolean;
  /** Steady: the period headway; not steady: the full-window wait (as tileEffectiveHeadwayExpr reads it). */
  value: number | null;
  headway: number | null;
  coverage: number | null;
  /** CIV-1958: the same full-window wait in clock minutes (clockTimes), for the coverage cap's yes/no only; absent: `coverage`. */
  coverageClock?: number | null;
  sustained: boolean | null;
  /** D8 shadow: sustained, and service runs on both sides of the period's midpoint. */
  sustainedMid: boolean | null;
  /** The value is one gap between departures, not a repeated cadence (see isOneGapPeriod). */
  oneGap: boolean;
  /** Steady by the settled check but uneven (#1142, isUnevenPeriod): the value is the longest wait. */
  uneven: boolean;
}

export const PERIOD_WINDOWS = PERIOD_KEYS.map(key => ({ key, ...PERIOD_MINUTES[key] }));

/**
 * CIV-2013: the weekday windows the frequent-service chart may judge on, read exactly as a period is (the same value,
 * D1, CIV-238 edges): rule 9's Frequent Service window (07:00-19:00) and the weekday grading window (07:00-22:00).
 * Additive: nothing on screen reads them; the coverage study's window rules do (Transit-Atlas/Atlas-Population).
 */
export const CHART_WINDOWS = [
  { key: 'frequentServiceWindow', start: FREQUENT_SERVICE_WINDOW_START_MIN, end: FREQUENT_SERVICE_WINDOW_END_MIN },
  { key: 'gradingWindow', start: DEFAULT_CRITERIA.dayTypes.Weekday!.timeWindow.start, end: DEFAULT_CRITERIA.dayTypes.Weekday!.timeWindow.end },
] as const;
export type ChartWindowKey = typeof CHART_WINDOWS[number]['key'];
/** A key the stretch readers read: every period, then the chart windows. Published period fields still read PERIOD_WINDOWS. */
export type ReadKey = PeriodKey | ChartWindowKey;
export const READ_WINDOWS: readonly { key: ReadKey; start: number; end: number }[] = [...PERIOD_WINDOWS, ...CHART_WINDOWS];

/** D8: sustained AND the first departure in [start, end] is before the midpoint AND the last after it. */
export function sustainedWithMidpoint(times: readonly number[], sustained: boolean | undefined, start: number, end: number): boolean | null {
  if (sustained == null) return null;
  const inWindow = times.filter(t => t >= start && t <= end);
  const midpoint = (start + end) / 2;
  return sustained && inWindow.length > 0 && inWindow[0] < midpoint && inWindow[inWindow.length - 1] > midpoint;
}

/**
 * CIV-3745 (#2078): a row's own late start or early end per daytime period, from its own departures at one stop (its measuring
 * stop), by rowPeriodEdge's rule: the period's filter value, steady only where D8's midpoint test agrees (#1715), and an edge
 * only where that value is the edge wait (periodEdge). Empty where no period has one.
 */
export function ownEdgesAtStop(departures: readonly number[]): Partial<Record<PeriodKey, StretchPeriodEdge>> {
  const times = [...new Set(departures)].sort((a, b) => a - b);
  const out: Partial<Record<PeriodKey, StretchPeriodEdge>> = {};
  if (times.length === 0) return out;
  const hw = computePeriodHeadways(times);
  const coverage = computePeriodCoverageHeadways(times);
  const sustained = computePeriodSustained(times);
  const sustainedMid = periodSustainedMid(times);
  for (const { key, start, end } of PERIOD_WINDOWS) {
    if (key === 'overnight' || hw[key] == null || coverage[key] == null) continue;
    const value = periodFilterValue({ headway: hw[key]!, coverage: coverage[key]!, sustained: sustained[key] === true && sustainedMid[key] !== false }) as number;
    const edge = periodEdge(times, start, end, value);
    if (edge) out[key] = edge;
  }
  return out;
}

/** Feature-level D8 shadow on a feature's own period times (`headwayByPeriodSustainedMid`). */
export function periodSustainedMid(times: readonly number[]): Partial<Record<PeriodKey, boolean>> {
  const sustained = computePeriodSustained([...times]);
  const out: Partial<Record<PeriodKey, boolean>> = {};
  for (const { key, start, end } of PERIOD_WINDOWS) {
    const mid = sustainedWithMidpoint([...new Set(forCrossMidnightWindow([...times], end))].sort((a, b) => a - b), sustained[key], start, end);
    if (mid != null) out[key] = mid;
  }
  return out;
}

/**
 * An unsteady period's value (its longest wait) is one gap between departures when no other gap
 * around it repeats it (TTC 10 weekday midday to Victoria Park: 09:07, 14:22, 14:52 shows 315; TTC
 * 166 to Milvan 302). The gaps are those between the period's departures and the departure on each
 * side of it; a gap repeats the value when the settled steadiness test calls neither one a real gap
 * over the other. A slow cadence repeats (MBTA 18 AM to Ashmont: 07:04, 08:28, then 09:52, every
 * 84; Halifax 401 PM every 99) and keeps its number, and so does regular service with one gap
 * inside it. A value that is only a late start or early end, matching no gap, is not one gap.
 */
export function isOneGapPeriod(times: readonly number[], start: number, end: number, value: number | null, sustained: boolean | undefined): boolean {
  // Steady periods show their cadence; unsteady ones, and those too thin to judge (two departures), show the wait.
  if (value == null || sustained === true) return false;
  const all = [...new Set(forCrossMidnightWindow([...times], end))].sort((a, b) => a - b);
  const inWindow = all.filter(t => t >= start && t <= end);
  if (inWindow.length === 0) return false;
  const before = all.filter(t => t < start);
  const after = all.filter(t => t > end);
  const seq = [...before.slice(-1), ...inWindow, ...after.slice(0, 1)];
  const gaps = seq.slice(1).map((t, i) => t - seq[i]);
  const near = (g: number) => isSustainedHeadway([value], g) && isSustainedHeadway([g], value);
  if (gaps.filter(near).length !== 1) return false;
  // Regular service around the gap keeps its cadence (TransLink 147 Saturday AM: 06:26, then every
  // 30 from 07:26): the gap stands alone only when the rest of the period has fewer than the three
  // departures a period value needs.
  const otherInWindow = inWindow.slice(1).map((t, i) => t - inWindow[i]).filter(g => !near(g));
  return otherInWindow.length < 2;
}

/** A stretch period's filter value: the headway when steady with every gap within the coverage cap, else the full-window wait. */
/**
 * CIV-1064, CIV-1414: an uneven stretch's longest wait, main stretch or tail alike. It counts every gap between its departures in
 * [start, end). It also counts the wait from the window's start to its first departure, or from its
 * last departure to the window's end, but only where the stretch has a departure on the other side
 * of that boundary. Then the wait is a real gap that the window cuts. Where it has none, the edge is
 * the start or end of its service, which is not a gap between buses. Like the settled edge rules
 * (#568), a window boundary is never an edge, and the first and last gaps between buses always count.
 * TTC 320 weekday overnight is the case: night service only, its last northbound bus at Eglinton is
 * 5:32, and its gaps are 5-15, but it read 28, the run from 5:32 to 6:00. A true start or end longer
 * than PERIOD_COVERAGE_MAX_HEADWAY keeps the full-window wait, as a steady period's does
 * (stretchFilterValue). A tail reads the same way (Ryan, 2026-11-12, CIV-1414): Sherbrooke 1's tail at
 * 268 left 7:07, 7:24 and 8:01, then nothing until 10:23, and read 37 between its own departures; the
 * 59 minutes from 8:01 to 9:00 are a wait the window cuts, so it reads 59. A tail whose service starts
 * inside the window still leaves out that start (the 6's Pelham Bay tail from 19:41 reads 18).
 */
function unevenWait(times: readonly number[], start: number, end: number, coverage: number | null, coverageClock: number | null = coverage): number | null {
  if (coverage == null || (coverageClock ?? coverage) > PERIOD_COVERAGE_MAX_HEADWAY) return coverage;
  const all = [...new Set(forCrossMidnightWindow([...times], end))].sort((a, b) => a - b);
  const t = all.filter(x => x >= start && x < end);
  if (t.length === 0) return coverage;
  let worst = 0;
  for (let i = 1; i < t.length; i++) worst = Math.max(worst, t[i] - t[i - 1]);
  // The other side of a boundary is the neighbouring period: a stretch that does not run in it starts
  // or ends its service at this edge, after a break, and that is not a gap between buses either. The
  // 6's Pelham Bay tail runs no local in the PM peak and starts its evening at 19:41, when the <6>
  // express serves it (CIV-1018): 18, not 41. Sherbrooke 1's tail runs on into midday (10:23 after
  // 8:01), so its AM keeps its full-window wait (CIV-1414).
  const i = PERIOD_WINDOWS.findIndex(w => w.start === start && w.end === end);
  const span = (k: number) => PERIOD_WINDOWS[(k + PERIOD_WINDOWS.length) % PERIOD_WINDOWS.length];
  const before = i < 0 ? Infinity : span(i - 1).end - span(i - 1).start;
  const after = i < 0 ? Infinity : span(i + 1).end - span(i + 1).start;
  if (all.some(x => x < start && x >= start - before)) worst = Math.max(worst, t[0] - start);
  if (all.some(x => x >= end && x < end + after)) worst = Math.max(worst, end - t[t.length - 1]);
  return Math.ceil(worst);
}

/**
 * The filter's value for a period, with capWait the wait the coverage cap reads. A card row's edge passes its own exact
 * coverage (rowPeriodValues, CIV-4862); a stretch reads its clock-minute wait (stretchFilterValue). They differ on purpose.
 */
export function filterValueWithCap(
  p: Pick<StretchPeriod, 'headway' | 'coverage' | 'sustained'> & Partial<Pick<StretchPeriod, 'uneven' | 'value'>>,
  capWait: number | null | undefined,
): number | null {
  // An uneven period reads its value: its longest wait, leaving out a true start or end of service
  // (unevenWait).
  if (p.uneven) return p.value ?? null;
  return periodFilterValue({ headway: p.headway, coverage: p.coverage, sustained: p.sustained === true, capWait: capWait ?? null }) ?? null;
}

/** One argument only: callers pass it to .map(), whose index must never reach capWait (CIV-4862). */
export function stretchFilterValue(p: StretchPeriod): number | null {
  // CIV-1958: the cap's yes/no reads the wait in clock minutes (coverageClock); the published wait stays exact, rounded up.
  return filterValueWithCap(p, p.coverageClock !== undefined ? p.coverageClock : p.coverage);
}

/**
 * CIV-321 S3: run-length encoding of one period's stop values, to keep agency JSON small: runs of
 * equal values as "v*n" (a single stop is just "v"), comma-separated; an empty v is no value.
 * "30*4,,60*2" is 30, 30, 30, 30, none, 60, 60. Decoded by shared/stopRuns decodeStopRuns.
 */
export function encodeStopRuns(values: ReadonlyArray<number | null>): string {
  const runs: string[] = [];
  for (let i = 0; i < values.length;) {
    let j = i;
    while (j + 1 < values.length && values[j + 1] === values[i]) j++;
    const v = values[i] == null ? '' : String(values[i]);
    runs.push(j > i ? `${v}*${j - i + 1}` : v);
    i = j + 1;
  }
  return runs.join(',');
}

/**
 * CIV-321 S2: a stretch's own value per period for its card row once one drawn feature covers several
 * stretches (S4), read at its reference stop by the same rules as a whole route: a section needs 3
 * departures for a frequency, and with 1 or 2 takes its longest wait there (CIV-7389); then the same
 * filter and limited-service handling, with no thresholds of its own.
 */
/**
 * CIV-995 step (a): a stretch's own per-period values for its card row, read over every trip at its reference
 * stop under the settled rules, so a row stops reading one headsign's trips. Published on the route file; no card
 * reads them yet (step b). Empty periods are left out to keep the file small.
 * - cadence: the map's value for the stretch (stretchFilterValue), only where the period is steady, runs through
 *   (runsThroughPeriod) and reads PERIOD_COVERAGE_MAX_HEADWAY or less.
 * - longestGap: the longest gap between two departures inside the period, no clipped window edges (CIV-990).
 * - consistent: the periods the settled steadiness test calls steady (consistent).
 * - hourly: the sparkline hour headways, as a feature's headwayByHour reads them.
 */
export function stretchRowValues(s: Stretch): StretchRowValues {
  const own = stretchPeriods(s);
  const inner = computePeriodInnerMaxGaps(s.times);
  const cadence: StretchRowValues['cadence'] = {};
  const longestGap: StretchRowValues['longestGap'] = {};
  const consistent: PeriodKey[] = [];
  for (const { key, start, end } of PERIOD_WINDOWS) {
    const p = own[key];
    // The map's own value for the stretch (stretchFilterValue, the settled reader: its median where steady and even, its
    // longest wait where uneven with unevenWait's neighbouring-period rule for window edges), only where the period is steady,
    // runs through and reads PERIOD_COVERAGE_MAX_HEADWAY or less. A period that is not steady, or whose value is a full-period
    // wait over that limit, publishes none: the row keeps its own reading (#962 untouched), never an unchecked edge.
    const value = stretchFilterValue(p);
    if (p.sustained === true && value != null && value <= PERIOD_COVERAGE_MAX_HEADWAY && runsThroughPeriod(s.times, start, end, p.sustained)) cadence[key] = value;
    if (inner[key] != null) longestGap[key] = inner[key]!;
    if (p.sustained === true) consistent.push(key);
  }
  const hourly = Object.fromEntries(Object.entries(computeHourFigures([...s.times], SPARKLINE_HOURS)).filter(([, v]) => v != null)) as StretchRowValues['hourly'];
  // CIV-4731: the stretch's gap spread, read at the map stop like longestGap, for the card's range in place of Irregular.
  const gapSpread = computePeriodGapSpread(s.times);
  // CIV-4831: the three longest inner gaps per period (the same gaps as longestGap), for the card's gap words.
  const topGaps = computePeriodTopGaps(s.times, false);
  return { cadence, longestGap, consistent, hourly, ...(Object.keys(gapSpread).length > 0 ? { gapSpread } : {}), ...(Object.keys(topGaps).length > 0 ? { topGaps } : {}) };
}

/**
 * CIV-3694 (Strategy, 2026-12-01): the card says when service starts or stops whenever the wait before a period's first
 * departure or after its last one fails the public grade the row's value reads at (or a slower one), as the filter's CIV-238 edge-wait mask
 * reads it (shared/edgeWaits.ts), not only when that wait is the row's value: the stretch reader leaves a true start or end of
 * service out of the value. Existing words only, so the filter value and the map are unchanged:
 * - a period that slows and then ends the day (no departure after it): slowEndEdge's "every N min until <T>, then every M
 *   min", M being the longest gap after T (OC Transpo 1 to Blair, weekday late: every 8 to 12:11 AM, every 15 to 1:11 AM);
 * - otherwise the edge reading with the edge wait as the value (periodEdge): "every N min until/from <T>", or the
 *   slow-start and slow-end words where they hold.
 */
export function periodEdgeWithEdgeWaits(times: readonly number[], start: number, end: number, value: number | null): StretchPeriodEdge | null {
  const edge = periodEdge(times, start, end, value);
  if (edge || value == null) return edge;
  const bit = PUBLIC_TIER_MAXES.indexOf(publicTierOf(value) ?? -1);
  const sorted = [...new Set(forCrossMidnightWindow([...times], end))].sort((a, b) => a - b);
  // The mask flags only grades whose gaps between buses pass on their own, so a row whose value's grade already fails on
  // those gaps (OC Transpo 1: every 8, slowing to 15) counts the first grade the edge wait fails at or above it.
  if (bit < 0 || (edgeWaitFailMask(sorted, start, end) >> bit) === 0) return null;
  const t = departuresInWindow(times, start, end, false);
  if (t.length < HEADLINE_MIN_DEPARTURES) return null;
  const open = t[0] - start, close = end - t[t.length - 1];
  // A period that slows and then ends the day names both paces first, so a bare "until" never reads the faster one alone.
  const endsDay = close > open && !times.some(x => x >= end) && slowEndUntilEnabled();
  const slowEnd = endsDay ? slowEndEdge(t, start, end, Math.ceil(Math.max(...t.slice(1).map((x, i) => x - t[i]))), false) : null;
  return slowEnd ?? periodEdge(times, start, end, Math.ceil(Math.max(open, close)));
}

function pooledOf(times: readonly number[]): { pooled?: Partial<Record<PeriodKey, number>> } {
  const pooled: Partial<Record<PeriodKey, number>> = {};
  for (const { key, start, end } of PERIOD_WINDOWS) {
    if (key === 'overnight') continue;
    const v = pooledReadingInWindow(times, start, end).value;
    if (v != null) pooled[key] = Math.round(v);
  }
  return Object.keys(pooled).length ? { pooled } : {};
}

export function stretchMetaPeriods(s: Stretch, nextMorning: readonly number[] = [], /** CIV-5368: departures at the stretch's first stop. */ firstStopTimes?: readonly number[]): { period: Record<PeriodKey, number | null>; noRegular: PeriodKey[]; maxGap: Record<PeriodKey, number | null>; edge?: Partial<Record<PeriodKey, StretchPeriodEdge>>; departuresByHour: Record<number, number>; span?: DepartureSpan; pooled?: Partial<Record<PeriodKey, number>> } {
  const own = stretchPeriods(s);
  const night = hourReadingWithNextMorning(s.times, nextMorning);
  // CIV-1069: the longest gap between the same departures the value reads, so a card row never pairs
  // the stretch's value with a gap measured over one headsign's trips.
  const gaps = computePeriodMaxGaps([...s.times]);
  // The card's guard (#955): a period whose value is one gap, or that has under three departures (no
  // cadence to read, only the full-window wait), reads "Irregular" on a row; the map keeps
  // the filter value.
  const departures = (start: number, end: number) => departuresInWindow(s.times, start, end, true).length;
  // CIV-1251 (Ryan): the stretch's own late start or early end, read as the direction's edge is
  // (#934, CIV-1248), so a branch row can say when its own service starts or stops (TTC 110 Sunday
  // AM: the shared stretch every 15 from 8:07, each branch every 30 from its own first trip).
  // Overnight reads the night verdict (#1267) and has none; an uneven period reads its range.
  const edges: Partial<Record<PeriodKey, StretchPeriodEdge>> = {};
  for (const { key, start, end } of PERIOD_WINDOWS) {
    if (key === 'overnight' || own[key].uneven) continue;
    const edge = runsThroughPeriod(s.times, start, end, own[key].sustained)
      ? periodEdgeWithEdgeWaits(s.times, start, end, stretchFilterValue(own[key]))
      : periodPartialEdge(s.times, start, end);
    if (edge) edges[key] = edge;
  }
  return {
    period: Object.fromEntries(PERIOD_WINDOWS.map(({ key }) => [key, stretchFilterValue(own[key])])) as Record<PeriodKey, number | null>,
    noRegular: PERIOD_WINDOWS.filter(({ key, start, end }) => own[key].coverage != null && (own[key].oneGap || departures(start, end) < MIN_SCHEDULE_DEPARTURES)).map(w => w.key),
    maxGap: Object.fromEntries(PERIOD_WINDOWS.map(({ key }) => [key, own[key].value == null ? null : gaps[key] ?? null])) as Record<PeriodKey, number | null>,
    ...(Object.keys(edges).length > 0 ? { edge: edges } : {}),
    // CIV-5368 (Ryan, 2026-12-13, picked 1): combined_frequency's reading of the stretch (pooledReadingInWindow, the one it
    // calls) over the departures at its first stop, as combined_frequency reads a stretch from its first stop to its last, so a
    // card Shared stretch line reads "about 3–5 min" exactly where that is below its figure (TTC 504 King, Midday: Spadina's
    // gaps of 2.5, 2.5 then 5 read 3 beside the card's 5). Parts of the day with no reading are left out.
    ...pooledOf(firstStopTimes ?? s.times),
    // #1343: the departures per clock hour at the reference stop, the stop whose times decide whether the direction runs
    // through a period (runsThroughPeriod). The card names a part-period's hours from these, not from the row's
    // end-of-line counts (Bustang South's last evening bus passes mid-route about 8:45 PM but reaches Colorado Springs
    // at 10:20, so the card said "runs only from 7–11 PM").
    // CIV-4514 (#2316): the counts and span run on into the next morning's night trips as a row's do (hourReadingWithNextMorning), so
    // a row and its stretch agree on the after-midnight hours (CTA Brown's 4 AM trips); the periods above keep the stretch's own times.
    departuresByHour: night.byHour,
    // CIV-1611: the first and last departure at the same reference stop, from the same times as the edges and the hour
    // counts above (one calculation per fact), so the agency page's hours bar ends on exact times.
    ...(night.span ? { span: night.span } : {}),
  };
}

/**
 * CIV-995 (b): the periods in which a row's own trips all run its stretch: each of the row's trips with a time in the period
 * is one the stretch's reading counts at its reference stop and that leaves it there (departingTrips: not its last stop),
 * and the period has at least one. A row with a frequencies trip, or no trips, gets none. Trip ids, not counts: a row whose trips also run another
 * branch (TTC 73 to Royal York) or only arrive at the stop (#1425) never reads the stretch.
 */
export function stretchRowPeriods(
  s: Stretch,
  row: { ids: readonly string[]; span: (id: string) => [number, number] | undefined; frequencyTrip: (id: string) => boolean } | null,
): PeriodKey[] {
  const leaves = s.departingTrips;
  if (!row || row.ids.length === 0 || !leaves || row.ids.some(id => row.frequencyTrip(id))) return [];
  const out: PeriodKey[] = [];
  // A trip is in a period when any of its times falls in it (its first to last departure overlaps the window, on the
  // service day or the night after), so a trip that starts before the PM peak and runs into it counts there too.
  const overlaps = ([a, b]: [number, number], start: number, end: number) => (a < end && b >= start) || (a + MINUTES_PER_DAY < end && b + MINUTES_PER_DAY >= start);
  for (const { key, start, end } of PERIOD_WINDOWS) {
    let any = false;
    let all = true;
    for (const id of row.ids) {
      const span = row.span(id);
      if (span == null) { all = false; break; }
      if (!overlaps(span, start, end)) continue;
      any = true;
      if (!leaves.has(id)) { all = false; break; }
    }
    if (any && all) out.push(key);
  }
  return out;
}

/**
 * CIV-3748 (shadow, no reader): whether a row's own trips run steadily in each period, by the stretch selector's own
 * tests: the pattern rule (tripsFormSchedule) on the trips' first departures, then steady and on both sides of the
 * period's midpoint (periodSustainedMid, start-up trips kept). Null for an unknown row, one with no trips, or one with a
 * frequencies trip (its departures are not its trips).
 */
export function rowSteadyByPeriod(
  row: { ids: readonly string[]; span: (id: string) => [number, number] | undefined; frequencyTrip: (id: string) => boolean } | null,
): Partial<Record<PeriodKey, boolean>> | null {
  if (!row || row.ids.length === 0 || row.ids.some(id => row.frequencyTrip(id))) return null;
  const starts = row.ids.map(id => row.span(id)?.[0]).filter((t): t is number => t != null).sort((a, b) => a - b);
  if (starts.length === 0) return null;
  const eligible = tripsFormSchedule(starts);
  const steady = keepingStartUpTrips(() => periodSustainedMid(starts));
  const out: Partial<Record<PeriodKey, boolean>> = {};
  for (const key of PERIOD_KEYS) if (steady[key] != null) out[key] = eligible && steady[key] === true;
  return out;
}

/**
 * A feature's stretchMeta: every stretch of its direction and day, and the row values (CIV-995) only on the
 * feature's own slot, the one stretchRow reads, so the route file does not carry every stretch's rows on every
 * feature.
 */
/**
 * CIV-6491 (Atlas-Internal#1959): a stretch's first and last stop, published beside its stop count and reference stop, so a
 * reader can find where it starts and ends (a Live recount skipped 1,604 lines it could not place; on release-mxw6tnth 25,727
 * main stretches with a pooled reading were shorter than their line, so their first stop could not be read off stopOrder).
 */
function endStops(s: { stops: readonly string[] }): { first?: string; last?: string } {
  return s.stops.length ? { first: s.stops[0], last: s.stops[s.stops.length - 1] } : {};
}

export function featureStretchMeta(
  stretches: Pick<DirectionStretches, 'main' | 'tails'>,
  role: 'main' | 'tail' | 'variant' | undefined,
  index: number | undefined,
  rowsOf: (s: Stretch) => StretchRowValues = stretchRowValues,
  /** CIV-4514: the morning after the day at a stretch's reference stop, as a row reads it (nextMorningAt); none leaves the counts on the day's own times. */
  nextMorningAt?: (stopId: string, own: readonly number[]) => readonly number[],
  /** CIV-5368: departures at any stop of the direction (DirectionStretches.timesAtStop), for the main stretch's first stop. */
  timesAtStop?: (stop: string) => { times: readonly number[] },
) {
  const nightOf = (s: Stretch) => nextMorningAt?.(s.refStop, s.times) ?? [];
  const firstOf = (s: Stretch) => (s.stops.length && timesAtStop ? timesAtStop(s.stops[0]).times : undefined);
  return {
    main: stretches.main ? { stops: stretches.main.stops.length, ...endStops(stretches.main), refStop: stretches.main.refStop, trips: stretches.main.tripCount, ...stretchMetaPeriods(stretches.main, nightOf(stretches.main), firstOf(stretches.main)), ...(role === 'main' ? { rows: rowsOf(stretches.main) } : { hourly: rowsOf(stretches.main).hourly }) } : null,
    tails: stretches.tails.map((t, i) => ({ refStop: t.refStop, stops: t.stops.length, ...endStops(t), km: Math.round(t.lengthKm * 100) / 100, trips: t.tripCount, ...stretchMetaPeriods(t, nightOf(t)), ...tailNotThrough(t), ...(t.byTrips ? { byTrips: true as const } : {}), ...(role === 'tail' && index === i ? { rows: rowsOf(t) } : {}) })),
  };
}

/**
 * Whether a stretch's departures run through a period: some on both sides of its midpoint, and, when the period is not
 * steady, no internal gap more than BOUNDARY_DOMINANT_RATIO times its typical gap. The settled period checks (#567-#571,
 * PR #584) decide this: such a hole means the departures are a straggler and the first trips of the next service, not
 * service through the period (TTC 900 overnight: 26:11-26:41, then nothing until 29:19). A late start or an early end is
 * the edge rules' business (CTA 134 PM runs every 9 from 16:14); only a hole between two runs of service counts here.
 */
export function runsThroughPeriod(times: readonly number[], start: number, end: number, sustained: boolean | null | undefined): boolean {
  const mid = (start + end) / 2;
  const inWindow = departuresInWindow(times, start, end, true);
  if (!(inWindow.some(x => x < mid) && inWindow.some(x => x >= mid))) return false;
  if (sustained !== false) return true;
  const median = medianHeadwayInWindow(forCrossMidnightWindow([...times], end), start, end, MIN_SCHEDULE_DEPARTURES);
  if (median == null || median <= 0) return true;
  const longest = innerMaxGapInWindow(times, start, end) ?? 0;
  return !(longest / median > BOUNDARY_DOMINANT_RATIO);
}

/**
 * CIV-1204 (Ryan, 2026-10-31): the rider wait (CIV-1161) stands for the headline only where the direction runs through
 * the window it read, by the settled verdicts, at every boarding stop that has a reading: at midday, runsThroughPeriod
 * there and the #899 midday test (rule 7); at the PM peak, runsThroughPeriod there; on the all-day fallback, a direction
 * that is not limited (#720) at a stop whose departures span the all-day share of the grading window (#720's coverage). A peak route's few trips reaching into midday (TTC 945: 9:28, then 14:40) are not a
 * 312-minute wait. Null when no boarding stop has a reading.
 */
export function gatedRiderWait(
  stops: readonly string[],
  timesAt: (stopId: string) => readonly number[],
  dropOffOnly: ReadonlySet<string>,
  direction: { middayRuns: boolean; limited: boolean; gradingWindow: { start: number; end: number } },
): { wait: number; stops: number; allDayStops: number; passes: boolean } | null {
  const board = boardingMainStretchWait(stops, timesAt, dropOffOnly);
  if (!board) return null;
  const passes = stops.filter(stop => !dropOffOnly.has(stop)).every(stop => {
    const times = timesAt(stop);
    const reading = riderWait(times);
    if (!reading) return true;
    if (reading.window === 'allDay') {
      // #720's all-day coverage test, as a branch takes part in the all-day value (spansWindow in rollupDirection): the
      // stop's departures span at least ALL_DAY_MIN_COVERAGE of the day's grading window. #1257 (Ryan, 2026-10-31): and
      // at least HEADLINE_MIN_DEPARTURES of them fall inside it, the minimum midday and the PM peak read (NJT 194 Sunday:
      // 10:36 and 18:34 inside 9-21 read 478).
      const { start, end } = direction.gradingWindow;
      const t = headlineDeparturesInWindow(times, start, end);
      return !direction.limited && t != null && (t[t.length - 1] - t[0]) / (end - start) >= ALL_DAY_MIN_COVERAGE;
    }
    const { start, end } = PERIOD_MINUTES[reading.window];
    const runs = runsThroughPeriod(times, start, end, computePeriodSustained([...times])[reading.window]);
    return reading.window === 'midday' ? runs && direction.middayRuns : runs;
  });
  return { ...board, passes };
}

/**
 * #1115 (Ryan, 2026-10-26): the periods a tail does not run through, by the same rule as the main stretch, read over every
 * trip at the tail's reference stop. The card leaves that branch's row off for the period (TTC 84 to Pioneer Village:
 * peak-only, nothing from 9:35 to 15:12, read "every 21" at midday).
 */
export function tailNotThrough(s: Stretch): { notThrough: PeriodKey[] } {
  // CIV-3802: an end section is a row the agency named, so it is shown in every period (limited where it runs little).
  if (s.endSection) return { notThrough: [] };
  const own = stretchPeriods(s);
  return { notThrough: PERIOD_WINDOWS.filter(({ key, start, end }) => !runsThroughPeriod(s.times, start, end, own[key].sustained)).map(w => w.key) };
}

export function stretchPeriods(s: Stretch): Record<ReadKey, StretchPeriod> {
  const times = [...s.times];
  const headways = computePeriodHeadways(times, true, READ_WINDOWS) as Partial<Record<ReadKey, number | null>>;
  const coverage = computePeriodCoverageHeadways(times, READ_WINDOWS) as Partial<Record<ReadKey, number | null>>;
  // CIV-1958: every yes/no below (steady, uneven, a tail's two-gap check, the midpoint, one gap, the coverage cap) reads the
  // departures' clock minutes; the numbers published (headways, coverage, the uneven wait) keep their exact times.
  const clock = clockTimes(times);
  const headwaysClock = computePeriodHeadways(clock, true, READ_WINDOWS) as Partial<Record<ReadKey, number | null>>;
  const coverageClock = computePeriodCoverageHeadways(clock, READ_WINDOWS) as Partial<Record<ReadKey, number | null>>;
  const sustained = computePeriodSustained(clock, READ_WINDOWS) as Partial<Record<ReadKey, boolean>>;
  const out = {} as Record<ReadKey, StretchPeriod>;
  // CIV-6385: the clock times, once each and in order, as each window reads them. forCrossMidnightWindow adds the next
  // night only for a window ending after midnight, so there are two lists at most; each is built once, not twice per window.
  const orderedLists = new Map<boolean, readonly number[]>();
  const orderedFor = (end: number): readonly number[] => {
    const late = end > MINUTES_PER_DAY;
    let list = orderedLists.get(late);
    if (!list) { list = [...new Set(forCrossMidnightWindow(clock, end))].sort((a, b) => a - b); orderedLists.set(late, list); }
    return list;
  };
  for (const { key, start, end } of READ_WINDOWS) {
    const runs = coverage[key] != null;
    const steady = sustained[key] === true;
    const uneven = runs && steady && isUnevenPeriod(clock, start, end, headwaysClock[key]);
    // An uneven period reads its longest wait, leaving out only a true start or end of its service
    // (CIV-1064, unevenWait): the 6's Pelham Bay tail starts its evening at 19:41, when the <6> express
    // (another route) serves it, and reads 18, not 41. A wait the window cuts counts, for a tail as for
    // a main stretch (CIV-1414: Sherbrooke 1's tail reads 59, not 37).
    const value = !runs ? null
      : steady && !uneven ? (headways[key] ?? null)
      : uneven ? unevenWait(times, start, end, coverage[key] ?? null, coverageClock[key] ?? null)
      : coverage[key] ?? null;
    // CIV-1156 (#1533): a tail with three departures in the period (two gaps) is steady only when its
    // gaps are even (isSteadyPeriodGaps, #1432). computePeriodSustained tests the longer gap against
    // their mean, which takes in the long gap itself: SEPTA 67's Philadelphia Mills tail, weekday
    // evening gaps 52 and 169, passed and set the direction to 169 while the main stretch runs every 25.
    // Settled rule 3: a tail that does not run steadily is left out. Only whether the tail counts for
    // the period changes here; its own value, the main stretch, the published steady flag and the
    // all-day branch test (countsSettled) are unchanged.
    const ordered = orderedFor(end);
    const inWindow = ordered.filter(t => t >= start && t <= end);
    const windowGaps = inWindow.slice(1).map((t, i) => t - inWindow[i]);
    const tailSteady = steady && (windowGaps.length !== 2 || isSteadyPeriodGaps(windowGaps, headwaysClock[key] ?? 0));
    // B4: a byTrips tail speaks only in the periods where it is regular (rule D).
    const regularHere = !s.byTrips || (s.activeIn?.includes(key as PeriodKey) ?? false);
    const countsSettled = runs && regularHere && (s.kind === 'main' || (steady && sustainedWithMidpoint(ordered, sustained[key], start, end) === true));
    out[key] = {
      // A tail speaks for the direction only where it runs steadily through the period.
      // CIV-4083: a tail an agency names in quietTails never speaks for it; CIV-4405: nor does a thin part of the main stretch.
      counts: countsSettled && (s.kind === 'main' || (tailSteady && !s.quiet && !s.thin)),
      countsSettled,
      value,
      headway: headways[key] ?? null,
      coverage: coverage[key] ?? null,
      ...(coverageClock[key] !== coverage[key] ? { coverageClock: coverageClock[key] ?? null } : {}),
      sustained: sustained[key] ?? null,
      sustainedMid: sustainedWithMidpoint(ordered, sustained[key], start, end),
      oneGap: runs && isOneGapPeriod(clock, start, end, value, sustained[key]),
      uneven,
    };
  }
  return out;
}
