import { AnalysisResult } from '../types/gtfs';

/** CIV-3680: a route that runs on at least this many of the five weekdays serves the full week (`routeServesFullWeek`). */
export const ROUTE_FULL_WEEK_MIN_WEEKDAYS = 3;

/**
 * The one weekday (index 0-4, Monday-Friday) a pattern's Weekday values describe, or null when it
 * has none. Shared by the Weekday stop data and the running time (CIV-84) so both read the same day.
 *
 * Phase 1 drops a day with fewer than two departures, so such days count as unserved unless no day
 * has more (single-trip routes). The median of all five weekdays decides (#710), so a pattern on
 * fewer than 3 of 5 weekdays gets no Weekday day, unless `routeServesFullWeek`: a pattern that runs
 * on fewer weekdays than its route (one shape per weekday, LANTA and Lancaster) still describes a
 * route that runs every weekday, so its typical served day is used.
 */
export function pickRepresentativeWeekday(countsByWeekday: number[], routeServesFullWeek: boolean): number | null {
  const served = countsByWeekday.map(count => (count >= 2 ? count : 0));
  const usable = served.some(count => count > 0) ? served : countsByWeekday;
  let index = representativeWeekdayIndex(usable);
  if (index === null && routeServesFullWeek && usable.some(count => count > 0)) {
    const days = usable.map((_, i) => i).filter(i => usable[i] > 0);
    index = days[representativeIndexByCount(days.map(i => usable[i]))];
  }
  return index;
}

/**
 * Choose one real day to represent a day-type rollup. Combining departures from
 * different weekdays creates a timetable that never actually ran and can make
 * the displayed headway look faster than any individual day.
 */
export const representativeRollupEntry = <T extends { result: AnalysisResult }>(
    entries: T[],
): T => entries[representativeIndexByCount(entries.map(entry => entry.result.times.length))];

/**
 * Mon-Fri index of the representative weekday, or null when the median weekday has no
 * service. Shared with the stop-level Weekday grouping in process-core so stop and route
 * metrics describe the same weekday (#710).
 */
export function representativeWeekdayIndex(countsByWeekday: number[]): number | null {
    // Mon-Fri departure counts, 0 for a day without service. The median weekday decides:
    // a route that runs on fewer than 3 of 5 weekdays has no representative weekday (#710).
    const sorted = [...countsByWeekday].sort((a, b) => a - b);
    if (!(sorted[Math.floor((sorted.length - 1) / 2)] > 0)) return null;
    return representativeIndexByCount(countsByWeekday);
}

/**
 * Index of the day whose departure count is closest to the median count; the
 * earliest such day wins a tie.
 */
export function representativeIndexByCount(counts: number[]): number {
    const sorted = [...counts].sort((a, b) => a - b);
    // Lower middle for an even count: the worse of the two middle days decides.
    const medianCount = sorted[Math.floor((sorted.length - 1) / 2)];
    return counts.reduce((bestIndex, count, index) =>
        Math.abs(count - medianCount) < Math.abs(counts[bestIndex] - medianCount) ? index : bestIndex, 0);
}

/** Whether each day's trips (minutes) fall in the same clock hours, so one day's hours speak for them all. False with no days. */
export function sameTripHours(days: ReadonlyArray<readonly number[]>): boolean {
    const hours = days.map(times => [...new Set(times.map(t => Math.floor(t / 60)))].sort((a, b) => a - b).join());
    return hours.length > 0 && hours[0] !== '' && hours.every(h => h === hours[0]);
}
