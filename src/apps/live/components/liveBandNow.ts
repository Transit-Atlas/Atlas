import type { DashboardBand } from '../../../../shared/liveDashboard';
import { livePeriodsShown, type PeriodTrips } from '../../../../shared/livePeriods';
import { LIVE_PERIOD_KEYS, type LivePeriodKey } from '../../../../shared/rules/periods';
import { NOW_PERIOD, getNowPeriodForTimezone, useNowPeriod } from '../../../utils/nowPeriod';

/**
 * CIV-1451: the period the Live map and a route's Explore view open on, the map's own (the agency's current period, CIV-1097: no All day).
 * CIV-5478: Live measures all six periods, so Now is the real period, Late and Overnight included, never Evening in their place.
 */
export function liveBandNow(timezone?: string | null, now: Date = new Date()): DashboardBand {
  return getNowPeriodForTimezone(timezone, now);
}

/** The bands Live's Time pickers can list: all six; livePeriodChoices keeps the ones with enough trips. */
export const LIVE_BAND_KEYS: readonly LivePeriodKey[] = LIVE_PERIOD_KEYS;

/**
 * CIV-5478: the periods a Time picker lists: those where the agency (or, on a route's page, the route) has at least
 * MIN_SCHEDULE_DEPARTURES trips; a file without counts keeps the daytime four. The period showing stays listed.
 */
export function livePeriodChoices(trips: PeriodTrips | null | undefined, showing?: DashboardBand): LivePeriodKey[] {
  const shown = livePeriodsShown(trips);
  return LIVE_PERIOD_KEYS.filter(k => shown.includes(k) || k === showing);
}

/** CIV-4422: a Live Time picker's setting, a band or Now. */
export type LiveBandSetting = DashboardBand | typeof NOW_PERIOD;

/** The band a Live Time picker reads: on Now, the real period (liveBandNow), kept current as the clock moves. */
export function useLiveBand(setting: LiveBandSetting, timezone?: string | null): DashboardBand {
  const clock = useNowPeriod(setting === NOW_PERIOD ? NOW_PERIOD : 'all', timezone);
  return setting === NOW_PERIOD ? clock : setting;
}
