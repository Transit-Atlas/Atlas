/**
 * CIV-1092: the one module that combines the service of several trips, branches or routes into one figure. Every
 * combining rule lives here, each as its own method, and a guard test (combinedServiceGuard) fails if departures or
 * waits are combined anywhere else. The methods today:
 *
 * - combinedPerMinute: adds up published frequencies, unrounded (two every-30 branches give 1/15 a minute). The hour
 *   chart's stack reads it (HeadwaySparkline). Nothing turns the sum back into a route's wait: a shared part reads its own
 *   departures (the pipeline's main stretch, CIV-4164, CIV-4165). The map reads neither.
 * - addTripsToWait / hourlyCombinedWait: the same adding from an hour's trip counts, unrounded, for the route chart's
 *   patterns (src/utils/servicePatterns.ts, CIV-4257).
 * - pooledReading: merges real departures, counts trips in the same minute as one (every other trip counts, CIV-5146),
 *   reads the typical gap
 *   and refuses an uneven list (pooled stop values, #690; the MCP's combined_frequency and stop_frequency).
 * - averageRiderWait: the average wait of a rider who turns up at random, as an even headway (the parked corridors build).
 *   No caller yet.
 *
 * Nothing here reads a feed; the pipeline passes its own window readers into pooledReading (pipeline/stopPools.ts).
 */
import { POOLED_MAX_GAP_GRACE_MINUTES, POOLED_MAX_GAP_RATIO } from './rules/frequency.js';

export { POOLED_MAX_GAP_GRACE_MINUTES, POOLED_MAX_GAP_RATIO };

/**
 * CIV-5146 (Ryan, 2026-12-11, "1 and next?"): every trip in a different minute is its own chance to board; only trips
 * leaving in the same minute are one (GTFS times are whole minutes, so those leave together). This replaced the
 * one-minute merge (#851, CIV-3512) and its steady-stream exception: a streetcar pair a minute apart is two trips.
 * `sorted` is in time order.
 */
export function collapseBunched(sorted: readonly number[]): number[] {
  return sorted.filter((t, i) => i === 0 || t !== sorted[i - 1]);
}

/**
 * How a window's trips in [start, end) become departures (#2026): trips leaving the same minute are one.
 * trips − sameMinute = departures, the count pooledReading reads the wait from.
 */
export function departureMerge(starts: readonly number[], start: number, end: number) {
  const trips = starts.filter(t => t >= start && t < end);
  const departures = collapseBunched([...trips].sort((a, b) => a - b)).length;
  return { trips: trips.length, sameMinute: trips.length - departures, departures };
}

/** Atlas-Internal#1569: departures this close after the one before leave as a pair (see closePairs). */
export const CLOSE_PAIR_MAX_MINUTES = 2;

/**
 * Atlas-Internal#1569: how many of a window's departures leave within CLOSE_PAIR_MAX_MINUTES of the one before. The typical
 * wait reads past these, so the window divided by the departures reads shorter.
 */
export function closePairs(starts: readonly number[], start: number, end: number): number {
  const kept = collapseBunched(starts.filter(t => t >= start && t < end).sort((a, b) => a - b));
  let n = 0;
  for (let i = 1; i < kept.length; i++) if (kept[i] - kept[i - 1] <= CLOSE_PAIR_MAX_MINUTES) n++;
  return n;
}

/** CIV-3642: departures several branches run together, from each one's count (a missing count adds nothing). */
export function totalDepartures(counts: readonly (number | null | undefined)[]): number {
  return counts.reduce<number>((sum, n) => sum + (n ?? 0), 0);
}

/**
 * CIV-4018: adds one trip's departures to a per-weekday tally (`counts[day]`), as the pipeline counts a direction's or a map
 * key's departures day by day to pick the representative weekday. The one place such a tally is added to.
 */
export function tallyDepartures(counts: number[], day: number, departures: number): void {
  counts[day] = totalDepartures([counts[day], departures]);
}

// ---- combinedPerMinute: adding published frequencies ----

/** Trips a minute that branches each every h_i minutes give together: Σ(1/h_i), unrounded. */
export function combinedPerMinute(waits: readonly number[]): number {
  return waits.reduce((sum, wait) => sum + 1 / wait, 0);
}

/** CIV-4257: a wait of `wait` minutes joined by `trips` more trips in the same hour: 60 / (60/wait + trips), unrounded. */
export function addTripsToWait(wait: number, trips: number): number {
  return 60 / (60 / wait + trips);
}

/**
 * CIV-4257: waits that run in the same hour, together: 60 / Σ(60/wait), summed in list order and unrounded; null when
 * nothing runs. The route chart's patterns read it (src/utils/servicePatterns.ts).
 */
export function hourlyCombinedWait(waits: readonly number[]): number | null {
  const total = waits.reduce((n, wait) => n + 60 / wait, 0);
  return total > 0 ? 60 / total : null;
}

// ---- pooledReading: merged departures, typical gap, evenness guard ----

/**
 * #813: no gap in the window may exceed about 1.5 times the pooled value itself. 1.6 leaves room for a 15/15/30
 * alternation of a 30- and a 60-minute pattern read at 19 where the window clips the list (RTC 219), while a
 * 165-minute hole against 98 (freedom M) is out.
 */
export const POOLED_MAX_GAP_TYPICAL_RATIO = 1.6;

/** A wait that stands out from the ones before it: over `floorMin` minutes, and over POOLED_MAX_GAP_RATIO times the longest of them.
 *  It ends a night's service (CIV-7522, pipeline/serviceNight.ts). */
export const waitStandsOut = (wait: number, longestBefore: number, floorMin: number): boolean =>
  wait > Math.max(floorMin, POOLED_MAX_GAP_RATIO * longestBefore);

/** The pooled evenness test's first clause (CIV-2976 F2): the longest gap is within POOLED_MAX_GAP_RATIO times the mean, or the grace over it. */
export const gapFitsMean = (longest: number, mean: number): boolean =>
  !(longest > Math.max(POOLED_MAX_GAP_RATIO * mean, mean + POOLED_MAX_GAP_GRACE_MINUTES));

/** #813, the second clause: the longest gap is within POOLED_MAX_GAP_TYPICAL_RATIO times the value, or the grace over it. */
export const gapFitsValue = (longest: number, value: number, exact: number = value): boolean =>
  !(longest > Math.max(POOLED_MAX_GAP_TYPICAL_RATIO * exact, value + POOLED_MAX_GAP_GRACE_MINUTES));

/** The pooled evenness test: both clauses. The one copy of it (CIV-2976 F2). */
export const pooledListIsEven = (longest: number, mean: number, value: number, exact: number = value): boolean =>
  gapFitsMean(longest, mean) && gapFitsValue(longest, value, exact);

/**
 * How a caller reads a window of departures: `inWindow` gives the window's departures in order (the end counted),
 * `typical` reads a list's typical gap over [start, end] (`allDay`: the whole-day reader). The pipeline's readers are
 * in pipeline/stopPools.ts.
 */
export interface WindowReaders {
  inWindow(times: readonly number[], start: number, end: number): number[];
  typical(list: number[], start: number, end: number, minDeps: number, allDay: boolean): number | null;
}

/** The average gap between two or more departures in order. */
export const averageGap = (list: readonly number[]): number => (list[list.length - 1] - list[0]) / (list.length - 1);

export interface PooledReading { value: number | null; worstWait: number | null; typical?: number }

/**
 * The headway of a merged departure list inside [start, end]: the typical wait, never better than the mean gap, never
 * worse than the own pattern's reading of the same window, and only when the gaps are even enough. When the evenness
 * guard refuses the list, worstWait is its longest gap (CIV-1072: two 30s three minutes apart read 27, never 15;
 * #813's 165-minute hole reads 165, never 98) and `typical` the value it would have read (#1667). worstWait is null
 * whenever value is set or the list is too short to read.
 *
 * Why each step: a merged list of two patterns alternates by nature, and a mild alternation (DRT 900: 10/14, branches
 * 14/18) falls under typicalOfGaps's 1.5x long-gap threshold, so its median lands on the short gap; the mean is the wait
 * riders see. Pooling can only add departures, so a pooled stop never reads worse than its own pattern there (ttc 41
 * Saturday: every 8 with a few 16-minute gaps read 10 from the mean once five trips outside the window were pooled
 * in). Two 30-minute branches 3 minutes apart are not a 15-minute service: the 27-minute gap is over
 * POOLED_MAX_GAP_RATIO times the mean, so no pooled value is published.
 */
export function pooledReading(read: WindowReaders, times: readonly number[], start: number, end: number, minDeps = 3, allDay = false, own?: readonly number[]): PooledReading {
  const inWindow = collapseBunched(read.inWindow(times, start, end));
  if (inWindow.length < minDeps) return { value: null, worstWait: null };
  const typical = read.typical(inWindow, start, end, minDeps, allDay);
  if (typical == null || inWindow.length < 2) return { value: typical, worstWait: null };
  const mean = averageGap(inWindow);
  let longest = 0;
  for (let i = 1; i < inWindow.length; i++) longest = Math.max(longest, inWindow[i] - inWindow[i - 1]);
  // Never worse than the own pattern's reading of the same window.
  const ownSorted = own ? read.inWindow(own, start, end) : [];
  const ownValue = ownSorted.length >= minDeps ? read.typical(ownSorted, start, end, minDeps, allDay) : null;
  const floored = Math.max(typical, Math.round(mean));
  const value = ownValue != null ? Math.min(floored, ownValue) : floored;
  // Even enough: no gap over POOLED_MAX_GAP_RATIO times the mean (two 30s three minutes apart are not a 15) and,
  // #813, none over POOLED_MAX_GAP_TYPICAL_RATIO times the value itself.
  const exactFloored = Math.max(typical, mean);
  const exactValue = ownValue != null ? Math.min(exactFloored, ownValue) : exactFloored;
  if (!pooledListIsEven(longest, mean, value, exactValue)) return { value: null, worstWait: longest, typical: value };
  return { value, worstWait: null };
}

/**
 * CIV-6918 (Strategy, 2026-12-22): the wait an uneven list's range starts at. It is the reading pooledReading refused, never
 * better than the average gap, so alternating waits (10, 18, 10, 18) don't read as every 10. Where all but one of the waits are
 * shorter than that, one long gap made the average and nobody has the wait: the middle wait stands instead (the shorter of two),
 * a wait that happens. TTC Finch West's waits of 10, 15 and 194 read "every 73–194".
 */
export function rangeLowEnd(typical: number, waits: readonly number[]): number {
  const low = Math.round(typical);
  if (waits.filter(w => w >= low).length > 1) return low;
  return [...waits].sort((a, b) => a - b)[Math.floor((waits.length - 1) / 2)] ?? low;
}

/**
 * CIV-1092 (Atlas-Internal#1686): a combined wait held to the best of its parts alone: adding a route's trips can't make
 * anyone wait longer, so where a merged list reads worse (an uneven list's longest gap against a route's even every 10),
 * the best part's own wait stands (#690's rule for pooled stops, by whole routes). Null parts are ignored; returns the
 * wait and whether a part's wait replaced it.
 */
export function heldToBestPart(combined: number | null, parts: readonly (number | null)[]): { wait: number | null; fromPart: boolean } {
  const best = Math.min(...parts.map(w => w ?? Infinity));
  return best !== Infinity && (combined == null || combined > best) ? { wait: best, fromPart: true } : { wait: combined, fromPart: false };
}

// ---- averageRiderWait: a random rider's average wait ----

/**
 * The parked corridors build's reading (CIV-1092, parked/corridors-v2): the average wait of a rider arriving at random
 * in [start, end), as an even headway (twice the average wait). Read from the start of the period, so a period whose
 * buses all come in one burst does not read as that burst's spacing. When the day's last bus leaves more than two of
 * its own gaps before the period ends, service stops partway and the period has no value. `times` is the whole day's
 * list; null under `minDeps` departures in the period.
 */
export function averageRiderWait(times: readonly number[], start: number, end: number, minDeps = 3): number | null {
  const list = collapseBunched([...new Set(times)].sort((a, b) => a - b));
  if (list.filter(t => t >= start && t < end).length < minDeps) return null;
  const until = Math.min(end, list[list.length - 1]);
  if (until <= start) return null;
  let waited = 0;
  let from = start;
  for (const d of list) {
    if (d <= from) continue;
    const to = Math.min(d, until);
    waited += ((d - from) ** 2 - (d - to) ** 2) / 2;
    from = to;
    if (from >= until) break;
  }
  const value = (2 * waited) / (until - start);
  return end - until > 2 * value ? null : value;
}
