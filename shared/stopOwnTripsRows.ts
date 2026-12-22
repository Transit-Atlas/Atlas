import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { stretchRowWithoutOwnTrips } from './ownDepartures';
import { MIN_SCHEDULE_DEPARTURES } from './rules/frequency';

/** The stop card's own-trips tests for one row at a stop and its siblings (moved from stopRoutes for its size cap). */

/**
 * CIV-5408: a destination whose own buses pass the stop 1 or 2 times in the period. CIV-4832 B gives it no number ("a number only
 * when 3 or more buses come there") but a row that reads its trips and their hours, so its buses never go missing from the card
 * (RIPTA 54 at Canal after Smith, weekday midday: Greystone's 2 trips were on the route's count and on no row).
 */
export function fewOwnTripsAtStop(p: ShapeProperties, period: TimePeriod, siblingIds: Set<string> | undefined): boolean {
  if (!siblingIds || period === 'all' || period === 'overnight' || p.stopOwnDepartures == null) return false;
  const most = Math.max(0, ...[...siblingIds].map(id => p.stopOwnDepartures?.[id]?.[period as PeriodKey] ?? 0));
  return most > 0 && most < MIN_SCHEDULE_DEPARTURES;
}

/**
 * #2121: a row the origin count drops is kept when its own trips pass the stop at least
 * 3 times in the period and the pipeline published its own value there.
 */
export function keptByOwnTripsAtStop(p: ShapeProperties, period: PeriodKey, siblingIds: Set<string>): boolean {
  return p.stopOwnDepartures != null && !stretchRowWithoutOwnTrips(p, period, siblingIds)
    && [...siblingIds].some(id => p.stopOwnPeriodHeadways?.[id]?.[period] != null);
}

/**
 * CIV-6578 (accuracy first, Ryan 2026-12-09): a destination whose own buses pass the stop at least 3 times in the period, with
 * their own value published there, but which reads no service of its own on the route card (a variant pattern): SEPTA 98 at stop
 * 246, weekday midday, has 12 buses toward Norristown Transit Center, all on a variant, and the card listed only Blue Bell.
 * Read after every other feature, and only where its direction has no served row.
 */
export function variantOwnTripsRow(p: ShapeProperties, period: TimePeriod, siblingIds: Set<string>): boolean {
  return period !== 'all' && period !== 'overnight' && p.stretchRole === 'variant'
    && !fewOwnTripsAtStop(p, period, siblingIds) && keptByOwnTripsAtStop(p, period as PeriodKey, siblingIds);
}
