/** CIV-7530: the timetable's trips and stop times people can board. */
import type { DayType } from './rules/days';
import { DAY_BIT, tripsOfRoutes, visitsOf, type TimetableIndex, type Visit } from './timetable';
import { noPickupOf } from './timetablePairs';

/** CIV-7530: each trip of the routes that day with a direction: where it starts and ends in time, and its sign. A trip nobody can board at its first stop is left out. */
export function boardableTripsOf(t: Pick<TimetableIndex, 'routes' | 'trips' | 'tripDirections' | 'headsigns' | 'noPickup'>, routeIds: Iterable<string>, day: DayType): Array<{ trip: number; direction: number; start: number; end: number | null; toward: string | null }> | null {
  const dirs = t.tripDirections;
  if (!dirs || dirs.length !== t.trips.length) return null;
  const closed = noPickupOf(t);
  return tripsOfRoutes(t, routeIds, day).filter(i => !closed?.get(i)?.has(0)).map(i => ({ trip: i, direction: dirs[i], start: t.trips[i][4] as number, end: t.trips[i][5] ?? null, toward: t.trips[i][1] >= 0 ? t.headsigns[t.trips[i][1]] : null }));
}

/** CIV-7530: every time people can board one of the routes' trips at a place that day: each of a trip's calls there, as a loop can call twice (departuresFrom gives its first). */
export function boardingsAt(index: TimetableIndex, visits: readonly number[] | undefined, day: DayType, routeIds: ReadonlySet<string>): Array<{ trip: number; at: number; direction?: number }> {
  const closed = noPickupOf(index);
  return [...visitsOf(visits)].filter(v => { const t = index.trips[v.trip]; return t && (t[2] & DAY_BIT[day]) !== 0 && v.pos < t[3] - 1 && routeIds.has(index.routes[t[0]]?.[0] ?? '') && !closed?.get(v.trip)?.has(v.pos); })
    .map(v => ({ trip: v.trip, at: v.dep, ...(index.tripDirections ? { direction: index.tripDirections[v.trip] } : {}) }));
}

/** CIV-7530: whether a trip has a stop that only lets people off. */
export const dropsOffOnly = (index: Pick<TimetableIndex, 'noPickup'>, trip: number): boolean => noPickupOf(index)?.has(trip) ?? false;

/** CIV-7530: each trip of the routes that day at a place, by its first call there, boardable or not. */
export function firstCallsAt(index: TimetableIndex, visits: readonly number[], day: DayType, routeIds: ReadonlySet<string>): Array<{ trip: number; pos: number; arr: number; dep: number; direction?: number }> {
  const first = new Map<number, Visit>();
  for (const v of visitsOf(visits)) {
    const t = index.trips[v.trip];
    if (t && (t[2] & DAY_BIT[day]) !== 0 && routeIds.has(index.routes[t[0]]?.[0] ?? '') && !((first.get(v.trip)?.pos ?? Infinity) <= v.pos)) first.set(v.trip, v);
  }
  return [...first.values()].map(v => ({ trip: v.trip, pos: v.pos, arr: v.arr, dep: v.dep, ...(index.tripDirections ? { direction: index.tripDirections[v.trip] } : {}) }));
}
