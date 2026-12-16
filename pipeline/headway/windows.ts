import { asNextNight, MINUTES_PER_DAY, PERIOD_MINUTES as PERIODS, SPARKLINE_START_HOUR } from '../../shared/config.js';
import { HEADLINE_WINDOWS, NIGHT_MIDPOINT_MIN, STRETCH_NIGHT_START_MIN } from '../../shared/rules/periods.js';
import { typicalOfGaps } from './gaps.js';
import { medianOfSorted } from '../../shared/segmentStats.js';

// The headline windows (midday, PM peak, all day) live in shared/rules/periods.ts (rules audit, move 4).
export { HEADLINE_WINDOWS };

/** A headline value needs at least this many departures in its window. */
export const HEADLINE_MIN_DEPARTURES = 3;

let keepStartUpTrips = false;
/**
 * CIV-1764: runs `read` with the Overnight period's start-up trips kept, as before the rule. Only the main/branch pattern
 * pick uses it: it reads every period's steadiness to choose a night route's main pattern, and the rule was meant to change
 * Overnight figures only, not which pattern is main (it moved 52 figures outside Overnight: TTC 320, STL 26).
 */
export function keepingStartUpTrips<T>(read: () => T): T {
  const before = keepStartUpTrips;
  keepStartUpTrips = true;
  try { return read(); } finally { keepStartUpTrips = before; }
}
/**
 * CIV-1764 (Ryan, 2026-11-24: a service day's own first morning trips are not night service): the Overnight period's
 * departures, empty when none is before the night midpoint (3:30, NIGHT_MIDPOINT_MIN). A direction with nothing from
 * 2:00 to 3:30 doesn't run at night, so its 3:30-6:00 trips are the day's start-up (TTC 25 Steeles at 5:36, 5:48, 5:54
 * and 6:00), and every Overnight reader sees none of them. Any other window, and any direction that runs before 3:30,
 * is unchanged. `sorted` is the window's departures, ascending.
 */
export function withoutStartUpTrips(sorted: number[], start: number, end: number): number[] {
  if (keepStartUpTrips || start !== PERIODS.overnight.start || end !== PERIODS.overnight.end) return sorted;
  return sorted.length > 0 && sorted[0] < NIGHT_MIDPOINT_MIN ? sorted : [];
}

/** CIV-3934: whether a day's own list has a trip of its own before the night midpoint (3:30), CIV-1764's test for running at night. */
export function runsBeforeNightMidpoint(own: readonly number[]): boolean {
  return own.some(t => t < NIGHT_MIDPOINT_MIN - MINUTES_PER_DAY);
}

/**
 * CIV-3934 (#2147; CIV-1384, Ryan 2026-11-10: a night belongs to the service day it starts on): a day's end-stop list
 * for the hour bars and the last trip, with the next morning's departures before 5 AM (the hour bars' first hour,
 * SPARKLINE_START_HOUR) added after the evening as 24:00-28:59, where the bars draw a night. MTA B82 writes its
 * 1:10-4:40 trips on the next day's service, so the weekday bars stopped at 1:40 while Night counted them. The next
 * morning's start-up trips stay out as Overnight leaves them out (CIV-1764, withoutStartUpTrips). The day's own times
 * are kept as they are: its own early trips still count in its day total and still leave its first trip unstated.
 * CIV-4587: a lone trip before 2:00 no longer brings the next morning's start-up trips with it.
 */
export function withNextMorning(own: readonly number[], nextMorning: readonly number[]): number[] {
  const night = [...new Set(nextMorning)]
    .filter(t => t < SPARKLINE_START_HOUR * 60)
    .sort((a, b) => a - b)
    .map(t => t + MINUTES_PER_DAY);
  if (night.length === 0 || night[0] >= NIGHT_MIDPOINT_MIN) return [...own];
  // CIV-4587: an early trip before 2:00 is the night's tail, not night service. With nothing from 2:00 up to 3:30 (on
  // either day's list), the later trips are the next day's start-up (CIV-1764), so only the tail is added.
  const runsAtNight = [...own, ...night].some(t => t >= STRETCH_NIGHT_START_MIN && t < NIGHT_MIDPOINT_MIN);
  return [...own, ...(runsAtNight ? night : night.filter(t => t < STRETCH_NIGHT_START_MIN))];
}

/**
 * The distinct departures inside [start, end], sorted, or null when there are fewer than
 * HEADLINE_MIN_DEPARTURES: the one minimum the rider wait reads at midday, at the PM peak and on
 * the all-day fallback's grading window (#1257).
 */
export function headlineDeparturesInWindow(times: readonly number[], start: number, end: number): number[] | null {
  const t = [...new Set(times)].filter(x => x >= start && x <= end).sort((a, b) => a - b);
  return t.length >= HEADLINE_MIN_DEPARTURES ? t : null;
}

/** Rail's own midday window (09:30 to 14:30); the constant lives in shared/rules/frequency.ts so the Docs page reads it too. */

/**
 * CIV-1958 (#1760): a departure's clock minute, as the timetable prints it (seconds dropped), once times keep their seconds.
 * The yes/no cut-offs (window membership, the 60-minute coverage cap, the 8x boundary ratio, the night and edge-only tests)
 * read clock minutes, so a time a few seconds past the minute never tips one (WMATA D6X's 7:00:38 start is the timetable's
 * 60-minute wait from 6:00); every published number keeps its exact value, rounded up as before.
 */
export const clockMinute = (t: number): number => (clockMinutesOn ? Math.floor(t) : t);
/**
 * Whether departure times carry the timetable's seconds (ATLAS_T2M_SECONDS=1, CIV-1958's measure build). Today t2m drops
 * them, so the only fractional times are interpolated or frequencies.txt times, which every rule reads exactly as before:
 * clockMinute is then the identity and nothing published changes. Tests switch it with setClockMinutes.
 */
let clockMinutesOn = process.env.ATLAS_T2M_SECONDS === '1';
export function setClockMinutes(on: boolean): void { clockMinutesOn = on; }
/** clockMinute for a list. */
export const clockTimes = (times: readonly number[]): number[] => times.map(clockMinute);
/**
 * CIV-1958: one departure per clock minute, the earliest, in order (TTC 501's branch trips leave the shared stop 23
 * seconds apart: one departure, as the timetable prints them). Exact times are kept.
 */
export function oncePerClockMinute(times: readonly number[]): number[] {
  // Most callers pass times already in order: skip the copy and sort then (over a quarter of a feed's processing time,
  // CIV-1069 sweep timeouts). clockMinute never decreases, so a minute's earliest time is the first one seen, exactly
  // as the sorted path below keeps it. Anything out of order or NaN takes the sorted path unchanged.
  let ordered = true;
  for (let i = 1; i < times.length; i++) if (!(times[i - 1] <= times[i])) { ordered = false; break; }
  if (ordered) {
    const kept: number[] = [];
    let lastMinute = NaN;
    for (const t of times) {
      const minute = clockMinute(t);
      if (minute !== lastMinute) { kept.push(t); lastMinute = minute; }
    }
    return kept;
  }
  const byMinute = new Map<number, number>();
  for (const t of [...times].sort((a, b) => a - b)) if (!byMinute.has(clockMinute(t))) byMinute.set(clockMinute(t), t);
  return [...byMinute.values()];
}

/**
 * CIV-6186: oncePerClockMinute of the times (with `fold`, also of their next-night copies, as forCrossMidnightWindow adds
 * them), kept where the clock minute is in the window. One pass with no copies: this is where a feed's processing spent the
 * most time. Times in order only need reading once, because a minute's departures are all in the window or all out of it,
 * and the next-night copies are in order too; anything out of order or NaN takes the same steps as before.
 */
function onceInWindow(times: readonly number[], start: number, end: number, includeEnd: boolean, fold: boolean): number[] {
  const n = times.length;
  let ordered = n === 0 || !Number.isNaN(times[0]);
  for (let i = 1; ordered && i < n; i++) ordered = times[i - 1] <= times[i];
  if (!ordered) {
    return oncePerClockMinute(fold ? [...times, ...asNextNight(times)] : times)
      .filter(t => clockMinute(t) >= start && (includeEnd ? clockMinute(t) <= end : clockMinute(t) < end));
  }
  const kept: number[] = [];
  let lastMinute = NaN;
  let own = 0;
  let next = 0; // the next-night copies, read from the same list; they stop at the first time past midnight
  while (own < n && clockMinute(times[own]) < start) own++;
  for (;;) {
    const nextLeft = fold && next < n && times[next] < MINUTES_PER_DAY;
    if (own >= n && !nextLeft) return kept;
    const t = nextLeft && (own >= n || times[next] + MINUTES_PER_DAY < times[own]) ? times[next++] + MINUTES_PER_DAY : times[own++];
    const minute = clockMinute(t);
    if (minute < start) continue;
    if (includeEnd ? minute > end : minute >= end) return kept;
    if (minute !== lastMinute) { kept.push(t); lastMinute = minute; }
  }
}

/** Every departure once per clock minute, in order, with the next-night copies when the window ends after midnight (#297). */
export function departuresAcrossMidnight(times: readonly number[], windowEnd: number): number[] {
  return onceInWindow(times, -Infinity, Infinity, true, windowEnd > MINUTES_PER_DAY);
}

/** A window's departures between its two ends, both counted, without the next-night copies. */
export function departuresAsWritten(times: readonly number[], start: number, end: number): number[] {
  return withoutStartUpTrips(onceInWindow(times, start, end, true, false), start, end);
}

export function medianHeadwayInWindow(
  departureTimes: readonly number[],
  start: number,
  end: number,
  minDeps = 2,
  typical = false,
  orAverage = false,
): number | null {
  return medianOfDepartures(departuresAsWritten(departureTimes, start, end), minDeps, typical, orAverage);
}

/** medianHeadwayInWindow with the next-night copies counted when the window ends after midnight (#297). */
export function medianHeadwayAcrossMidnight(departureTimes: readonly number[], start: number, end: number, minDeps = 2, typical = false, orAverage = false): number | null {
  return medianOfDepartures(departuresInWindow(departureTimes, start, end, true), minDeps, typical, orAverage);
}

/** The middle gap of a window's departures, already once each and in order (departuresInWindow). */
export function medianOfDepartures(times: readonly number[], minDeps = 2, typical = false, orAverage = false): number | null {
  if (times.length < minDeps) return null;
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  // CIV-4252 (Ryan, 2026-12-06, picked 1): "An hour's figure is the middle gap between that hour's departures, or its
  // average gap if that is longer. Departures in the same minute count as one." Two streams a minute apart (TTC 504
  // westbound Saturday night, gaps 1, 9, 1, 9) read every 5, not every 1.
  if (orAverage) return Math.round(Math.max(medianOfSorted(gaps.sort((a, b) => a - b)), (times[times.length - 1] - times[0]) / gaps.length));
  // `typical` reads alternating gaps honestly (typicalOfGaps, #772): the headline and period
  // values ask for it. Pooled shared-stretch values keep the plain median, which their own
  // evenness guard expects.
  return Math.round(typical ? typicalOfGaps(gaps) : medianOfSorted(gaps.sort((a, b) => a - b)));
}

// GTFS lets a trip past midnight be encoded either way: extended notation (>=24:00, continuing
// the previous day's service_id) or plain 0-23h notation (under a service_id newly active that
// calendar day). Windows that check only raw minute values silently miss the plain-notation
// case entirely -- there's no minute value in [1440, 1800) for a trip written as "02:00" (issue
// #297, confirmed on CTA: real 2-4am Red/Blue Line departures, zero of them extended-notation).
// Supplementing (not replacing) with a +1440-shifted copy of every sub-1440 time lets a
// midnight-crossing window catch a plain-notation trip the same way it already catches an
// extended-notation one, without discarding or double-counting anything already in range --
// day-of-week attribution is untouched, since that's decided by service_id/getActiveServiceIds,
// not by which notation an agency chose for a given trip.
export function forCrossMidnightWindow(departureTimes: number[], windowEnd: number): number[] {
  if (windowEnd <= MINUTES_PER_DAY) return departureTimes;
  return [...departureTimes, ...asNextNight(departureTimes)];
}

/**
 * CIV-1798: a window's departures, folded across midnight (#297), each time once, in order. The one reader of a
 * period's or window's departures. `includeEnd` says whether a departure at exactly `end` counts: the median,
 * steadiness and sparse readers count it (t <= end); coverage, in-hour and stretch readers don't (t < end), so a
 * period's 06:00 trip belongs to the AM peak there (CIV-1746). Each caller keeps the rule it had.
 */
export function departuresInWindow(times: readonly number[], start: number, end: number, includeEnd: boolean): number[] {
  // CIV-1958: membership and one departure per minute by clock minute (clockMinute); exact times are returned.
  return withoutStartUpTrips(onceInWindow(times, start, end, includeEnd, end > MINUTES_PER_DAY), start, end);
}

// headwayByHour used a fixed 90-min-wide window ([h*60, h*60+90]) for every hour, because a
// strict 60-min window can't reliably reach 3 departures on a real 30-min-or-better route (e.g.
// TTC 10 direction 0 at Van Horne: 14:15/14:45/15:15/15:45 -- a strict [14:00,15:00] window only
// catches 2 of those). But applying the wider window to EVERY hour, even ones that already have
// enough departures on their own, blends real adjacent-hour differences together (issue #282 --
// TTC 5 direction 1 has a real AM ramp from ~20min to ~5min service around 6-7am; each hour
// already clears 3 departures within a strict 60 minutes, but the fixed 90-min window pulls the
// tighter 7am trips into 6am's reading, understating how sparse 6am's own service actually was).
export const ADAPTIVE_WINDOW_BASE_MINUTES = 60;
export const ADAPTIVE_WINDOW_MAX_MINUTES = 90;

/**
 * True when the list has a departure in the clock hour starting at `start` ([start, start + 60)),
 * read on the same cross-midnight fold as the hour windows (#297). An hour without one shows no
 * value (CIV-1109, #1214).
 */
export function hasDepartureInClockHour(departureTimes: readonly number[], start: number): boolean {
  const end = start + 60;
  return departuresInWindow(departureTimes, start, end, false).length > 0;
}

/**
 * Like medianHeadwayInWindow, but only widens past a strict `baseMinutes`-wide window when that
 * window doesn't already have enough departures on its own -- rescuing sparse hours (TTC 10
 * above) without blending hours that don't need it (TTC 5 above).
 */
export function adaptiveMedianHeadwayInWindow(
  departureTimes: number[],
  start: number,
  minDeps = 3,
  baseMinutes: number = ADAPTIVE_WINDOW_BASE_MINUTES,
  maxMinutes: number = ADAPTIVE_WINDOW_MAX_MINUTES,
  orAverage = false,
): number | null {
  const narrowEnd = start + baseMinutes;
  const narrow = medianHeadwayAcrossMidnight(departureTimes, start, narrowEnd, minDeps, false, orAverage);
  if (narrow != null) return narrow;
  // CIV-1109 (#1214): an hour with no departure of its own never widens. The wider window only
  // ever borrowed the next hour's trips into it (Madison 80 via Eagle Heights read 12 at 4 PM from
  // its 5:02, 5:17 and 5:26 arrivals; TTC 504 westbound read 3 AM from the 4 AM trips, CIV-1106).
  if (!hasDepartureInClockHour(departureTimes, start)) return null;
  const wideEnd = start + maxMinutes;
  return medianHeadwayAcrossMidnight(departureTimes, start, wideEnd, minDeps, false, orAverage);
}

// A single gap many times larger than the window's typical gap signals a cluster-plus-outlier
// pattern (issue #279 — confirmed case: Halifax route 330, a peak-only commuter express with 9
// trips packed into 6:20-8:05am plus one isolated 2:30pm trip; gaps sorted are
// [5,5,10,10,10,15,20,30,385] -- median is a real 10, but the 385min gap is ~38x that, meaning
// there's no sustained service across the window, just a cluster and a stray trip hours later).
// Median is inherently insensitive to a single extreme value, so it can't catch this on its own.
// 4x is deliberately generous -- legitimately uneven-but-real all-day service (e.g. TTC route 32,
// consistent 5-15min gaps literally all day with no outlier) sits nowhere near this ratio.
export const DOMINANT_GAP_RATIO = 4;

/**
 * Like medianHeadwayInWindow, but returns null instead of a median when one gap dominates the
 * window disproportionately (see DOMINANT_GAP_RATIO above) -- i.e. when the window doesn't
 * actually have sustained service, just a cluster of trips and an outlier. Intended for wide/
 * fallback windows (e.g. a raw all-day window) where a fixed-hours window like midday or PM peak
 * would normally have already screened this out; narrower windows don't need this check.
 */
export function sustainedMedianHeadwayInWindow(
  departureTimes: number[],
  start: number,
  end: number,
  minDeps = 2,
  dominantGapRatio: number = DOMINANT_GAP_RATIO,
  typical = false,
): number | null {
  const times = departuresAsWritten(departureTimes, start, end);
  if (times.length < minDeps) return null;
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  const sorted = [...gaps].sort((a, b) => a - b);
  const median = medianOfSorted(sorted);
  const maxGap = sorted[sorted.length - 1];
  if (median > 0 && maxGap / median > dominantGapRatio) return null;
  // Only ever read over the all-day window (6-22h), so it is a whole-day list (#834).
  return Math.round(typical ? typicalOfGaps(gaps, true) : median);
}

/**
 * The headline value over the named windows: the median headway at midday, else at PM peak, else
 * (unless `allDay` is false) the sustained all-day value. `typical` reads alternating gaps
 * honestly (#772, the headline and pooled terminal values); the plain median is for the
 * checks that only ask whether a window has service. Returns null when no window has one.
 */
export function headlineWindowValue(
  times: number[],
  { typical = false, allDay = true }: { typical?: boolean; allDay?: boolean } = {},
): number | null {
  const { midday, pmPeak, allDay: allDayWindow } = HEADLINE_WINDOWS;
  return medianHeadwayInWindow(times, midday.start, midday.end, HEADLINE_MIN_DEPARTURES, typical)
    ?? medianHeadwayInWindow(times, pmPeak.start, pmPeak.end, HEADLINE_MIN_DEPARTURES, typical)
    ?? (allDay ? sustainedMedianHeadwayInWindow(times, allDayWindow.start, allDayWindow.end, HEADLINE_MIN_DEPARTURES, undefined, typical) : null);
}
