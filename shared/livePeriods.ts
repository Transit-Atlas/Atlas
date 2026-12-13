/**
 * CIV-5478 (DECISIONS 2026-12, Atlas-Internal c5ec589): which of Live's six periods show. Live measures Late (11 PM-2 AM)
 * and Overnight (2-6 AM) too, and a period shows only where the agency has at least MIN_SCHEDULE_DEPARTURES trips in it.
 * The analysis writes each route's scheduled trips per period and service date (`periodTrips`); the app, Studio and the MCP
 * read them here. A file from before CIV-5478 has no counts and keeps the old list, the four daytime periods.
 */
import { DAYTIME_PERIOD_KEYS, LIVE_PERIOD_KEYS, type DaytimePeriodKey, type LivePeriodKey } from './rules/periods.js';
import { MIN_SCHEDULE_DEPARTURES } from './rules/frequency.js';
import { bandForHour } from './segmentStats.js';

/** The periods files from before CIV-5237 / CIV-5478 lack: Late and Overnight. */
export type NightPeriodKey = Exclude<LivePeriodKey, DaytimePeriodKey>;
/** A per-period record: the daytime four in every file, Late and Overnight only in files from CIV-5478 on. */
export type PeriodRecord<T> = Record<DaytimePeriodKey, T> & Partial<Record<NightPeriodKey, T>>;

/** Per period, the trips the timetable schedules to start in it on each service date (dates with none are left out). */
export type PeriodTripsByDay = Partial<Record<LivePeriodKey, Record<string, number>>>;

/** Per period, the trips on the period's busiest service date, summed over the routes given. */
export type PeriodTrips = Partial<Record<LivePeriodKey, number>>;

/** The periods a file from before CIV-5478 (no trip counts) shows: the four daytime periods, as Live did. */
const LEGACY_SHOWN: readonly LivePeriodKey[] = DAYTIME_PERIOD_KEYS;

/** Each scheduled trip's start, by its service date and local start hour, counted per period and date. */
export function periodTripsByDay(trips: Iterable<{ date: string; startHour: number }>, dates?: ReadonlySet<string>): PeriodTripsByDay {
  const out: PeriodTripsByDay = {};
  for (const t of trips) {
    if (dates && !dates.has(t.date)) continue;
    const byDate = out[bandForHour(t.startHour)] ??= {};
    byDate[t.date] = (byDate[t.date] ?? 0) + 1;
  }
  return out;
}

/**
 * The agency's trips per period on that period's busiest service date, adding the routes' trips date by date. Null when any
 * route's file has no counts (it predates CIV-5478), so the caller keeps the old behaviour.
 */
export function busiestDayTrips(files: ReadonlyArray<PeriodTripsByDay | null | undefined>): PeriodTrips | null {
  if (!files.length || files.some(f => !f)) return null;
  const out: PeriodTrips = {};
  for (const k of LIVE_PERIOD_KEYS) {
    const byDate = new Map<string, number>();
    for (const f of files) for (const [date, n] of Object.entries(f![k] ?? {})) byDate.set(date, (byDate.get(date) ?? 0) + n);
    out[k] = Math.max(0, ...byDate.values());
  }
  return out;
}

/** Whether a period shows: at least MIN_SCHEDULE_DEPARTURES trips; with no counts (an older file), the daytime four only. */
export function livePeriodShown(trips: PeriodTrips | null | undefined, period: LivePeriodKey): boolean {
  return trips ? (trips[period] ?? 0) >= MIN_SCHEDULE_DEPARTURES : LEGACY_SHOWN.includes(period);
}

/** The periods that show, in Live's order (LIVE_PERIOD_KEYS). */
export function livePeriodsShown(trips: PeriodTrips | null | undefined): LivePeriodKey[] {
  return LIVE_PERIOD_KEYS.filter(k => livePeriodShown(trips, k));
}
