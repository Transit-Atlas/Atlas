import { MIN_UNSUSTAINED_EXCESS_MINUTES, MIN_UNSUSTAINED_RATIO } from '../../shared/unevenGap.js';
import { PERIOD_MINUTES as PERIODS, type PeriodKey } from '../../shared/config.js';
import { MIN_SCHEDULE_DEPARTURES } from '../../shared/rules/frequency.js';
import { FREQUENT_GRADES } from '../../shared/frequentService.js';
import {
  FREQUENT_SERVICE_WINDOW_END_MIN, FREQUENT_SERVICE_WINDOW_START_MIN,
  RESEARCH_FREQUENT_SERVICE_DAYTIME_END_MIN, RESEARCH_FREQUENT_SERVICE_EXTENDED_END_MIN, RESEARCH_FREQUENT_SERVICE_START_MIN,
  STRETCH_NIGHT_END_MIN,
} from '../../shared/rules/periods.js';
import { clockMinute, departuresInWindow, forCrossMidnightWindow, medianHeadwayInWindow, oncePerClockMinute, withoutStartUpTrips } from './windows.js';

// The uneven-gap thresholds live in shared/unevenGap.ts so the route card reads the same values (CIV-996).
export { MIN_UNSUSTAINED_EXCESS_MINUTES, MIN_UNSUSTAINED_RATIO } from '../../shared/unevenGap.js';

/**
 * Does this specific reported headway (T) fairly describe every gap in the window, or does the
 * single worst gap blow past it by enough that a rider would actually notice? "Is the specific
 * number we're about to report actually representative of this window's real gaps."
 *
 * Previously used the same grace/violation-count tolerance determineTier (shared/tierDeterminer.ts)
 * uses for full-day tier classification. That tolerance counts *how many* gaps land somewhat
 * above the median, which made it fail on routes whose frequency legitimately tapers across a
 * multi-hour period (a subway running 2-3 min early evening, 4-5 min late evening: no single gap
 * is alarming, but enough of them cluster in the "somewhat above the 3-min median" band to trip
 * the violation count). Real-feed validation (2026-08-08) found this misfiring across ordinary
 * TTC bus and subway routes -- "every 9 min" flagged uneven over a 10-min gap, Line 1 flagged
 * over a 5-min gap on a 3-4 min service.
 *
 * An excess-minutes-only replacement fixed those but broke the opposite direction: infrequent
 * routes (20-60 min headway) that simply wind down toward one longer gap at the end of service
 * cleared a minutes floor easily without being genuinely uneven. Requiring both an absolute
 * excess AND a ratio -- the wait has to be a lot of extra minutes AND roughly double what was
 * promised -- is what actually distinguishes a real gap in service from an ordinary taper, on
 * both high- and low-frequency routes.
 *
 * Issue #281 (TTC route 10, Weekday, Van Horne -> Victoria Park): midday gaps [315, 30], median
 * 173. Excess is 315-173=142 and ratio is 315/173=1.82 -- clears both bars, still correctly
 * flags "173" as not a fair description of that period. Deliberately does NOT touch
 * shared/tierDeterminer.ts's determineTier itself, which drives live tier/color for every route on the
 * map and is unrelated to this rider-facing signal.
 */
export function isSustainedHeadway(
  gaps: number[],
  targetHeadway: number,
  minExcessMinutes: number = MIN_UNSUSTAINED_EXCESS_MINUTES,
  minRatio: number = MIN_UNSUSTAINED_RATIO,
): boolean {
  if (gaps.length === 0 || targetHeadway <= 0) return true;
  const maxGap = Math.max(...gaps);
  const isRealGap = (maxGap - targetHeadway >= minExcessMinutes) && (maxGap / targetHeadway >= minRatio);
  return !isRealGap;
}

/**
 * #1432: whether a period's gaps are even enough for its typical gap to be the wait. With exactly two
 * gaps (three departures) the median is their mean, which takes in the long gap itself: GO 33's PM at
 * Mount Pleasant (15:40, 18:18, 18:58: gaps 158 and 40) read "every 99" though riders wait 158. There
 * the longer gap is tested against the shorter one, under the settled 1.7x / 15-minute test (two gaps
 * of 15 and 4 pass: TTC 300's Victoria Park short turn). With three or more gaps the median is one of
 * the gaps or the mean of two middle ones, and the settled test is unchanged. It decides how a period
 * reads (isUnevenPeriod), not whether it is steady: the steadiness
 * flag also decides whether a branch counts for its direction (D1), and flipping it there dropped
 * sparse branches and made headlines read faster (SEPTA T3 Saturday 91 to 15). The pooled reading
 * (stopPools) keeps its own guard: sending its three-departure windows to their longest wait let the
 * per-stop fallbacks read faster (GO 41's headline 68 to 35).
 */
export function isSteadyPeriodGaps(gaps: readonly number[], typical: number): boolean {
  if (gaps.length === 2) return isSustainedHeadway([Math.max(gaps[0], gaps[1])], Math.min(gaps[0], gaps[1]));
  return isSustainedHeadway([...gaps], typical);
}

/**
 * Shared by the frequent-service check (hasSustainedFrequentService) below -- only the window
 * and threshold differ between them. At least one departure every maxGapMinutes across the whole
 * [start, end] window, with no gap -- including the boundary gaps from window start to the first
 * departure and from the last departure to window end -- exceeding that. A route whose first
 * trip in the window doesn't leave until well after it opens isn't really covering that window
 * even if every trip after that is tightly spaced, so boundary gaps are checked the same as
 * internal ones.
 */
export function hasSustainedServiceInWindow(
  departureTimes: number[],
  start: number,
  end: number,
  maxGapMinutes: number,
  /** The longest wait from the window's start to the first departure and from the last to its end; defaults to maxGapMinutes. */
  maxEdgeMinutes: number = maxGapMinutes,
): boolean {
  const times = withoutStartUpTrips(oncePerClockMinute(departureTimes).filter(t => clockMinute(t) >= start && clockMinute(t) <= end), start, end);
  if (times.length === 0) return false;
  if (times[0] - start > maxEdgeMinutes) return false;
  if (end - times[times.length - 1] > maxEdgeMinutes) return false;
  for (let i = 1; i < times.length; i++) {
    if (times[i] - times[i - 1] > maxGapMinutes) return false;
  }
  return true;
}


/**
 * Normalize both GTFS overnight notations before the Night Service gap check:
 * plain 00:00-05:59 times need a +24-hour copy, while overnight-only service
 * IDs already arrive in `overnightOnlyTimes` shifted into the same window.
 */
export function nightServiceDepartureTimes(
  routeTimes: number[] | undefined,
  overnightOnlyTimes: number[] = [],
): number[] {
  return forCrossMidnightWindow(
    [...(routeTimes ?? []), ...overnightOnlyTimes],
    STRETCH_NIGHT_END_MIN,
  );
}

// Frequent Network window: 7am-7pm, matching Victoria (BC Transit)'s own "Frequent" product
// definition exactly (see Atlas-Editorial research/frequent-service-research-2026-09/CRITERIA.md for the full cross-agency survey this
// was decided from). Weekday only -- process-core.ts only computes this for the Weekday day-type,
// same as how Night Service's window sits outside TIME_PERIODS rather than reusing amPeak/midday/
// pmPeak (7am cuts into amPeak's 6am start; 7pm lands exactly on pmPeak's own end).
// The windows themselves are in shared/rules/periods.ts (rules audit, move 4).
export { FREQUENT_SERVICE_WINDOW_END_MIN, FREQUENT_SERVICE_WINDOW_START_MIN };
export const FREQUENT_SERVICE_MAX_GAP_MINUTES: number = FREQUENT_GRADES[0];

export { RESEARCH_FREQUENT_SERVICE_DAYTIME_END_MIN, RESEARCH_FREQUENT_SERVICE_EXTENDED_END_MIN, RESEARCH_FREQUENT_SERVICE_START_MIN };

export type ResearchFrequentServiceFlags = {
  daytime15: boolean;
  daytime30: boolean;
  extended15: boolean;
  extended30: boolean;
};

export function computeResearchFrequentService(departureTimes: number[]): ResearchFrequentServiceFlags {
  return {
    daytime15: hasSustainedServiceInWindow(departureTimes, RESEARCH_FREQUENT_SERVICE_START_MIN, RESEARCH_FREQUENT_SERVICE_DAYTIME_END_MIN, FREQUENT_GRADES[0]),
    daytime30: hasSustainedServiceInWindow(departureTimes, RESEARCH_FREQUENT_SERVICE_START_MIN, RESEARCH_FREQUENT_SERVICE_DAYTIME_END_MIN, FREQUENT_GRADES[1]),
    extended15: hasSustainedServiceInWindow(departureTimes, RESEARCH_FREQUENT_SERVICE_START_MIN, RESEARCH_FREQUENT_SERVICE_EXTENDED_END_MIN, FREQUENT_GRADES[0]),
    extended30: hasSustainedServiceInWindow(departureTimes, RESEARCH_FREQUENT_SERVICE_START_MIN, RESEARCH_FREQUENT_SERVICE_EXTENDED_END_MIN, FREQUENT_GRADES[1]),
  };
}

/**
 * Does this route have sustained frequent service: at least one departure every
 * maxGapMinutes across the whole 7am-7pm window, with no gap at either edge -- same boundary
 * rule as the night window once did. Weekday only (see Atlas-Editorial research/frequent-service-research-2026-09/CRITERIA.md).
 */
export function hasSustainedFrequentService(
  departureTimes: number[],
  start: number = FREQUENT_SERVICE_WINDOW_START_MIN,
  end: number = FREQUENT_SERVICE_WINDOW_END_MIN,
  maxGapMinutes: number = FREQUENT_SERVICE_MAX_GAP_MINUTES,
): boolean {
  return hasSustainedServiceInWindow(departureTimes, start, end, maxGapMinutes);
}

/**
 * #897: an overnight window of exactly three departures whose two gaps the shared steadiness test
 * (isSustainedHeadway) calls uneven: a close pair, then a hole of hours. The value of two gaps is
 * their mean (TTC 504 weekday 116, CTA 55 Sunday 105), a wait no rider sees, so the period reads
 * no value; its coverage and max gap still show the hole. TTC 300 weekday's short turn to Victoria
 * Park (04:38, 04:53, 04:57: gaps 15 and 4) is steady under the same test and keeps its 10.
 */
export function isSparseOvernightWindow(departureTimes: readonly number[]): boolean {
  const times = sparseTestTimes(departureTimes);
  if (times == null) return false;
  const gaps = [times[1] - times[0], times[2] - times[1]];
  // The rounded value, as computePeriodSustained reads it, so the two never disagree.
  return !isSustainedHeadway(gaps, Math.round((gaps[0] + gaps[1]) / 2));
}

/**
 * The three overnight departures the #897 test reads, null when the window has another count.
 * CIV-1746: a fourth departure at exactly 06:00 is the next morning's first trip, not the night's,
 * so three night departures plus a 06:00 are tested on the three. TTC 63 Saturday at Liberty Village
 * (02:04, 02:19, the day's own 05:48 and 06:00) read every 15 with the 06:00 counted. Only this
 * test leaves it out: every other window, and every value reader, is unchanged.
 */
function sparseTestTimes(departureTimes: readonly number[]): number[] | null {
  const { start, end } = PERIODS.overnight;
  const times = departuresInWindow(departureTimes, start, end, true);
  if (times.length === 3) return times;
  if (times.length === 4 && times[3] === end) return times.slice(0, 3);
  return null;
}

/**
 * #897: the overnight value a sparse window withholds (the mean of its two gaps), null when the
 * window is not sparse. Route grading still weighs it to pick the period's source, so withholding
 * the number never hands the period to another source's value.
 */
export function sparseOvernightHeadway(departureTimes: readonly number[]): number | null {
  if (!isSparseOvernightWindow(departureTimes)) return null;
  const { start, end } = PERIODS.overnight;
  // The same three departures the test read (CIV-1746).
  return medianHeadwayInWindow(sparseTestTimes(departureTimes)!, start, end, MIN_SCHEDULE_DEPARTURES, true);
}

/**
 * CIV-1799: one period's median from a departure list, before the #897 sparse-overnight rule withholds it.
 * periodHeadwayInWindow reads it, and so do the readers that keep the withheld value themselves (process-core's
 * per-stop values, which hand a sparse window's value to Step 5 as sparseOvernightStopHw).
 */
export function periodMedianHeadway(departureTimes: readonly number[], key: PeriodKey, typical = true): number | null {
  const { start, end } = PERIODS[key];
  return medianHeadwayInWindow(forCrossMidnightWindow([...departureTimes], end), start, end, MIN_SCHEDULE_DEPARTURES, typical);
}

/** One period's value from a departure list: computePeriodHeadways for a single period. */
export function periodHeadwayInWindow(departureTimes: number[], key: PeriodKey, typical = true): number | null {
  if (key === 'overnight' && isSparseOvernightWindow(departureTimes)) return null;
  return periodMedianHeadway(departureTimes, key, typical);
}

