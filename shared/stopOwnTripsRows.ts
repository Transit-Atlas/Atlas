import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { stretchRowWithoutOwnTrips } from './ownDepartures';
import { ownOvernightTripsAt, readsNightCounts } from './stopOvernightOwn';
import { MIN_SCHEDULE_DEPARTURES } from './rules/frequency';

/** The stop card's own-trips tests for one row at a stop and its siblings (moved from stopRoutes for its size cap). */

/**
 * A stop on the row's line where none of its buses leave, so the stop card lists no destination there:
 * - its trips only arrive (their last stop, arriveOnlyStops; #2271, CIV-4429);
 * - CIV-6774 (Atlas-Internal#2025): the line is drawn through the stop but the row's own buses never come (Texarkana 1 is drawn as one
 *   whole loop for both destinations: stop 124 read "Outbound every 60" where all 11 buses are Inbound). stopOwnDepartures lists
 *   only the stops they leave from, and is counted at every stop of stopOrder. A stop off that list (a pattern folded into the
 *   row, GCRTA 26 past the 26A split) was never counted, so it says nothing there; nor does a row with no counts (older data)
 *   or a stop the row's lone trips serve (stopLoneDepartures, CIV-4537).
 */
export function noRowBusesLeave(p: ShapeProperties, stopId: string): boolean {
  if (p.arriveOnlyStops?.includes(stopId)) return true;
  return p.stopOwnDepartures != null && p.stopOwnDepartures[stopId] == null
    && !p.stopLoneDepartures?.[stopId]?.length && p.stopOrder?.includes(stopId) === true;
}

/** The row's own buses at the stop in the period: 0 where the stop has counts and none in this period; undefined where it has no counts. */
export function ownTripsAtStop(p: ShapeProperties, stopId: string, period: PeriodKey): number | undefined {
  const counts = p.stopOwnDepartures?.[stopId];
  return counts == null ? undefined : counts[period] ?? 0;
}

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
 * CIV-7567: overnight, any such destination with a bus here, since the direction's other rows with no bus are left off: CTA 4 at stop
 * 18241, weekday, listed State & Washington ("every 33 min", none go there then), never the 7 buses to Columbus & Randolph.
 */
export function variantOwnTripsRow(p: ShapeProperties, period: TimePeriod, siblingIds: Set<string>): boolean {
  if (period === 'overnight') return readsNightCounts(p, period) && [...siblingIds].some(id => ownOvernightTripsAt(p, period, id) && !noRowBusesLeave(p, id));
  return period !== 'all' && p.stretchRole === 'variant'
    && !fewOwnTripsAtStop(p, period, siblingIds) && keptByOwnTripsAtStop(p, period as PeriodKey, siblingIds);
}

/**
 * CIV-4832 B (Ryan, 2026-12-09, picked 1: "Stop card rows read their own buses at that stop, with a number only when 3 or
 * more buses come there"): the row's number from its own destination's buses at the stop in the period (stopOwnDepartures,
 * stopOwnPeriodHeadways); undefined where the data has no own count at the stop (older data keeps the route row's figure).
 * The minimum is the settled one (MIN_SCHEDULE_DEPARTURES: "A value needs 3 departures", #571, CIV-321), as Ryan's words say;
 * the route card's CIV-2232 4-trip minimum for waits over an hour is not applied here (not in his pick).
 */
export function stopOwnTripsFigure(p: ShapeProperties, stopId: string, period: TimePeriod): number | null | undefined {
  if (period === 'all' || period === 'overnight') return undefined;
  const counts = p.stopOwnDepartures?.[stopId];
  if (counts == null) return undefined;
  const key = period as PeriodKey;
  const trips = counts[key] ?? 0;
  const hw = p.stopOwnPeriodHeadways?.[stopId]?.[key];
  return trips < MIN_SCHEDULE_DEPARTURES || typeof hw !== 'number' ? null : hw;
}
