/** Uneven-gap thresholds, shared by the pipeline (pipeline/headway-utils.ts) and the route card (shared/routeCardUneven.ts). */

// How many minutes a wait has to exceed the reported headway by before it's worth telling a
// rider about. Excess alone isn't enough: a route with a 40-min typical wait hitting 60 min once
// (a normal last-trip-of-the-night taper on plenty of real feeds) clears any reasonable minutes
// floor but is not "uneven" -- it's an ordinary infrequent route. Needs to pair with a ratio floor
// below to only fire when the wait is both a lot of extra minutes AND proportionally much longer.
export const MIN_UNSUSTAINED_EXCESS_MINUTES = 15;

// The worst gap must also be at least this multiple of the target headway. Chosen from real-feed
// data (2026-08-08), sandwiched between two hard constraints found on opposite sides:
// - Must stay BELOW ~1.82 -- issue #281 (TTC route 10 midday, gaps [315,30], median 173) is the
//   case this whole feature exists to catch, and its own ratio is only 315/173=1.82.
// - Must stay ABOVE ~1.6 -- ordinary evening wind-down on infrequent routes (Bordeaux 5: 41-min
//   median hitting a 60-min last gap, ratio 1.46; GO BR: 38 to 60, ratio 1.58) is not a real
//   problem and was getting caught by excess-only checking.
// 1.7 sits in that gap with room on both sides; the lowest-ratio real anomalies found across
// TTC/Bordeaux/GO/GCRTA at this threshold (routes 60, 927, 504, GCRTA 1) all still read as
// genuine service problems, not noise.
export const MIN_UNSUSTAINED_RATIO = 1.7;

/**
 * Is this direction's worst gap for the period materially worse than its own normal headway?
 *
 * headwayByPeriodSustained alone isn't enough to gate on: it also goes false when a route's
 * first/last departure simply lands a normal amount inside the period window (e.g. service
 * starting at 7:12 instead of 6:00) -- not a real gap between buses, just when service starts.
 * That case can't be told apart from a real gap by the flag alone, but maxGapByPeriod only ever
 * measures gaps between actual departures, never a window-edge void -- so re-checking maxGap
 * against the route's own headway here filters out the edge-only false positives (#441-adjacent).
 */
export function isRiderMeaningfulGap(
  maxGap: number,
  headway: number | null | undefined,
  minExcessMinutes = MIN_UNSUSTAINED_EXCESS_MINUTES,
  minRatio = MIN_UNSUSTAINED_RATIO,
): boolean {
  if (!headway || headway <= 0 || maxGap <= 0) return false;
  return (maxGap - headway >= minExcessMinutes) && (maxGap / headway >= minRatio);
}
