/**
 * The stop card's "Nearby routes" rule (CIV-3338, Ryan 2026-11-30: "Should it be within 400 metres *and* currently
 * operating?", then picked "1"): only routes at a stop within NEARBY_ROUTES_METERS (200 m: "from Union Station I wouldn't say
 * the 504 or 501 are nearby"), only routes that run in the period picked on the map, most frequent first, all of them
 * ("And no need for a "show more" button"), at most NEARBY_ROUTES_MAX (5: "Feel like 10 is too many", then "5 I think").
 */
import { NEARBY_ROUTES_MAX, NEARBY_ROUTES_METERS } from '../../shared/connections';
import type { ShapeProperties, TimePeriod } from '../../shared/cardTypes';
import { isHourInPeriod, type PeriodKey } from '../../shared/rules/periods';
import { hasTripInPeriod } from '../../shared/routeRuns';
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

/**
 * Whether one of a row's trips can be boarded at a stop in the period, by the row's own count there and its trips that run alone. A row
 * with no counts by stop (Burlington 48) has only those trips to go by: they list every stop but the one each trip ends at.
 */
function rowLeavesInPeriod(row: ShapeProperties, stopId: string, period: PeriodKey): boolean {
  if (row.stopLoneDepartures?.[stopId]?.some(m => isHourInPeriod(Math.floor(m / 60), period))) return true;
  if (noRowBusesLeave(row, stopId)) return false;
  if (row.stopOwnDepartures == null && row.stopLoneDepartures != null) return false;
  if (row.stopOrder?.at(-1) === stopId && row.stopOrder[0] !== stopId) return false;
  const own = row.stopOwnDepartures?.[stopId];
  return own ? (own[period] ?? 0) > 0 : hasTripInPeriod([row], period);
}

/**
 * CIV-7749 (Strategy, December 28, 2026): a route listed only because it has a trip or two in the period is nearby where one of them leaves,
 * not where they only end. `stops` are the route's stops near the person; those past NEARBY_ROUTES_METERS don't count.
 */
export function nearbyReading<T extends { noRegular?: boolean; tripsOnly?: true }>(
  reading: T, rows: readonly ShapeProperties[], stops: ReadonlyArray<{ stopId: string; distanceMeters: number }>, period: TimePeriod,
): T {
  if (!reading.tripsOnly || period === 'all') return reading;
  const leaves = stops.some(s => s.distanceMeters <= NEARBY_ROUTES_METERS && rows.some(row => rowLeavesInPeriod(row, s.stopId, period)));
  return leaves ? reading : { ...reading, noRegular: false, tripsOnly: undefined };
}

/**
 * The rule: within NEARBY_ROUTES_METERS, running in the period, most frequent first. Rows rank by the map's grade (the row's
 * number, the filter's reading). Where two grades tie, a row showing a range ranks by its faster end, so "every 5–10 min"
 * sits above "every 10 min" (CIV-3338: TTC 504 below 114 read wrong); then route number, as every route list. A route with only
 * a trip or two comes after them all (CIV-7749). The first
 * NEARBY_ROUTES_MAX are kept.
 */
export function applyNearbyRoutesRule<T extends NearbyRuleEntry>(entries: readonly T[]): T[] {
  return entries
    .filter(e => e.distanceMeters <= NEARBY_ROUTES_METERS && runsInPeriod(e))
    .sort((a, b) => Number(a.tripsOnly ?? false) - Number(b.tripsOnly ?? false)
      || compareNullableAscending(a.headway, b.headway)
      || compareNullableAscending(a.sharedHeadway ?? a.headway, b.sharedHeadway ?? b.headway)
      || compareHeadwayThenNumber(
        { headway: a.headway, shortName: a.routeShortName, longName: a.routeLongName },
        { headway: b.headway, shortName: b.routeShortName, longName: b.routeLongName },
      ))
    .slice(0, NEARBY_ROUTES_MAX);
}
