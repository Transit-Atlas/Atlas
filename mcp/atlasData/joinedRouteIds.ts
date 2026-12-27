/**
 * CIV-7713: some agencies split one route into several ids in their file (Champaign's weekday 120 is "TEAL EVENING" and "TEAL LATE NIGHT"). The route
 * card joins them by the route's number, but its rows keep one id, so what is read from the timetable by a route's ids missed the other id's buses.
 */
import type { DayType } from '../../shared/rules/days';
import type { RouteSummary } from '../../shared/mcpStore';
import { DAY_BIT, type TimetableIndex } from '../../shared/timetable';

/** The day's routes, each with every id its card joins: an id with trips that day and no card of its own, whose number is that of exactly one card. */
export function withJoinedRouteIds(list: RouteSummary[], t: Pick<TimetableIndex, 'routes' | 'trips'> | null | undefined, day: DayType): RouteSummary[] {
  if (!t) return list;
  const own = new Set(list.flatMap(r => r.routeIds)), key = (n: string | null | undefined) => (n ?? '').trim().toLowerCase();
  const runs = new Set(t.trips.filter(x => (x[2] & DAY_BIT[day]) !== 0).map(x => x[0]));
  const extra = new Map<RouteSummary, string[]>();
  for (const at of runs) {
    const [id, number] = t.routes[at] ?? [];
    if (id == null || !key(number) || own.has(id)) continue;
    const cards = list.filter(r => key(r.shortName) === key(number));
    if (cards.length === 1) extra.set(cards[0], [...(extra.get(cards[0]) ?? []), id]);
  }
  return extra.size ? list.map(r => { const more = extra.get(r); return more ? { ...r, routeIds: [...r.routeIds, ...more.sort()] } : r; }) : list;
}
