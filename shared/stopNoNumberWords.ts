import type { ShapeProperties } from './cardTypes';
import type { PeriodKey } from './config';
import type { DayType } from './dayTypes';
import { noNumberRowLabel } from './noticeCopy';
import { nightEdgeAt, nightTripsAt } from './stopOvernightOwn';
import { totalDepartures } from './combinedService';
import { countLeavesOneOut, routeLeavesIn, type LeavingByAgency } from './leavingHours';
import { keptRowWords, loneTripWords, tripsByHourWords } from './keptRowWords';
import { isHourInPeriod, MINUTES_PER_DAY } from './rules/periods';
import { ownTripsAtStop } from './stopOwnTripsRows';
import { stopPeriodEdge } from './stopEdgeWords';

/** The words of a stop card's row with no number (moved from stopRoutes for its size cap). */

/**
 * The words of a row with no number at the card's stops, from its own trips there and its lone trips.
 * CIV-7055 (Atlas-Internal study civ-7045): on a row with lone trips there, no count of its own and a path that misses the stop, every
 * other count holds the lone trips already: its trips by hour, counted elsewhere on the route (Portland 2 at Riverside St + Hannaford,
 * Saturday 3-7 PM: 4 + 2 read "6 trips" where 2 leave), and the stop's own edge (Collier 24 at Basik & US 41, weekday midday: 1 + 1). So
 * they are never added to one: the larger of the edge and the lone trips is the count.
 */
export function noNumberWords(p: ShapeProperties, stopId: string, period: PeriodKey, siblingIds: ReadonlySet<string>, lone: readonly number[], published: ShapeProperties = p): string {
  const word = noNumberRowLabel({ nightView: false }), night = period === 'overnight' ? nightEdgeAt(p, stopId) : undefined;
  // Not this day's list's, so none of its times are theirs; the count holds any lone trips.
  if (night) return keptRowWords(p, period, word, night, []);
  const edge = stopPeriodEdge(p, stopId, period);
  const ids = [...siblingIds];
  // A trip a feed writes in clock time after midnight (0:46) is in the late part's last hours (24:46).
  const times = lone.map(mins => (period === 'late' && mins < 6 * 60 ? mins + MINUTES_PER_DAY : mins));
  const here = times.filter(mins => isHourInPeriod(Math.floor(mins / 60), period)).length;
  // A stop on the row's own path has its usual buses too, counted there or, on older data, not at all: the lone trips still add.
  // CIV-7591: `published`, since the count of buses that leave is no sign of that path (CCTA 3167 at 806021: 2 buses read "4 trips").
  if (!here || ids.some(id => published.stopOwnDepartures?.[id] != null || p.stopOrder?.includes(id))) {
    return keptRowWords(p, period, word, edge, lone, ownTripsAtStop(p, stopId, period), p.stopLoneInOwn?.[stopId]);
  }
  return edge && edge[2] > here ? keptRowWords(p, period, word, edge, lone, undefined, lone) : loneTripWords(times, period, word);
}

/** The words of a destination listed overnight in place of one none of whose buses come (CIV-7567): "7 trips from 5–6 AM". */
export function inPlaceWords(p: ShapeProperties, stopId: string, siblingIds: ReadonlySet<string>, lone: readonly number[], saved: LeavingByAgency[string] | undefined, published: ShapeProperties): string {
  const period = 'overnight', inOwn = p.stopLoneInOwn?.[stopId] ?? [], day = p.day as DayType;
  // Its count leaves out a bus the timetable has (CIV-7449).
  if (p.routeId && countLeavesOneOut(saved?.hours, [p.routeId], siblingIds, day, period)) return noNumberRowLabel({ nightView: false });
  if (nightEdgeAt(p, stopId)) return noNumberWords(p, stopId, period, siblingIds, lone, published);
  // An hour holds two mornings' buses: adding them up would say more than come on either, and the day's own list has the wrong ones.
  if (nightTripsAt(p, period, stopId) === null) return noNumberRowLabel({ nightView: false });
  const uncounted = lone.filter(mins => isHourInPeriod(Math.floor(mins / 60), period) && !inOwn.includes(mins)).length;
  const hours = saved?.hours && p.routeId ? routeLeavesIn(saved.hours, [p.routeId], [...siblingIds], saved.stationOf, day, period) : null;
  const trips = (ownTripsAtStop(p, stopId, period) ?? 0) + uncounted, word = noNumberRowLabel({ nightView: false });
  const words = totalDepartures(Object.values(hours ?? {})) === trips ? word : noNumberWords(p, stopId, period, siblingIds, lone, published);
  return words === word ? tripsByHourWords(hours ?? {}, period, word, trips) : words;
}
