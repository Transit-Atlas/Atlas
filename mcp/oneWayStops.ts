// CIV-7481: the stops where a route's buses only let people off or only pick them up, for a trip between two stops; and two such trip reads joined.
import type { McpStop } from '../shared/mcpStore';
import { TRIP_STOPS_SHOWN } from '../shared/rules/limits';
import type { DayType } from '../shared/rules/days';
import { shardFor, tripsBetween, type TimetableIndex, type TimetableRun } from '../shared/timetable';
import { currentStore } from './atlasData';
import { cutList } from './toolHelpers.js';
import type { TripRead } from './tripData';

/** The place a stop is in: its station, else itself. */
export const stopPlaceOf = (s: McpStop) => s.parent ?? s.id;

/** CIV-7481: a route that stops at both places, but where nobody can board at the first (`letOff`) or get off at the second (`pickUp`): the stops, and the route's mode. */
export interface OneWayStop { slug: string; route: string; only: 'letOff' | 'pickUp'; stops: string[]; mode: string; /** Those buses are known to let people off there: the timetable says where people can get off, and none of the trips only starts there. */ offRead: boolean; /** When those buses leave the first stop, in service-day minutes. */ starts: number[] }
/** The names of the stop one call of a trip is at: at a station filed bay by bay (childStops), the bay the trip uses; else the place's own stops that serve the route. */
function stopsCalledAt(stops: readonly McpStop[], shard: Readonly<Record<string, readonly number[]>>, trip: number, { place, pos }: { place: string; pos: number }, routeId: string): string[] {
  const here = stops.filter(s => stopPlaceOf(s) === place);
  const bay = here.filter(s => { const v = s.id !== place ? shard[s.id] : null; return !!v && v.some((x, i) => i % 4 === 0 && x === trip && v[i + 1] === pos); });
  return (bay.length ? bay : here.filter(s => s.routeIds.includes(routeId))).map(s => s.name);
}

type Visits = Readonly<Record<string, readonly number[]>>;
interface OneWayRead {
  index: TimetableIndex; stops: readonly McpStop[]; slug: string; loadedShards: ReadonlyMap<number, Visits>; visitsAt: (place: string) => readonly number[] | undefined;
  fromPlaces: ReadonlySet<string>; toPlaces: ReadonlySet<string>; day: DayType; routeIds: ReadonlySet<string> | undefined;
  /** The trips people can board and get off: their routes have an answer already. */
  told: readonly TimetableRun[];
  /** A route as the answer names it. */
  name: (route: string) => string;
}
/** The routes nobody can board at the first stop or get off at the second, so an answer says that and never that none comes. */
export async function oneWayStopsOf({ index, stops, slug, loadedShards, visitsAt, fromPlaces, toPlaces, day, routeIds, told: runs, name: named }: OneWayRead): Promise<OneWayStop[]> {
  if (!index.noPickup?.length && !index.noDropOff?.length) return [];
  const out: OneWayStop[] = [], told = new Set(runs.map(r => r.routeId));
  for (const [only, overlook, end] of [['letOff', 'noBoarding', 'from'], ['pickUp', 'both', 'to']] as const) {
    // Only the stops these trips call at: across the street, or in the next bay, the same route's other buses may let people on and off.
    const calls = new Map<string, { route: string; at: Set<string>; starts: number[]; letsOff: boolean }>();
    for (const r of tripsBetween(index, visitsAt, fromPlaces, toPlaces, day, routeIds, overlook)) {
      if (told.has(r.routeId)) continue;
      const call = calls.get(r.routeId) ?? calls.set(r.routeId, { route: r.route, at: new Set(), starts: [], letsOff: true }).get(r.routeId)!;
      call.starts.push(r.start);
      // Nobody is aboard yet where a trip starts, so it lets nobody off there.
      if (r.calls!.from.pos === 0) call.letsOff = false;
      for (const stop of stopsCalledAt(stops, loadedShards.get(shardFor(index, r.calls![end].place)) ?? {}, r.calls!.trip, r.calls![end], r.routeId)) call.at.add(stop);
    }
    for (const [routeId, { route, at, starts, letsOff }] of calls) {
      told.add(routeId);
      const mode = (await currentStore().routeNames?.(slug))?.find(([id]) => id === routeId)?.[3] ?? '';
      out.push({ slug, route: named(route), only, stops: cutList([...at], TRIP_STOPS_SHOWN).rows, mode, offRead: index.noDropOff != null && letsOff, starts });
    }
  }
  return out;
}

/** A trip read with the routes of `slugs` added from another read (their stops and route ids too). */
export function withAgencyRoutes(base: TripRead, more: TripRead, slugs: ReadonlySet<string>): TripRead {
  const added = [...more.routeIdsOf].filter(([, r]) => slugs.has(r.slug));
  // CIV-7481: another read's one-way stops, for these agencies only: one already answered for keeps its own.
  const oneWay = more.oneWayStops.filter(m => slugs.has(m.slug) && !base.oneWayStops.some(b => b.route === m.route && b.only === m.only));
  if (!added.length) return oneWay.length ? { ...base, oneWayStops: [...base.oneWayStops, ...oneWay] } : base;
  const byRoute = new Map(base.byRoute), routeIdsOf = new Map(base.routeIdsOf);
  for (const [name, ids] of added) { routeIdsOf.set(name, ids); byRoute.set(name, more.byRoute.get(name) ?? []); }
  const ends = [base.scheduleEnds, more.scheduleEnds].filter((x): x is string => !!x).sort();
  const fromAll = [...new Set([...base.fromAll, ...more.fromAll])], toAll = [...new Set([...base.toAll, ...more.toAll])];
  return {
    ...base, byRoute, routeIdsOf, readOn: base.readOn ?? more.readOn,
    fromAll, toAll,
    from: cutList(fromAll, TRIP_STOPS_SHOWN).rows, to: cutList(toAll, TRIP_STOPS_SHOWN).rows,
    fromIds: new Set([...base.fromIds, ...more.fromIds]), toIds: new Set([...base.toIds, ...more.toIds]),
    scheduleEnds: ends[0] ?? null, noDirectTrip: !byRoute.size, oneWayStops: [...base.oneWayStops, ...oneWay].filter(r => !byRoute.has(r.route)),
  };
}
