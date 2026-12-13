import type { DashboardBand } from '../../../../shared/liveDashboard';
import { NOW_PERIOD, getNowPeriodForTimezone, periodWithin, useNowPeriodWithin } from '../../../utils/nowPeriod';
import { PERIOD_BANDS_ONLY } from './sections/figures';

/**
 * CIV-1451: the period the Live map and a route's Explore view open on, the map's own (the agency's current period, CIV-1097: no All day). Live
 * measures AM peak to Evening only, so Late and Overnight open on Evening, the last period it has.
 */
export function liveBandNow(timezone?: string | null, now: Date = new Date()): DashboardBand {
  return periodWithin(getNowPeriodForTimezone(timezone, now), BANDS, LIVE_LAST_BAND);
}

/** The bands Live's Time pickers list, and the one Late and Overnight read as. */
export const LIVE_BAND_KEYS = PERIOD_BANDS_ONLY.map(([k]) => k);
const BANDS: readonly DashboardBand[] = LIVE_BAND_KEYS;
const LIVE_LAST_BAND: DashboardBand = 'evening';

/** CIV-4422: a Live Time picker's setting, a band or Now. */
export type LiveBandSetting = DashboardBand | typeof NOW_PERIOD;

/** The band a Live Time picker reads: on Now, liveBandNow's band, kept current as the clock moves. */
export function useLiveBand(setting: LiveBandSetting, timezone?: string | null): DashboardBand {
  return useNowPeriodWithin(setting, BANDS, LIVE_LAST_BAND, timezone);
}
