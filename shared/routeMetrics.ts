/**
 * Route-level headline measures for the Live dashboard that are not per-stop: running time against the timetable,
 * service delivered, and which days of the archive are healthy enough to count. Pure functions; scripts/live/live-segment-delay.ts
 * feeds them. The same functions describe this week and last week, so a comparison never mixes two ways of counting.
 */
import { median, percentile } from './segmentDelay.js';
import { weekMonday } from './rules/days.js';
import { LIVE_MIN_HEALTHY_DAYS_PER_WEEK, LIVE_MIN_SAME_TYPE_DAYS, LIVE_WINDOW_DAYS } from './rules/live.js';

/** A day counts only when the archive holds at least this share of the snapshots a normal day has. */
export const HEALTHY_DAY_SHARE = 0.9;
/** A week needs this many healthy days to be compared. */
export const MIN_HEALTHY_DAYS = LIVE_MIN_HEALTHY_DAYS_PER_WEEK;

export interface RunTimeRow {
  date: string;
  directionId: number;
  /** Hour of day (GTFS, can be 24+) the trip is scheduled to leave its first stop. */
  startHour: number;
  /** Timetable: first-stop departure to last-stop arrival, seconds. */
  schedSec: number;
  /** Measured: the vehicle left the first stop to it reached the last stop, seconds. */
  actualSec: number;
}

export interface RunTimeStat {
  n: number;
  scheduledMin: number;
  typicalMin: number;
  /** 1 in 10 trips take longer than this, minutes. */
  p90Min: number;
  /** Typical minus scheduled, minutes (positive = slower than the timetable). */
  overMin: number;
}

const min1 = (sec: number) => Math.round((sec / 60) * 10) / 10;

export function runTimeStat(rows: readonly RunTimeRow[]): RunTimeStat | null {
  if (rows.length === 0) return null;
  const sched = median(rows.map(r => r.schedSec))!;
  const actual = median(rows.map(r => r.actualSec))!;
  return {
    n: rows.length, scheduledMin: min1(sched), typicalMin: min1(actual),
    p90Min: min1(percentile(rows.map(r => r.actualSec), 0.9)!),
    overMin: min1(median(rows.map(r => r.actualSec - r.schedSec))!),
  };
}

export type TripOutcomeKind = 'seen' | 'not_seen' | 'unknown';
export interface TripOutcome { date: string; directionId: number; outcome: TripOutcomeKind }

/**
 * One trip's outcome from its per-stop statuses (shared/segmentTripStatus.ts). Nobody reporting its number is not seen;
 * nobody reporting while the feed was down or unlisted cars ran is unknown; a vehicle that reported but was never on
 * this trip's route (every stop `off_route`) is not seen, for every agency; anything else is seen. With
 * `needsTimedStop` (an agency setting, config/agencies/<slug>.json liveDeliveredNeedsTimedStop, CIV-4235: TTC only) a
 * trip counts as run only when its vehicle passed a timed stop or covered at least half its route (Ryan's pick): a trip
 * number that only sent a few GPS reports is not seen, or unknown where the feed was down along it.
 */
/** CIV-4235 (Ryan's pick): the vehicle was reporting along at least half the trip's stops (timed or not). */
function coversHalfRoute(statuses: readonly string[]): boolean {
  const along = statuses.filter(st => st === 'ran' || st === 'timing_gap').length;
  return statuses.length > 0 && along * 2 >= statuses.length;
}

export function tripOutcomeOf(statuses: readonly string[], opts: { needsTimedStop?: boolean } = {}): TripOutcomeKind {
  if (statuses.every(st => st === 'not_seen')) return 'not_seen';
  if (statuses.every(st => st === 'off_route')) return 'not_seen'; // reported, but never on this trip's route
  if (statuses.every(st => st === 'feed_gap' || st === 'unlisted_cover' || st === 'not_seen')) return 'unknown';
  if (opts.needsTimedStop && !statuses.includes('ran') && !coversHalfRoute(statuses)) return statuses.includes('feed_gap') ? 'unknown' : 'not_seen';
  return 'seen';
}

export interface Delivered {
  seen: number;
  notSeen: number;
  /** Trips we cannot judge (the feed was down or other cars covered the slot): left out of the share, not counted as missed. */
  unknown: number;
  /** seen / (seen + notSeen); null when nothing is known. */
  share: number | null;
}

/** Service delivered: the share of scheduled trips with a vehicle seen under their number, among trips we can judge. */
export function delivered(rows: readonly TripOutcome[]): Delivered {
  let seen = 0, notSeen = 0, unknown = 0;
  for (const r of rows) {
    if (r.outcome === 'seen') seen++; else if (r.outcome === 'not_seen') notSeen++; else unknown++;
  }
  return { seen, notSeen, unknown, share: seen + notSeen ? seen / (seen + notSeen) : null };
}

/** One hour and direction of a week's trips (CIV-5242): seen and not seen, by the hour the trip is scheduled to start. */
export interface DeliveredHourDirection { hour: number; directionId: number; seen: number; notSeen: number }

/** A week's trips by start hour and direction, in hour then direction order; trips that can't be judged are left out. */
export function deliveredByHourDirection(rows: readonly (TripOutcome & { startHour: number })[]): DeliveredHourDirection[] {
  const cells = new Map<string, DeliveredHourDirection>();
  for (const r of rows) {
    if (r.outcome === 'unknown') continue;
    const k = `${r.startHour}|${r.directionId}`;
    const c = cells.get(k) ?? cells.set(k, { hour: r.startHour, directionId: r.directionId, seen: 0, notSeen: 0 }).get(k)!;
    if (r.outcome === 'seen') c.seen++; else c.notSeen++;
  }
  return [...cells.values()].sort((a, b) => a.hour - b.hour || a.directionId - b.directionId);
}

/**
 * Minutes covered per service date for the health rule (CIV-3866): the distinct clock minutes (ts in seconds) holding a
 * snapshot that carries at least one vehicle. A day recorded once a minute and one recorded every 30 seconds both read about
 * 1,440, so a change of recording rate never makes complete days look thin. An empty line (the older fetcher wrote one
 * when the route had no vehicles) and an absent line (`--routes all` leaves it out) are the same. `dateOf` returns null
 * for a snapshot outside the days to judge.
 */
export function snapshotsPerDate(snapshots: ReadonlyArray<{ ts: number; vehicles: number }>, dateOf: (ts: number) => string | null): Map<string, number> {
  const minutes = new Map<string, Set<number>>();
  for (const { ts, vehicles } of snapshots) {
    if (vehicles <= 0) continue;
    const d = dateOf(ts);
    if (!d) continue;
    let set = minutes.get(d);
    if (!set) minutes.set(d, set = new Set());
    set.add(Math.floor(ts / 60));
  }
  return new Map([...minutes].map(([d, set]) => [d, set.size]));
}

export interface DayHealth { date: string; snapshots: number; healthy: boolean }

/** A day is compared with the median of at least this many other days of its own type; with fewer, with every other day. */
export const MIN_SAME_TYPE_DAYS = LIVE_MIN_SAME_TYPE_DAYS;

/**
 * A day is healthy when the archive has at least HEALTHY_DAY_SHARE of the snapshots a typical day of its type has.
 *
 * - `snapshotsByDate` counts snapshots that carry data, the same way for every day whatever the file format (the
 *   caller drops empty lines: a day written with empty lines and one written without must give the same count).
 * - `typeOf` names a day's type: the timetable it ran under (weekday, Saturday, Sunday; a statutory holiday that runs
 *   Sunday service is a Sunday). The typical day for a date is the median of the OTHER days of its type, so a Sunday
 *   is held to Sundays, not weekdays. With fewer than MIN_SAME_TYPE_DAYS other days of its type (none), the median of all
 *   other days is used. A lone day is its own typical day. Without `typeOf` every day has one type.
 */
export function dayHealth(snapshotsByDate: ReadonlyMap<string, number>, typeOf: (date: string) => string = () => 'all'): DayHealth[] {
  const days = [...snapshotsByDate].sort((a, b) => a[0].localeCompare(b[0]));
  return days.map(([date, snapshots]) => {
    const others = days.filter(([d]) => d !== date);
    const sameType = others.filter(([d]) => typeOf(d) === typeOf(date));
    const pool = sameType.length >= MIN_SAME_TYPE_DAYS ? sameType : others;
    const typical = pool.length ? median(pool.map(([, n]) => n))! : snapshots;
    return { date, snapshots, healthy: typical > 0 && snapshots >= HEALTHY_DAY_SHARE * typical };
  });
}

/**
 * The service dates a route's figures can use: dates with a schedule, up to the archive's last service date (#1858: a day
 * the archive has not reached yet, with only its first early cars out, is not a day yet). The window and the weeks both
 * read from this, so every route's weeks end on the same day and the network's weeks stay 7 days (CIV-5181).
 */
export function serviceDatesReached(runDates: Iterable<string>, lastServiceDate: string, hasSchedule: (date: string) => unknown): string[] {
  return [...new Set(runDates)].filter(d => hasSchedule(d) && d <= lastServiceDate).sort();
}

/** The LIVE_WINDOW_DAYS calendar days ending on `lastDay` (YYYY-MM-DD), oldest first (CIV-5181). */
export function weekEndingOn(lastDay: string): string[] {
  return Array.from({ length: LIVE_WINDOW_DAYS }, (_, i) => daysAfter(lastDay, i - (LIVE_WINDOW_DAYS - 1)));
}

/** The date `n` days after `day` (negative: before), both YYYY-MM-DD. */
export const daysAfter = (day: string, n: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * The last two weeks of dates with their healthy days: this week = the 7 calendar days ending on `lastDay` (the last service
 * day the recordings reached, the same for every route), last week = the 7 before. A day a route has no runs is simply
 * missing from its week, never replaced by an older one (CIV-5181), so every route's weeks are the same calendar days.
 */
export function weekSplit(dates: readonly string[], health: readonly DayHealth[], lastDay: string | undefined = [...dates].sort().at(-1)): { thisWeek: string[]; lastWeek: string[]; thisHealthy: string[]; lastHealthy: string[] } {
  const has = new Set(dates);
  const thisDays = lastDay ? weekEndingOn(lastDay) : [];
  const thisWeek = thisDays.filter(d => has.has(d));
  const lastWeek = lastDay ? weekEndingOn(daysAfter(lastDay, -LIVE_WINDOW_DAYS)).filter(d => has.has(d)) : [];
  const ok = new Set(health.filter(h => h.healthy).map(h => h.date));
  return { thisWeek, lastWeek, thisHealthy: thisWeek.filter(d => ok.has(d)), lastHealthy: lastWeek.filter(d => ok.has(d)) };
}

/**
 * CIV-5237 (Ryan, "1": "a week-by-week trend"): the calendar weeks, Monday to Sunday, that lie wholly inside the days recorded, newest
 * first (CIV-6241: one entry a week, and none overlaps another). `recorded` is every service date the recordings hold for the whole agency,
 * so a weekday-only route still has whole weeks. Its first date is left out: a recording starts partway through it. `dates` are the
 * route's own; a week it didn't run in is skipped. A week with none of its dates before it is marked `unproven`: the route may have been first
 * recorded partway through that week (November 23, 2026: 10 routes recorded on the Monday, 221 by the Thursday), or be back from a break.
 * mergeTrend, which has the weeks saved before, tells which (CIV-7855).
 */
export function trendWeekSplit(dates: readonly string[], health: readonly DayHealth[], recorded: Iterable<string>): Array<{ week: string; dates: string[]; healthy: string[]; unproven?: true }> {
  const has = new Set(dates), ok = new Set(health.filter(h => h.healthy).map(h => h.date));
  const whole = new Set([...new Set(recorded)].sort().slice(1));
  return [...new Set([...whole].map(weekMonday))].sort().reverse().flatMap(week => {
    const days = weekEndingOn(daysAfter(week, LIVE_WINDOW_DAYS - 1));
    const own = days.filter(d => has.has(d));
    return days.every(d => whole.has(d)) && own.length ? [{ week, dates: own, healthy: own.filter(d => ok.has(d)), ...(!dates.some(d => d < week) && { unproven: true as const }) }] : [];
  });
}

/** The window's dates that are healthy days: the days every Live section counts, in the window's order. Empty when none is healthy. */
export function goodDates(windowDates: readonly string[], health: readonly DayHealth[]): string[] {
  const ok = new Set(health.filter(h => h.healthy).map(h => h.date));
  return windowDates.filter(d => ok.has(d));
}

/** The rows that belong to a good day. The input is never changed, so per-day tables keep every day. */
export function keepGoodDays<T extends { date: string }>(rows: readonly T[], good: ReadonlySet<string>): T[] {
  return rows.filter(r => good.has(r.date));
}

/** Trips and stop departures over the good days only (CIV-910): the header's trip count and the "Last N service days" line. */
export function goodDayTotals(runs: ReadonlyArray<{ date: string; stops: readonly unknown[] }>, good: ReadonlySet<string>): { runs: number; stopPassages: number } {
  const kept = keepGoodDays(runs, good);
  return { runs: kept.length, stopPassages: kept.reduce((n, r) => n + r.stops.length, 0) };
}

/** The "How this is measured" Limits counts over one set of days: unscheduled trips, mismatched trip numbers, near a limit. */
export interface LimitCounts {
  /** Runs seen under a trip number not on the timetable, runs of another service left out, and timetabled runs kept. */
  noTimetableTrip: number;
  excluded: number;
  kept: number;
  /** Runs off their own timetable slot that fit another slot (reassigned), or were left out (dropped, older runs only); rate = those over the runs plus the left-out ones. */
  reassigned: number;
  dropped: number;
  /** CIV-5312: runs 15+ min off their own trip that fit no other trip, kept on their own trip (not swaps). */
  farOff: number;
  /** CIV-5312: runs that fit another service day's trip, left out as a timetable mismatch (a feed-quality flag). */
  otherDay: number;
  swapRate: number;
  /** Share of trip-start departures within `withinMin` of an on-time limit. */
  nearCutoffShare: number;
}

/**
 * The Limits counts over `days` (CIV-910): the analysis writes them over the whole window and over the good days, and the
 * pages show the good-day ones, so a bad-recording day is left out of these shares as it is of every other figure.
 */
/**
 * What the swap check did with a run 15+ min off its own trip. CIV-5312: 'far_off' fits no other trip and stays on its own;
 * 'other_day' fits a trip of another service day on a date where most runs do (CIV-5409), left out as a timetable
 * mismatch (neither counts as a swap).
 */
export type SwapOutcome = 'reassigned' | 'dropped' | 'far_off' | 'other_day';

export function limitCounts(
  input: {
    leftOut: ReadonlyArray<{ date: string; reason: 'excluded' | 'no_timetable_trip' }>;
    kept: readonly string[];
    swaps: ReadonlyArray<{ date: string; outcome: SwapOutcome }>;
    runs: ReadonlyArray<{ date: string; stops: ReadonlyArray<{ tripStart?: boolean; delaySec: number }> }>;
  },
  days: ReadonlySet<string>,
  limits: { earlyAtOrBelowMin: number; lateAtOrAboveMin: number; withinMin: number },
): LimitCounts {
  const leftOut = input.leftOut.filter(x => days.has(x.date));
  const swaps = input.swaps.filter(x => days.has(x.date));
  const runs = keepGoodDays(input.runs, days);
  const reassigned = swaps.filter(x => x.outcome === 'reassigned').length;
  const dropped = swaps.filter(x => x.outcome === 'dropped').length;
  const farOff = swaps.filter(x => x.outcome === 'far_off').length;
  const otherDay = swaps.filter(x => x.outcome === 'other_day').length;
  const starts = runs.flatMap(r => r.stops.filter(s => s.tripStart).map(s => s.delaySec / 60));
  const near = starts.filter(m => Math.abs(m - limits.earlyAtOrBelowMin) < limits.withinMin || Math.abs(m - limits.lateAtOrAboveMin) < limits.withinMin).length;
  return {
    noTimetableTrip: leftOut.filter(x => x.reason === 'no_timetable_trip').length,
    excluded: leftOut.filter(x => x.reason === 'excluded').length,
    kept: input.kept.filter(d => days.has(d)).length,
    reassigned,
    dropped,
    farOff,
    otherDay,
    // CIV-5312: only runs that fit another trip's slot (or older dropped ones) are swaps; far-off runs ran their own trip.
    swapRate: runs.length + dropped ? (reassigned + dropped) / (runs.length + dropped) : 0,
    nearCutoffShare: starts.length ? near / starts.length : 0,
  };
}
