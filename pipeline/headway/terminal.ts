import { HEADLINE_WINDOWS } from '../../shared/rules/periods.js';
import { ALTERNATING_HOLE_RATIO } from './gaps.js';
import { medianOfSorted } from '../../shared/segmentStats.js';
import { clockMinute, headlineWindowValue, oncePerClockMinute } from './windows.js';

// Step 4's terminal override can fall back to the raw all-day (6-22h) window when the terminal
// has no midday or PM-peak headway. With three departures that window holds two gaps, and the
// "median" of two gaps is their mean: one hourly gap plus a six-hour gap reads as 210, and the
// DOMINANT_GAP_RATIO guard above cannot fire, because max/mean of two gaps is always below 2
// (metrolink Riverside Line to L.A. Union Station: the last on-shape stop sees 04:09, 05:09,
// 06:09, 07:09 and 13:09; the window keeps 06:09, 07:09 and 13:09, gaps 60 and 360, and gave 210
// where the timetable is hourly).
// Four departures (three gaps) is the smallest sample with a real median that the guard can test.
export const MIN_ALL_DAY_TERMINAL_DEPARTURES = 4;

/**
 * True when a terminal stop's headway can only come from the all-day fallback window (no midday
 * or PM-peak headway), that window holds too few departures for a trustworthy median, and the
 * phase 2 branch value rests on more trips than the terminal sample. Step 4 then keeps the
 * branch headway. A branch on even fewer trips (mbta 439 Nahant: 2) keeps the old behaviour.
 */
export function isThinAllDayTerminalSample(departureTimes: readonly number[], branchTripCount = Infinity): boolean {
  const times = [...departureTimes];
  if (headlineWindowValue(times, { allDay: false }) != null) return false;
  const inWindow = new Set(times.filter(t => t >= HEADLINE_WINDOWS.allDay.start && t <= HEADLINE_WINDOWS.allDay.end)).size;
  return inWindow < MIN_ALL_DAY_TERMINAL_DEPARTURES && branchTripCount > inWindow;
}

/**
 * True when a terminal's midday value rests on exactly three departures whose two gaps differ
 * materially, and the phase 2 branch value rests on more trips than that sample (wsf 131 to
 * Anacortes: 09:40, 13:05 and 14:45 give gaps 205 and 100, which read 153 where the route's
 * own median is 100). A median of two gaps is their mean, and for uneven gaps it is neither
 * gap and not the wait either. Step 4 then keeps the branch headway, as it does for a thin
 * all-day sample (isThinAllDayTerminalSample). Two even gaps (60, 60) keep their value.
 *
 * Only when the branch value fits the sample: the longer gap must be under
 * ALTERNATING_HOLE_RATIO times the branch value (wsf 131: 205 against 120). A longer gap is a
 * midday hole the branch value would hide: rtl 25 to Terminus Longueuil kept a peak 30 beside
 * 09:04, 09:30 and 14:35, a 305-minute hole (#833).
 */
export const UNEVEN_TWO_GAP_RATIO = 1.5;
/** CIV-3680: the sample this test reads: three midday departures (two gaps), on a branch with more trips than that. */
export const TWO_GAP_SAMPLE_DEPARTURES = 3;
export function isUnevenTwoGapMiddayTerminalSample(departureTimes: readonly number[], branchTripCount = Infinity, branchHw = Infinity): boolean {
  const times = oncePerClockMinute(departureTimes).filter(t => clockMinute(t) >= HEADLINE_WINDOWS.midday.start && clockMinute(t) <= HEADLINE_WINDOWS.midday.end);
  if (times.length !== TWO_GAP_SAMPLE_DEPARTURES || branchTripCount <= TWO_GAP_SAMPLE_DEPARTURES) return false;
  const g1 = times[1] - times[0];
  const g2 = times[2] - times[1];
  return Math.max(g1, g2) >= Math.min(g1, g2) * UNEVEN_TWO_GAP_RATIO
    && Math.max(g1, g2) < branchHw * ALTERNATING_HOLE_RATIO;
}

// A branch's own dispatch-frequency median (computeHeadwayStats over the whole route+dir+day)
// has no minimum-sample floor, unlike the per-stop windowed values it gets compared against
// (medianHeadwayInWindow above requires minDeps=3). On sparse branches this produces a noisy
// median off a handful of gaps that can end up far from reality (issue #263 — confirmed case:
// Rennes route 55 Sunday, 4 total trips, branch median 121min vs. a uniform 60min at every
// stop including the terminal). 8 is empirically grounded off that case (4 trips) versus
// well-sampled real branches checked during the fix (dozens of trips/day).
export const MIN_RELIABLE_BRANCH_TRIPS = 8;

/**
 * Decide whether a route feature's displayed headway should be the terminal-stop-computed
 * value or the branch's own already-computed headway.
 *
 * Step 4 in process-core.ts prefers the terminal-computed value (it reflects only trips that
 * actually reach the terminus), but a shared terminal's combined frequency can look falsely
 * better than a branch's real frequency, so degrading to branchHw is normally protected —
 * unless branchHw itself is too thinly sampled to trust (see MIN_RELIABLE_BRANCH_TRIPS above).
 * Only call this once hasGenuineBranchPattern (below) has confirmed there's an actual branch
 * to protect in the first place.
 */
export function resolveTerminalHeadway(
  terminalComputedHw: number,
  branchHw: number | null,
  branchTripCount: number,
  minReliableBranchTrips: number = MIN_RELIABLE_BRANCH_TRIPS,
): number {
  if (
    branchHw != null &&
    branchTripCount >= minReliableBranchTrips &&
    terminalComputedHw < branchHw
  ) {
    return branchHw;
  }
  return terminalComputedHw;
}

/**
 * Merge a branch summary with a terminal period/hour summary. Headway data
 * scoped to the branch's own headsign is authoritative; only unscoped/shared
 * terminal data needs the slower-value protection used for trunk branches.
 */
export function resolveTerminalPeriodHeadway(
  terminalHeadway: number | null,
  branchHeadway: number | null,
  terminalIsBranchScoped: boolean,
): number | null {
  if (terminalIsBranchScoped) return terminalHeadway ?? branchHeadway;
  if (branchHeadway == null) return terminalHeadway;
  if (terminalHeadway == null) return branchHeadway;
  return Math.max(branchHeadway, terminalHeadway);
}

// Matches shared/routeBranchGeometry.ts's MIN_SHARED_STOPS_FOR_TRUNK, raised from 2 to 3
// after #448 found 2 let Halifax 7A/7B and GoRaleigh 11/11L misclassify on one coincidental
// shared stop. Duplicated rather than imported: pipeline/ never depends on src/ (separate
// runtime graphs), and both need the same "at least 3 stops before trusting an overlap" bar.
export const MIN_OVERLAP_STOPS_FOR_MEDIAN = 3;

/**
 * Minimum stop headway on a headsign's shared/overlap section (#494). A stop where two
 * same-headsign shapes converge (e.g. TTC 94's Wellesley Station short-turn joining the
 * full-length route) reads a genuinely lower combined headway than the shape's own solo stops —
 * but the bare minimum across those overlap stops is fragile: schedule-rounding drift between the
 * two patterns can make one or two stops read a minute or two lower than the rest even though the
 * corridor's real combined headway is higher (TTC 94: 2 of 9 overlap stops read 9 min from an
 * alternating 9/11 gap sequence while the other 7, including the stop where the patterns actually
 * meet, read a clean 10).
 *
 * Restricting to stops meaningfully faster than the shape's own period headway (`baseline`)
 * isolates the overlap section from solo stops, and taking the median — not the min — within
 * that section absorbs a one- or two-stop rounding outlier. Below `MIN_OVERLAP_STOPS_FOR_MEDIAN`
 * the median would just be that same outlier, so this falls back to the plain minimum in that
 * case, matching what this always returned before.
 */
export function headsignOverlapMinHeadway(vals: number[], baseline: number | null): number | null {
  if (vals.length === 0) return null;
  const overlapVals = baseline != null ? vals.filter(v => v < baseline * 0.85) : [];
  if (overlapVals.length < MIN_OVERLAP_STOPS_FOR_MEDIAN) return Math.min(...vals);
  const median = medianOfSorted([...overlapVals].sort((a, b) => a - b));
  return overlapVals.length % 2 === 1 ? median : Math.round(median);
}

// route-report's own threshold for flagging a headway mismatch worth a second look — reused
// here so "is this a real branch" uses the same bar as "is this worth flagging" elsewhere.
export const BRANCH_MISMATCH_RATIO = 1.8;

/**
 * Step 4's headline from the terminal (#772). The branch decision (hasGenuineBranchPattern,
 * resolveTerminalHeadway) runs on plain medians, exactly as before the alternating-gap reading;
 * the typical terminal value then only ever raises the result. On typical values alone a
 * terminal of 30, 30, 60, 60, 30, 30 reads 40 against trunk stops at 60: the ratio falls under
 * the branch threshold, protection drops and the headline goes from 60 to 40. The typical value
 * is capped at the headsign's pooled terminal value when one is given.
 */
export function resolveTerminalHeadline(
  plainTerminalHw: number,
  plainNonTerminalStopHeadways: readonly number[],
  typicalTerminalHw: number,
  branchHw: number | null,
  branchTripCount: number,
  pooledTerminalHw: number | null = null,
): number {
  const plain = hasGenuineBranchPattern(plainTerminalHw, plainNonTerminalStopHeadways)
    ? resolveTerminalHeadway(plainTerminalHw, branchHw, branchTripCount)
    : plainTerminalHw;
  // The typical value never reads slower than the headsign's own pooled terminal value: a thin
  // shape that won dedupe can have a lopsided sample (ttc 96B's 9 early trips, 12, 12, 12, 27,
  // 24, 6, read 26 while the headsign runs every 12 to 17 at York Mills).
  const typical = pooledTerminalHw != null ? Math.min(typicalTerminalHw, pooledTerminalHw) : typicalTerminalHw;
  return Math.max(plain, typical);
}

/**
 * Does this route feature actually have a branch for resolveTerminalHeadway to protect?
 *
 * The branch-protection ratchet exists for one specific scenario: a route's terminal stop is
 * shared with other routes, so the *combined* frequency measured there looks better than this
 * branch's real frequency — protecting branchHw stops that combined number from leaking in.
 * That scenario requires the terminal to be a genuine outlier (notably *better* than the rest
 * of the route). When it isn't — the terminal's own frequency is in line with (or worse than)
 * the rest of the shape — there's no branch/trunk split happening at the terminus, so branchHw
 * has nothing legitimate to protect against and comparing an all-day branch median against a
 * midday-windowed terminal value is just picking between two statistics of one uniform service
 * (issue #263 follow-up: confirmed on several France routes with a flat stopHeadways profile,
 * e.g. Rennes 55, where every stop — including the terminal — already agreed).
 */
export function hasGenuineBranchPattern(
  terminalComputedHw: number,
  nonTerminalStopHeadways: readonly number[],
  ratioThreshold: number = BRANCH_MISMATCH_RATIO,
): boolean {
  if (nonTerminalStopHeadways.length === 0 || terminalComputedHw <= 0) return true;
  const median = medianOfSorted([...nonTerminalStopHeadways].sort((a, b) => a - b));
  return median / terminalComputedHw >= ratioThreshold;
}
