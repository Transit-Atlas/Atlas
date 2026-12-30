/**
 * The stop card's "Nearby routes" rule (CIV-3338, Ryan 2026-11-30: "Should it be within 400 metres *and* currently
 * operating?", then picked "1"): only routes at a stop within NEARBY_ROUTES_METERS (200 m: "from Union Station I wouldn't say
 * the 504 or 501 are nearby"), only routes that run in the period picked on the map, most frequent first, all of them
 * ("And no need for a "show more" button"), at most NEARBY_ROUTES_MAX (5: "Feel like 10 is too many", then "5 I think").
 */
import { NEARBY_ROUTES_MAX, NEARBY_ROUTES_METERS } from '../../shared/connections';
import type { ShapeProperties, TimePeriod } from '../../shared/cardTypes';
import { isHourInPeriod, type PeriodKey } from '../../shared/rules/periods';
import type { DayType } from '../../shared/dayTypes';
import { hasTripInPeriod } from '../../shared/routeRuns';
import { noTripsInPeriod } from '../../shared/stopRoutePeriods';
import { noRowBusesLeave } from '../../shared/stopOwnTripsRows';
import { compareHeadwayThenNumber, compareNullableAscending } from './sortCompare';

export interface NearbyRuleEntry {
  routeShortName: string;
  routeLongName: string;
  headway: number | null;
  /** The low end of the range the row shows ("every 5–10 min"), set only when the row shows a range (routeListDisplay). */
  sharedHeadway?: number;
  /** Runs in the period but with no regular number (the list's "limited" or "irregular" words). */
  limited?: boolean;
  noRegular?: boolean;
  /** "Irregular" only because it has a trip or two in the period (CIV-7749): listed last, so it takes no other route's place. */
  tripsOnly?: true;
  distanceMeters: number;
}

/** A route runs in the period when its list reading has a number, or its "limited" / "irregular" words. */
export function runsInPeriod(entry: Pick<NearbyRuleEntry, 'headway' | 'limited' | 'noRegular'>): boolean {
  return entry.headway != null || entry.limited === true || entry.noRegular === true;
}

/** Whether a row's own count at the stop, or its trips that run alone, show one leaving there in the period. */
function countShowsLeaving(row: ShapeProperties, stopId: string, period: PeriodKey): boolean {
  return row.stopLoneDepartures?.[stopId]?.some(m => isHourInPeriod(Math.floor(m / 60), period)) === true
    || (!noRowBusesLeave(row, stopId) && !endsAt(row, stopId) && (row.stopOwnDepartures?.[stopId]?.[period] ?? 0) > 0);
}

/** Whether a row's trips end at the stop. */
function endsAt(row: ShapeProperties, stopId: string): boolean {
  return row.arriveOnlyStops?.includes(stopId) === true || (row.stopOrder?.at(-1) === stopId && row.stopOrder[0] !== stopId);
}

/**
 * Whether one of the route's trips can be boarded at a stop in the period: the stop's own mark, made from the timetable, says one comes, and a
 * count at the stop shows one leaving. Neither is enough alone. With no trip marked, none comes (Akron 61 at W. Market & Miller, weekday
 * 3-7 PM: only the other direction runs then); a marked one may only end there (Burlington 48 at stop 658), so a mark with no count behind
 * it lists nothing, as before CIV-7749. With no mark (older data), a row with no count at the stop goes by its own trips.
 */
function leavesFrom(stop: NearStop, rows: readonly ShapeProperties[], day: DayType, period: PeriodKey): boolean {
  const none = noTripsInPeriod([stop.periodBits], day, period);
  if (none === true) return false;
  if (rows.some(row => countShowsLeaving(row, stop.stopId, period))) return true;
  return none === null && rows.some(row => !endsAt(row, stop.stopId) && !noRowBusesLeave(row, stop.stopId) && row.stopOwnDepartures?.[stop.stopId] == null
    && (row.stopOwnDepartures != null || row.stopLoneDepartures == null) && hasTripInPeriod([row], period));
}

/** One of a route's stops near the person. `periodBits` is the stop point's own mark for that route (shared/stopRoutePeriods.ts), when it has one. */
export interface NearStop { stopId: string; routeId: string; distanceMeters: number; periodBits?: number }

/** The stop point's mark for one of its routes, from its two parallel lists. */
export function periodBitsFor(point: { routeIds?: readonly string[]; routePeriodBits?: unknown }, routeId: string): number | undefined {
  const bits: unknown = Array.isArray(point.routePeriodBits) ? point.routePeriodBits[point.routeIds?.indexOf(routeId) ?? -1] : undefined;
  return typeof bits === 'number' ? bits : undefined;
}

/**
 * CIV-7749 (Strategy, December 28, 2026): a route listed only because it has a trip or two in the period is nearby where one of them leaves,
 * not where they only end or never come. `stops` are the route's stops near the person; those past NEARBY_ROUTES_METERS don't count.
 */
export function nearbyReading<T extends { noRegular?: boolean; tripsOnly?: true }>(
  reading: T, rows: readonly ShapeProperties[], stops: readonly NearStop[], day: DayType, period: TimePeriod,
): T {
  if (!reading.tripsOnly || period === 'all') return reading;
  const leaves = stops.some(s => s.distanceMeters <= NEARBY_ROUTES_METERS && leavesFrom(s, rows.filter(row => row.routeId === s.routeId), day, period));
  return leaves ? reading : { ...reading, noRegular: false, tripsOnly: undefined };
}

/**
 * The rule: within NEARBY_ROUTES_METERS, running in the period, most frequent first. Rows rank by the map's grade (the row's
 * number, the filter's reading). Where two grades tie, a row showing a range ranks by its faster end, so "every 5–10 min"
 * sits above "every 10 min" (CIV-3338: TTC 504 below 114 read wrong); then route number, as every route list. A route with only
 * a trip or two comes after them all, and is left out where `cardGivesWait` says the stop card has a wait for it (CIV-7749). The first
 * NEARBY_ROUTES_MAX are kept.
 */
export function applyNearbyRoutesRule<T extends NearbyRuleEntry>(entries: readonly T[], cardGivesWait: (entry: T) => boolean = () => false): T[] {
  let kept = 0;
  return entries
    .filter(e => e.distanceMeters <= NEARBY_ROUTES_METERS && runsInPeriod(e))
    .sort((a, b) => Number(a.tripsOnly ?? false) - Number(b.tripsOnly ?? false)
      || compareNullableAscending(a.headway, b.headway)
      || compareNullableAscending(a.sharedHeadway ?? a.headway, b.sharedHeadway ?? b.headway)
      || compareHeadwayThenNumber(
        { headway: a.headway, shortName: a.routeShortName, longName: a.routeLongName },
        { headway: b.headway, shortName: b.routeShortName, longName: b.routeLongName },
      ))
    // Asked only for a route about to be listed: it draws that stop's card.
    .filter(e => kept < NEARBY_ROUTES_MAX && !(e.tripsOnly && cardGivesWait(e)) && ++kept)
    .slice(0, NEARBY_ROUTES_MAX);
}
