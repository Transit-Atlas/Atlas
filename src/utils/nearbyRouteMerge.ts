/**
 * CIV-3946 (CIV-3534 P13-a): how Nearby routes folds a route's rows into its one line, and the order the lines are
 * listed in. useNearbyRoutes reads each of a route's rows near the user (routeReading's list) and merges them here.
 */
import type { NearbyRoute } from '../hooks/useNearbyRoutes';
import { compareHeadwayThenNumber } from './sortCompare';
import { foldFasterRow } from './fasterRowRule';

/** One row's reading, as routeReading's `list` gives it. */
export interface NearbyRouteReading {
  headway: number | null;
  /** True when the row shows "limited" instead of a cadence (shared rule, #708). */
  limited: boolean;
  /** The filter finds no regular cadence in this period: shown as "Irregular", not a number. */
  noRegular?: boolean;
  /** CIV-7749: noRegular only for a trip or two in the period (routeListDisplay). */
  tripsOnly?: true;
  /** CIV-6775: the card's trips in place of "Irregular" (routeListDisplay). */
  tripsText?: string;
  /** Lower end of a shared-stretch range (display only). */
  sharedHeadway?: number;
  /** CIV-2909 / CIV-2967: how the range is read (routeListDisplay's flags, routeListBadgeLabel). */
  wideRange?: true;
  /** #1292: the card's late-start or early-end words when they explain the value (routeReading's list). */
  edgeText?: string;
  /** CIV-6903: edgeText's clock times Atlas worked out, marked "about". */
  estimated?: readonly number[];
  /** CIV-1447: the number the dot is coloured by, where slower than `headway`. */
  colorHeadway?: number;
}

/** The stop the row was found at. */
export interface NearbyRouteStop {
  stopName: string;
  distanceMeters: number;
}

/**
 * The route's line after one more of its rows: the most frequent row gives the number and everything read with it
 * (shared range, edge words, dot colour); on a tie the row already there stays. "Limited" and "Irregular" hold only
 * while no row has a number. The nearest stop is kept.
 */
export function mergeNearbyRouteReading(existing: NearbyRoute, reading: NearbyRouteReading, stop: NearbyRouteStop): NearbyRoute {
  const next: NearbyRoute = { ...existing };
  const { takesReading, holdsWords } = foldFasterRow(next.headway, reading.headway, headway => headway != null);
  if (takesReading) {
    next.headway = reading.headway;
    next.sharedHeadway = reading.sharedHeadway;
    next.wideRange = reading.wideRange;
    next.edgeText = reading.edgeText;
    next.estimated = reading.estimated;
    next.colorHeadway = reading.colorHeadway;
  }
  const otherWords = [next, reading].some(r => r.limited || (r.noRegular && !r.tripsOnly));
  next.tripsOnly = holdsWords && !otherWords && (next.tripsOnly || reading.tripsOnly) ? true : undefined;
  next.limited = holdsWords && (next.limited || reading.limited);
  next.noRegular = holdsWords && (next.noRegular === true || reading.noRegular === true);
  next.tripsText = holdsWords && next.tripsText === reading.tripsText ? next.tripsText : undefined;
  // CIV-7749: a route listed for a trip or two names the nearest stop one of them leaves from, not one they never come to.
  const firstWithTrip = reading.tripsOnly && existing.headway == null && !existing.limited && !existing.noRegular;
  if (firstWithTrip || stop.distanceMeters < next.distanceMeters) {
    next.distanceMeters = stop.distanceMeters;
    next.nearestStopName = stop.stopName;
  }
  return next;
}

/** The list's order: most frequent first, then by route number (compareHeadwayThenNumber). */
export function sortNearbyRoutes(rows: readonly NearbyRoute[]): NearbyRoute[] {
  return [...rows].sort((a, b) => compareHeadwayThenNumber(
    { headway: a.headway, shortName: a.routeShortName, longName: a.routeLongName },
    { headway: b.headway, shortName: b.routeShortName, longName: b.routeLongName },
  ));
}
