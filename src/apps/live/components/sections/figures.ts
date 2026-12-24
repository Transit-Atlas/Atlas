import { LIVE_DAYS, type DashboardBand, type DayKind, type LiveV3 } from '../../../../../shared/liveDashboard';
import { ALL_DAYS_LABEL } from '../../../../../shared/noticeCopy';
import { minutesText } from '../../../../../shared/liveFormat';
import { PERIOD_LABELS } from '../../../../../shared/config';
import { LIVE_PERIOD_KEYS } from '../../../../../shared/rules/periods';
import { PERIOD_IN_SENTENCE } from '../../../../../shared/periodWords';
import { busiestDayTrips, livePeriodShown } from '../../../../../shared/livePeriods';

/** A minutes value ("3.2 min", "−0.4 min"), also used as the axis value: the shared minutes format. */
export const mins = minutesText;

/**
 * The route's direction ids in numeric order, narrowed to one direction when `dir` is set. The one direction list every Live surface uses.
 * A `dir` the route does not have (a link edited by hand, `dir=7` on a two-direction route) reads as no pick, so every section shows both
 * directions instead of none; the Full report also clears such a `dir` from its link (useLiveExploreData).
 */
export const dirsOf = (v3: LiveV3, dir: number | null) => {
  const all = Object.keys(v3.directionLabels).map(Number).sort((a, b) => a - b);
  return dir == null || !all.includes(dir) ? all : [dir];
};

/**
 * Live's six periods with the map's names (CIV-5478: Late and Overnight too). There is no All day (CIV-1097, CIV-1451). Lists
 * that show them keep only the periods with enough trips (shared/livePeriods.ts).
 */
export const PERIOD_BANDS_ONLY: [Exclude<DashboardBand, 'all'>, string][] = LIVE_PERIOD_KEYS.map(k => [k, PERIOD_LABELS[k]]);

/** CIV-5478: the periods a route's by-time-of-day lists show: those with enough of the route's trips (the daytime four for an older file). */
export const periodBandsShown = (v3: Pick<LiveV3, 'periodTrips'>) => {
  const trips = busiestDayTrips([v3.periodTrips]);
  return PERIOD_BANDS_ONLY.filter(([k]) => livePeriodShown(trips, k));
};

/** A time of day in a sentence ("across the day", "in the AM peak"). */
export const BAND_WORDS: Record<DashboardBand, string> = PERIOD_IN_SENTENCE;

/** The kinds of day, "All days" first, then the map's own days (CIV-6367: Weekday, Saturday, Sunday, never a weekend). */
export const DAYS: [DayKind, string][] = LIVE_DAYS.map(k => [k, k === 'all' ? ALL_DAYS_LABEL : k]);
