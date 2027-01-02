/** What a stop card row reads of its own buses at one stop: how many, the wait they give, and their first and last times. */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { MIN_SCHEDULE_DEPARTURES } from './rules/frequency';
import { stopPeriodEdge } from './stopEdgeWords';
import { ownTripsAtStop } from './stopOwnTripsRows';
import type { OwnRead } from './stopThreeTrips';

/**
 * CIV-4832 B (Ryan, 2026-12-09, picked 1: "Stop card rows read their own buses at that stop, with a number only when 3 or
 * more buses come there"): the row's number from its own destination's buses at the stop in the period (stopOwnDepartures,
 * stopOwnPeriodHeadways); undefined where the data has no own count at the stop (older data keeps the route row's figure).
 * The minimum is the settled one (MIN_SCHEDULE_DEPARTURES: "A value needs 3 departures", #571, CIV-321), as Ryan's words say;
 * CIV-6924 (Ryan, 2026-12-26, picked 1): a row left with a wait over an hour from only 3 buses says its trips instead (stopThreeTrips.ts).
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

/** Those buses with the wait and times they give (CIV-6924); undefined where the stop has no counts. */
export function ownReadAt(p: ShapeProperties, stopId: string, period: TimePeriod): OwnRead | undefined {
  const figure = stopOwnTripsFigure(p, stopId, period);
  return figure === undefined ? undefined : { buses: ownTripsAtStop(p, stopId, period as PeriodKey) ?? 0, figure, edge: stopPeriodEdge(p, stopId, period as PeriodKey), hours: p.stopThreeBusHours?.[stopId]?.[period as PeriodKey] };
}
