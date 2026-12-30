import type { DayType } from './rules/days';
import { dayTripsByLength, wholeRouteShown, type TimetableIndex } from './timetable';

/**
 * CIV-7740: the day's trips that run only part of the route, by the test the listed shorter trips use: under SHORT_TURN_LEN_RATIO of the
 * stops of their direction's longest, a short turn of it and not a branch, where that longest trip shows what the whole route is. Null
 * where the index can't say. `whole`: the trips long enough by that test to run the whole route; a short branch is neither (Kingston 6's 3 stops).
 */
export function partRouteTrips(t: Pick<TimetableIndex, 'routes' | 'trips' | 'tripDirections' | 'shortTurns'>, routeIds: readonly string[], day: DayType): { part: ReadonlySet<number>; whole: ReadonlySet<number> } | null {
  const dirs = t.tripDirections;
  if (!dirs || dirs.length !== t.trips.length || !t.shortTurns) return null;
  const { own, isShort } = dayTripsByLength(t, dirs, routeIds, day), shown = wholeRouteShown(t, dirs, routeIds, day), turns = new Set(t.shortTurns);
  const says = new Map([...new Set(own.map(x => x.dir))].map(dir => { const mine = own.filter(x => x.dir === dir); return [dir, shown(dir, Math.max(...mine.map(x => x.stops)), mine.length)] as const; }));
  return { part: new Set(own.filter(x => isShort(x) && turns.has(x.trip) && says.get(x.dir)).map(x => x.trip)), whole: new Set(own.filter(x => !isShort(x)).map(x => x.trip)) };
}
