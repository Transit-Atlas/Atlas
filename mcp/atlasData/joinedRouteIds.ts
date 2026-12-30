/**
 * CIV-7713: some agencies split one route into several ids in their file (Champaign's weekday 120 is "TEAL EVENING" and "TEAL LATE NIGHT"). The route
 * card joins them by the route's number, but its rows keep one id, so what is read from the timetable by a route's ids missed the other id's buses.
 */
import type { DayType } from '../../shared/rules/days';
import type { RouteSummary } from '../../shared/mcpStore';
import { DAY_BIT, type TimetableIndex } from '../../shared/timetable';

/**
 * The day's routes, each with every id its card joins: an id with trips that day and no card of its own, whose number is that of exactly one card,
 * and most of whose trips start and end where that card's own trips do that way. A number alone isn't enough: Fort McMurray files another school's
 * bus as a second 401AM.
 */
export function withJoinedRouteIds<R extends Pick<RouteSummary, 'shortName' | 'routeIds'>>(list: R[], t: Pick<TimetableIndex, 'routes' | 'trips' | 'ends' | 'tripEnds' | 'tripDirections'> | null | undefined, day: DayType): R[] {
  const { ends, tripEnds, tripDirections: dirs } = t ?? {};
  if (!t || !ends || !tripEnds || !dirs) return list;
  const own = new Set(list.flatMap(r => r.routeIds)), key = (n: string | null | undefined) => (n ?? '').trim().toLowerCase();
  const byId = new Map<string, { number: string; from: Set<string>; to: Set<string>; pairs: Array<[from: string, to: string]> }>();
  t.trips.forEach((x, i) => {
    const [id, number] = t.routes[x[0]] ?? [], [from, to] = ends[tripEnds[i]] ?? [];
    if ((x[2] & DAY_BIT[day]) === 0 || id == null || from == null || to == null) return;
    const e = byId.get(id) ?? byId.set(id, { number: key(number), from: new Set(), to: new Set(), pairs: [] }).get(id)!;
    e.from.add(`${dirs[i]}|${from}`); e.to.add(`${dirs[i]}|${to}`); e.pairs.push([`${dirs[i]}|${from}`, `${dirs[i]}|${to}`]);
  });
  const extra = new Map<R, string[]>();
  for (const [id, e] of byId) {
    if (!e.number || own.has(id)) continue;
    const cards = list.filter(r => key(r.shortName) === e.number);
    if (cards.length !== 1) continue;
    const mine = cards[0].routeIds.flatMap(x => byId.get(x) ?? []);
    const alike = e.pairs.filter(([from, to]) => mine.some(m => m.from.has(from)) && mine.some(m => m.to.has(to)));
    if (alike.length * 2 > e.pairs.length) extra.set(cards[0], [...(extra.get(cards[0]) ?? []), id]);
  }
  return extra.size ? list.map(r => { const more = extra.get(r); return more ? { ...r, routeIds: [...r.routeIds, ...more.sort()] } : r; }) : list;
}
