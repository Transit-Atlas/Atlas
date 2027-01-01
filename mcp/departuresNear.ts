import type { DayType } from '../shared/rules/days';
import type { McpStop } from '../shared/mcpStore';
import { arrivalsAt, DAY_BIT, departuresFrom } from '../shared/timetable';
import { currentStore } from './atlasData';
import { stopVisits } from './stopVisits';

/**
 * CIV-7339: each route's departures at the stops near a place, one list per stop and direction, so routes_near can tell which of them its
 * buses leave from. A route the timetable doesn't hold is left out; null with no timetable, or too many stops to read in one call.
 */
export async function departuresNear(slug: string, stops: readonly McpStop[], routes: ReadonlyMap<string, ReadonlySet<string>>, day: DayType): Promise<Map<string, Array<{ stops: string[]; starts: number[]; estimated: number[]; /** Every time one of its buses calls there, those that end there too: the same on each of the stop's sides. */ calls: number[] }>> | null> {
  const store = currentStore(), index = (await store.timetableIndex?.(slug)) ?? null;
  if (!index || !store.timetableShard || !index.days[day]) return null;
  const read = await stopVisits(slug, stops, (await store.stops(slug)) ?? [], index);
  // A file that didn't load would read as stops no bus leaves.
  if (!read?.everyFileRead) return null;
  // Only routes with a trip on the day read: a Friday-and-Saturday route has none on the Wednesday read for weekdays, which says nothing of its stops.
  const known = new Set(index.trips.flatMap(t => (t[2] & DAY_BIT[day] ? [index.routes[t[0]][0]] : [])));
  const out: NonNullable<Awaited<ReturnType<typeof departuresNear>>> = new Map();
  for (const [name, ids] of routes) {
    if (![...ids].some(id => known.has(id))) continue;
    // Bays or platforms of one name are one stop, as stop_frequency reads them: every 20 min at each of two is every 10 there.
    const byName = new Map<string, { keys: string[]; stops: Set<string> }>();
    for (const k of read.keys) {
      const names = read.stopsAt(k).filter(s => s.routeIds.some(id => ids.has(id))).map(s => s.name);
      if (!names.length) continue;
      const at = byName.get(names[0]) ?? byName.set(names[0], { keys: [], stops: new Set() }).get(names[0])!;
      at.keys.push(k); names.forEach(n => at.stops.add(n));
    }
    const sides = [...byName.values()].flatMap(({ keys, stops: here }) => {
      const ways = new Map<number | undefined, ReturnType<typeof departuresFrom>>();
      for (const d of departuresFrom(index, read.visitsAt, keys, day, ids)) (ways.get(d.direction) ?? ways.set(d.direction, []).get(d.direction)!).push(d);
      const calls = [...[...ways.values()].flat().map(d => d.start), ...arrivalsAt(index, read.visitsAt, keys, day, ids).map(a => a.arrive)];
      // A stop where its buses only end their trips has those times and no departure, unlike one the agency prints no time for.
      return (ways.size || !calls.length ? [...ways.values()] : [[]]).map(deps => ({ calls, stops: [...here], starts: deps.map(d => d.start), estimated: deps.flatMap(d => (d.estimated ? [d.start] : [])) }));
    });
    out.set(name, sides);
  }
  return out;
}
