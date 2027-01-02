/**
 * The service pattern a route card names for part-time and occasional routes (#720, CIV-1238): "Rush hour
 * only", "Evenings only", "Some days only" or "A few trips a day". Regular all-day routes get no
 * name. A route running on fewer than five weekdays names them instead ("Thu–Fri only", #710),
 * from its published weekdayDays; data without the field keeps "Some days only".
 */
import { PERIOD_KEYS, type PeriodKey } from '../../shared/config';
import { isIrregularService, isLimitedService } from '../../shared/irregularRoutes';
import { modeLabel, ON_DEMAND_MODE } from '../../shared/modes';
import { isOnDemandRoute } from '../../shared/onDemandRoute';
import { routeRunDays, weekdayOnlyLabel } from '../../shared/rules/days';
import { hourlyHeadways } from '../../shared/routeReadingFields';
import type { ShapeProperties } from '../hooks/useIntervalStats';

/** The fixed names above, or a part-week route's days ("Thu–Fri only", #710). */
export type RoutePatternLabel = string;
/** The route card's rush-hour label; area and state pages use it for agencies that only run then (CIV-1814 item 15). */
export const RUSH_HOUR_ONLY: RoutePatternLabel = 'Rush hour only';

const RUSH: ReadonlySet<PeriodKey> = new Set(['amPeak', 'pmPeak']);
const EVENING: ReadonlySet<PeriodKey> = new Set(['evening', 'late', 'overnight']);
/**
 * Rush-hour windows by hour of departure: the 6-9 and 15-19 peaks with an hour either side, since
 * a peak run's first or last trip often falls just outside (SF 8BX's last morning trip at 09:04).
 */
const RUSH_HOURS: ReadonlySet<number> = new Set([5, 6, 7, 8, 9, 10, 14, 15, 16, 17, 18, 19]);
const EVENING_FROM_HOUR = 19;

/** Hours (GTFS, may pass 24) with a reading in any of these directions, or null without hourly data. */
function hoursWithService(directions: readonly ShapeProperties[]): Set<number> | null {
  const hours = new Set<number>();
  let any = false;
  for (const d of directions) {
    const byHour = hourlyHeadways(d);
    if (!byHour) continue;
    any = true;
    for (const [h, v] of Object.entries(byHour)) if (v != null) hours.add(Number(h));
  }
  return any ? hours : null;
}

/** Periods in which any of these directions runs, from their period headways or coverage. */
function periodsWithService(directions: readonly ShapeProperties[]): Set<PeriodKey> {
  const periods = new Set<PeriodKey>();
  for (const d of directions) {
    for (const key of PERIOD_KEYS) {
      if (d.headwayByPeriod?.[key] != null || d.periodCoverageHeadway?.[key] != null) periods.add(key);
    }
  }
  return periods;
}

const within = <T,>(values: Set<T>, allowed: (v: T) => boolean) => values.size > 0 && [...values].every(allowed);

/**
 * CIV-3748 (Strategy, CIV-3842): a direction reads as a few trips a day when its class says irregular, or when its
 * route-day carries the route's own filter figures but this direction has a figure in no period (CTA 169, NJT 313).
 * The class alone stays enough, so no route loses the label; a route-day without the route figures reads as before.
 */
function runsAFewTrips(d: ShapeProperties): boolean {
  if (isIrregularService(d)) return true;
  if (d.routeFilterHeadwayByPeriod == null) return false;
  return !Object.values(d.directionFilterHeadwayByPeriod ?? {}).some(v => typeof v === 'number');
}

export function routePatternLabel(directions: readonly ShapeProperties[]): RoutePatternLabel | null {
  if (directions.length === 0) return null;
  // #710: fewer than five weekdays names them, tier or not (a 3-4 day route keeps its tier).
  // The union over directions, with Saturday and Sunday where it runs then (CIV-6757); a direction with no days, or directions
  // covering the whole week between them, name nothing here.
  const runDays = routeRunDays(directions);
  const days = runDays ? weekdayOnlyLabel(runDays) : null;
  // CIV-8259 (Strategy, 2027-01-02): an on-demand route says so first, as its card gives no wait, and keeps only its days ("On-demand · Tue & Fri only").
  if (directions.every(isOnDemandRoute)) return [modeLabel(ON_DEMAND_MODE), days].filter(Boolean).join(' · ');
  if (days) return days;
  const limited = directions.some(d => isLimitedService(d));
  const irregular = directions.every(runsAFewTrips);
  if (!limited && !irregular) return null;
  if (directions.some(d => d.partialWeekdayServiceByPeriod != null)) return 'Some days only';
  const hours = hoursWithService(directions);
  if (hours && hours.size > 0) {
    if (within(hours, h => RUSH_HOURS.has(h))) return RUSH_HOUR_ONLY;
    if (within(hours, h => h >= EVENING_FROM_HOUR)) return 'Evenings only';
  } else {
    const periods = periodsWithService(directions);
    if (within(periods, p => RUSH.has(p))) return RUSH_HOUR_ONLY;
    if (within(periods, p => EVENING.has(p))) return 'Evenings only';
  }
  return irregular ? 'A few trips a day' : null;
}
