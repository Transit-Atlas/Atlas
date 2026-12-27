/**
 * CIV-3205: an agency's timetable for trip times and combined trips between two stops, so the hosted MCP can answer
 * them without the schedule zip. The pipeline writes one file per agency (`atlas/<slug>-timetable.json`, built by
 * pipeline/timetable.ts from the trips stopToStop reads); the MCP release splits it by place into small shards so one
 * call reads only the places asked about. Both servers answer through tripsBetween/departuresFrom below.
 */
import type { DayType } from './rules/days.js';
import { MINUTES_PER_DAY, PERIOD_MINUTES, PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN, SPARKLINE_START_HOUR } from './rules/periods.js';
import { LONE_LONG_TRIP_DAY_TRIPS, LONGER_TRIP_SHARE, SHORT_TURN_LEN_RATIO, WHOLE_ROUTE_TRIP_SHARE } from './rules/limits.js';
import { isShortTurn } from './shortTurn.js';
import { AREA_SAME_PLACE_METERS } from './areaBoundaries.js';
import { metresBetween } from './geoDistance.js';
import { totalDepartures } from './combinedService.js';

export const TIMETABLE_VERSION = 1;

/** Day type to its bit in a trip's day mask. Weekday is the representative weekday processing reads. */
export const DAY_BIT: Record<DayType, number> = { Weekday: 1, Saturday: 2, Sunday: 4 };

/**
 * One agency's timetable. `trips[i]` is [routeIdx, headsignIdx (-1 none), dayMask, visits]; a frequency-based trip is
 * one entry per expanded start. Each visit is [placeIdx, departure, arrival] in minutes after midnight of the service
 * day, in stop order. A place is a stop's parent station, or the stop itself.
 */
export interface Timetable {
  v: number;
  referenceDate: string;
  /** The calendar day each day type was read on (Weekday: the representative weekday), or null when it has no service. */
  days: Record<DayType, string | null>;
  /**
   * CIV-7293: the real date (YYYYMMDD) each day type was read on, one entry per feed in routeFeeds' order. A day can be read from another
   * week than the reference date's, and null means no date of it was read, so an empty day there isn't "no service". Missing on timetables
   * built before it, or read without a service week.
   */
  datesRead?: Array<Record<DayType, string | null>>;
  places: string[];
  routes: Array<[routeId: string, name: string]>;
  /** Which feed each route came from (0 the main feed, 1… its supplemental feeds), when the agency has more than one. */
  routeFeeds?: number[];
  headsigns: string[];
  /** CIV-4446: km is the trip's distance along its shape, first stop to last (one decimal), missing where it has no shape. */
  trips: Array<[route: number, headsign: number, dayMask: number, visits: number[], km?: number]>;
  /** Transit-Atlas/Atlas-Internal#1568: set by builds that measure km; a timetable without it (built before CIV-4446) has no km at all. */
  kmMeasured?: true;
  /**
   * CIV-3557: legs whose scheduled time a reported feed problem names as wrong (an impossible speed, on the weekly feed
   * watch): [trip, from position, to position] in the trip's visits, then the whole minutes the timetable allows for the
   * leg and its km (one decimal), for trip_time's warning. Gone on the rebuild after the agency fixes it.
   */
  flagged?: FlaggedLeg[];
  /**
   * CIV-4513 (#2315): where a parent station has several child stops (TTC Ossington's bus bays, one per direction), each
   * child stop's own visits as [trip, position in the trip] pairs, keyed by its stop id, so a stop answer reads that one
   * bay or platform rather than the whole station. Missing on timetables built before it, and for stations with one stop.
   */
  childStops?: Record<string, number[]>;
  /**
   * Transit-Atlas/Atlas-Internal#1654 (CIV-5381): visits where riders can't board (GTFS pickup_type 1, "no pickup") and the
   * trip goes on to a later stop, as [trip, position in the trip] pairs: a drop-off platform (TTC Kennedy Station Drop-off
   * Platform, where only 943 picks up). departuresFrom leaves them out. Missing on timetables built before it.
   */
  noPickup?: number[];
  /**
   * CIV-6221: visits whose time the feed left blank and Atlas worked out between the trip's timed stops (agencies with the
   * "interpolate-untimed-stops" preprocess step), as [trip, position in the trip] pairs. Nothing reads it yet: it is there so
   * the stop card and the MCP can call these times Atlas's estimates. Missing on timetables built before it.
   */
  estimated?: number[];
  /**
   * Atlas-Internal#1595 (CIV-5164): each trip's direction, the direction id its route's rows are grouped by (the feed's
   * direction_id, or the one processing gave a feed without it), one per entry of trips. A trip's headsign can name the
   * other direction's end (Kingston 2's 4:42 AM "B - Bus Terminal" runs the Division Street way) or carry words its rows'
   * headsign doesn't (YRT 85's "Napa Valley Drive - WB"). Missing on timetables built before it.
   */
  tripDirections?: number[];
}

/** One place's visits in a shard: [trip, position in the trip, departure, arrival] repeated. */
export interface TimetableShard { places: Record<string, number[]> }

/** The shard index the release writes beside the shards: what every query needs besides the places. */
export interface TimetableIndex {
  v: number;
  referenceDate: string;
  days: Record<DayType, string | null>;
  /** CIV-7293: the dates the timetable was read on (Timetable.datesRead). */
  datesRead?: Array<Record<DayType, string | null>>;
  shards: number;
  routes: Array<[routeId: string, name: string]>;
  routeFeeds?: number[];
  headsigns: string[];
  /** Per trip: [routeIdx, headsignIdx, dayMask, visit count, first departure, last arrival, km]. The first departure (minutes
   *  after midnight of the service day, CIV-3571) is missing from indexes released before it was added; the last arrival and
   *  km (CIV-4446, km null where the trip has no shape) from those released before service amounts. */
  trips: Array<[number, number, number, number, number?, number?, (number | null)?]>;
  /** #1568: the timetable measured km (Timetable.kmMeasured); without it every km is missing, not "no shape". */
  kmMeasured?: true;
  /** Each place's shard, where places were grouped by where they are (shardFor); a place not listed is found by shardOf. */
  placeShards?: Record<string, number>;
  /** CIV-3557: the timetable's flagged legs (Timetable.flagged). */
  flagged?: FlaggedLeg[];
  /** #1654: the timetable's no-pickup visits (Timetable.noPickup). */
  noPickup?: number[];
  /** CIV-6221: the timetable's estimated visits (Timetable.estimated). */
  estimated?: number[];
  /** #1595: each trip's direction (Timetable.tripDirections), one per entry of trips. */
  tripDirections?: number[];
  /** CIV-6970: the trips that only cover part of a longer one (shortTurnTrips). Missing from indexes released before it was added. */
  shortTurns?: number[];
  /** CIV-6970: [trip, day mask] pairs (loneRuns): the days on which no other trip of its route and direction calls at the same stops. */
  loneRuns?: number[];
  /** CIV-6970: where each direction's first full-route bus of a day type starts, as [trip, place] (tripPatterns). */
  fullStarts?: Array<[trip: number, placeId: string]>;
  /** CIV-7471: the pairs of places trips run between (first stop, last stop), and each trip's pair, one per entry of trips. Missing from indexes released before it was added. */
  ends?: Array<[from: string, to: string]>;
  tripEnds?: number[];
  /** CIV-7070: the places trips are first boarded at, and each trip's as a position in that list (-1 none), one per entry of trips. */
  fromPlaces?: string[];
  tripFrom?: number[];
}

/** Which shard holds a place: a stable hash, so the Worker finds it without a lookup file. */
export function shardOf(placeId: string, shards: number): number {
  let h = 2166136261;
  for (let i = 0; i < placeId.length; i++) { h ^= placeId.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % shards;
}

/** A place's shard in this index: its listed shard, else by hash. */
export function shardFor(index: Pick<TimetableIndex, 'shards' | 'placeShards'>, placeId: string): number {
  return index.placeShards?.[placeId] ?? shardOf(placeId, index.shards);
}

/** A point's place on a Z-order curve over cells about 1 km across, so places near each other sort near each other. */
function zOrder(lat: number, lon: number): number {
  const x = Math.max(0, Math.min(65535, Math.floor((lon + 180) / 0.01)));
  const y = Math.max(0, Math.min(65535, Math.floor((lat + 90) / 0.01)));
  let z = 0;
  for (let b = 15; b >= 0; b--) z = z * 4 + ((y >> b) & 1) * 2 + ((x >> b) & 1);
  return z;
}

/** Each place's position from an agency's stops (a station: its first stop), for splitTimetable. */
export function placeCoords(stops: ReadonlyArray<{ id: string; parent?: string; lat: number; lon: number }> | null): (place: string) => { lat: number; lon: number } | undefined {
  const at = new Map<string, { lat: number; lon: number }>();
  for (const s of stops ?? []) { if (!at.has(s.id)) at.set(s.id, s); if (s.parent && !at.has(s.parent)) at.set(s.parent, s); }
  return p => at.get(p);
}

/** Visits per shard aimed at, so a shard stays a few hundred KB even for the largest agencies. */
const VISITS_PER_SHARD = 40_000;
const MAX_SHARDS = 256;

/** CIV-4513: a trip's visits list holds this many numbers per visit: its place index, departure and arrival (pipeline/timetable.ts). */
export const VISIT_FIELDS = 3;

/**
 * The release's index and shards for one timetable. With `coordOf` (a place's position), places are grouped by where
 * they are, so a station and the stops a short walk away share a shard or two and one answer reads few files; each
 * place's shard is then listed in the index. Without it, by hash.
 */
export function splitTimetable(t: Timetable, coordOf?: (place: string) => { lat: number; lon: number } | undefined, perShard = VISITS_PER_SHARD): { index: TimetableIndex; shards: TimetableShard[] } {
  const visits = totalDepartures(t.trips.map(trip => trip[3].length / 3));
  let shards = Math.max(1, Math.min(MAX_SHARDS, Math.ceil(visits / perShard)));
  let placeShards: Record<string, number> | undefined;
  if (coordOf && shards > 1) {
    const perPlace = new Array<number>(t.places.length).fill(0);
    for (const [, , , v] of t.trips) for (let k = 0; k < v.length; k += 3) perPlace[v[k]]++;
    const located = t.places.map((p, i) => ({ p, i, c: coordOf(p) })).filter(x => x.c).map(x => ({ ...x, z: zOrder(x.c!.lat, x.c!.lon) }));
    located.sort((a, b) => a.z - b.z || (a.p < b.p ? -1 : 1));
    placeShards = {};
    let shard = 0, inShard = 0;
    for (const x of located) {
      if (inShard > 0 && inShard + perPlace[x.i] > perShard && shard < MAX_SHARDS - 1) { shard++; inShard = 0; }
      placeShards[x.p] = shard; inShard += perPlace[x.i];
    }
    shards = shard + 1;
  }
  const out: TimetableShard[] = Array.from({ length: shards }, () => ({ places: {} }));
  const where = { shards, placeShards };
  t.trips.forEach(([, , , v], trip) => {
    for (let k = 0; k < v.length; k += 3) {
      const place = t.places[v[k]];
      const list = (out[shardFor(where, place)].places[place] ??= []);
      list.push(trip, k / 3, v[k + 1], v[k + 2]);
    }
  });
  // CIV-4513: a child stop's visits sit in its station's shard, under its own stop id.
  for (const [stop, pairs] of Object.entries(t.childStops ?? {})) {
    for (let k = 0; k < pairs.length; k += 2) {
      const [trip, pos] = [pairs[k], pairs[k + 1]];
      const v = t.trips[trip]?.[3];
      if (!v || pos * VISIT_FIELDS >= v.length) continue;
      const list = (out[shardFor(where, t.places[v[pos * VISIT_FIELDS]])].places[stop] ??= []);
      list.push(trip, pos, v[pos * VISIT_FIELDS + 1], v[pos * VISIT_FIELDS + 2]);
    }
  }
  return {
    index: { v: t.v, referenceDate: t.referenceDate, days: t.days, ...(t.datesRead ? { datesRead: t.datesRead } : {}), shards, ...(placeShards ? { placeShards } : {}), routes: t.routes, ...(t.routeFeeds ? { routeFeeds: t.routeFeeds } : {}), headsigns: t.headsigns, trips: timetableTripStarts(t), ...(t.kmMeasured ? { kmMeasured: true as const } : {}), ...(t.flagged?.length ? { flagged: t.flagged } : {}), ...(t.noPickup?.length ? { noPickup: t.noPickup } : {}), ...(t.estimated?.length ? { estimated: t.estimated } : {}), ...(t.tripDirections ? { tripDirections: t.tripDirections, ...tripPatterns(t, t.tripDirections), ...tripEndsOf(t) } : {}), ...tripOrigins(t) },
    shards: out,
  };
}

/**
 * CIV-6970 (Atlas-Internal#2169): what a trip's stops say of it, for the first full-route bus.
 * - `shortTurns`: its every stop is on a longer trip of its route and direction, in the same order, that runs on one of its day types: a
 *   short trip (GO 15's 10 of 16 stops), not a branch, which leaves the longer trip (London 13). Short is SHORT_TURN_LEN_RATIO's.
 * - `loneRuns`: the day types on which it is the only trip with those stops, as [trip, day mask] pairs.
 * - `fullStarts`: the first stop of each direction's first full-route bus on each day type, as [trip, place] pairs.
 */
export function tripPatterns(t: Pick<Timetable, 'trips' | 'places'>, dirs: readonly number[]): Required<Pick<TimetableIndex, 'shortTurns' | 'loneRuns' | 'fullStarts'>> {
  const groups = new Map<string, Map<string, { places: number[]; mask: number; twice: number; trips: number[] }>>();
  t.trips.forEach(([route, , mask, v], i) => {
    const group = `${route}|${dirs[i]}`, places = v.filter((_, k) => k % VISIT_FIELDS === 0), key = places.join();
    const patterns = groups.get(group) ?? groups.set(group, new Map()).get(group)!, same = patterns.get(key);
    if (same) { same.twice |= same.mask & mask; same.mask |= mask; same.trips.push(i); } else patterns.set(key, { places, mask, twice: 0, trips: [i] });
  });
  const shortTurns: number[] = [], loneRuns: number[] = [], fullStarts = new Map<number, string>();
  for (const patterns of groups.values()) {
    const all = [...patterns.values()];
    for (const p of all) {
      if (all.some(q => p.mask & q.mask && isShortTurn(p.places, q.places))) shortTurns.push(...p.trips);
      for (const trip of p.trips) if (t.trips[trip][2] & ~p.twice) loneRuns.push(trip, t.trips[trip][2] & ~p.twice);
    }
    for (const bit of Object.values(DAY_BIT)) {
      const day = all.filter(p => p.mask & bit), longest = Math.max(...day.map(p => p.places.length));
      const full = day.filter(p => p.places.length >= longest * SHORT_TURN_LEN_RATIO).flatMap(p => p.trips.filter(i => t.trips[i][2] & bit).map(i => ({ i, place: p.places[0] })));
      const first = full.sort((a, b) => t.trips[a.i][3][1] - t.trips[b.i][3][1] || a.i - b.i)[0];
      if (first) fullStarts.set(first.i, t.places[first.place]);
    }
  }
  return { shortTurns: shortTurns.sort((a, b) => a - b), loneRuns, fullStarts: [...fullStarts] };
}

/** CIV-7471: each trip's first and last place, as the index lists them (TimetableIndex.ends, tripEnds). */
function tripEndsOf(t: Pick<Timetable, 'trips' | 'places'>): Required<Pick<TimetableIndex, 'ends' | 'tripEnds'>> {
  const at = new Map<string, number>(), ends: Array<[string, string]> = [];
  const tripEnds = t.trips.map(([, , , v]) => {
    const from = v[0], to = v[v.length - VISIT_FIELDS], key = `${from}|${to}`;
    let k = at.get(key);
    if (k == null) { k = ends.length; at.set(key, k); ends.push([t.places[from], t.places[to]]); }
    return k;
  });
  return { ends, tripEnds };
}

/** CIV-7471: one trip of a route on a day; `short` where all its stops are on a longer trip that way (shortTurns), so a branch isn't. `between`: the places it runs between, where two stops can be one place (withPlaces). */
export interface RouteDayTrip { dir: number; stops: number; start: number; ends: number; short: boolean; between?: string }

/** CIV-7471: the routes' trips that run that day, earliest first; null where the index can't say each trip's direction, ends or short turns. */
export function routeDayTrips(t: TimetableIndex, routeIds: Iterable<string>, day: DayType): RouteDayTrip[] | null {
  const { tripDirections: dirs, tripEnds: ends } = t, n = t.trips.length;
  if (!t.shortTurns || dirs?.length !== n || ends?.length !== n) return null;
  let short = shortTurnSets.get(t.shortTurns);
  if (!short) shortTurnSets.set(t.shortTurns, short = new Set(t.shortTurns));
  return tripsOf(t, routeIds, day).map(i => ({ dir: dirs[i], stops: t.trips[i][3], start: t.trips[i][4] as number, ends: ends[i], short: short.has(i) })).sort((a, b) => a.start - b.start);
}
const shortTurnSets = new WeakMap<object, Set<number>>();

/**
 * CIV-7698 (Strategy, 2026-12-27): "an end counts as a place, not one stop". The trips with the places they run between: two of their end stops with the
 * same name, no further apart than AREA_SAME_PLACE_METERS, are one place (AC Transit 40's last two buses end at Eastmont Transit Center's other stop, 58 m
 * away). Stops with different names stay apart (Bx27's Soundview Ferry and Cornell Av), and so do two far-off stops that share a name.
 */
export function withPlaces(trips: readonly RouteDayTrip[], ends: NonNullable<TimetableIndex['ends']>, stopOf: (id: string) => { name: string; lat: number; lon: number } | undefined): RouteDayTrip[] {
  const kept = new Map<string, Array<{ id: string; at: { lat: number; lon: number } }>>(), placeOf = new Map<string, string>();
  for (const id of new Set(trips.flatMap(x => ends[x.ends]))) {
    const stop = stopOf(id), name = stop?.name.trim().toLowerCase();
    if (!stop || !name) continue;
    const same = kept.get(name) ?? kept.set(name, []).get(name)!, near = same.find(o => metresBetween(o.at, stop) <= AREA_SAME_PLACE_METERS);
    if (near) placeOf.set(id, near.id); else same.push({ id, at: stop });
  }
  return trips.map(x => ({ ...x, between: ends[x.ends].map(id => placeOf.get(id) ?? id).join('|') }));
}

/**
 * CIV-7471 (Strategy, 2026-12-26 and 27): which of one direction's trips on a day run the whole route, for a route standard check. The rare
 * long trips are left out first (WHOLE_ROUTE_TRIP_SHARE); the longest trip left is the whole route. A trip runs it when it makes
 * SHORT_TURN_LEN_RATIO of that trip's stops, or runs between the same two ends as one that does (TransLink 412), or is a branch.
 * CIV-7698: a trip that uses another stop at the same two places (withPlaces) as whole trips, or as a branch, counts with them where they are most of the
 * trips between those places and it makes about as many stops. A trip that turns back early never counts because an odd trip, or another path, there has a
 * stop of its own (SEPTA 22 at Willow Grove; Champaign 50's last two on Saturdays run 19 of 83 stops, between a night branch's ends), nor does one that
 * sets off partway round a loop, from a stop named as the last one (Edmonton 722).
 * `longer`: where enough trips go further than that to matter (LONGER_TRIP_SHARE), the ones that run that longer route; else null.
 */
export function wholeRouteTrips<T extends Pick<RouteDayTrip, 'stops' | 'ends' | 'short' | 'between'>>(trips: readonly T[]): { whole: T[]; longer: T[] | null; branches: T[] } {
  const lengths = [...new Set(trips.map(x => x.stops))].sort((a, b) => b - a);
  const reachedBy = (share: number) => lengths.find(l => trips.filter(x => x.stops >= l).length / trips.length >= share) ?? 0;
  const atSamePlaces = (group: readonly T[]) => (x: T) => {
    if (x.between == null) return false;
    const like = group.filter(y => y.between === x.between), all = trips.filter(y => y.between === x.between);
    return like.length > all.length / 2 && like.some(y => y.ends !== x.ends && x.stops >= y.stops * SHORT_TURN_LEN_RATIO);
  };
  const runs = (length: number) => {
    const enough = (x: T) => x.stops >= length * SHORT_TURN_LEN_RATIO, full = trips.filter(enough), ends = new Set(full.map(x => x.ends)), beside = atSamePlaces(full);
    return (x: T) => enough(x) || ends.has(x.ends) || beside(x);
  };
  const main = reachedBy(WHOLE_ROUTE_TRIP_SHARE), far = reachedBy(LONGER_TRIP_SHARE), isMain = runs(main);
  const besideBranch = atSamePlaces(trips.filter(x => !isMain(x) && !x.short)), isBranch = (x: T) => !isMain(x) && (!x.short || besideBranch(x));
  return { whole: trips.filter(x => isMain(x) || isBranch(x)), longer: far > main ? trips.filter(runs(far)) : null, branches: trips.filter(isBranch) };
}

/** Each trip's first position people can board it at (0 unless its first stops only let people off). */
export function firstOpenCall(index: Pick<TimetableIndex, 'noPickup'>): (trip: number) => number {
  const closed = noPickupOf(index);
  return trip => { const shut = closed?.get(trip); let pos = 0; while (shut?.has(pos)) pos++; return pos; };
}

/** CIV-7070: each trip's first visit riders can board that has a later stop: a no-pickup visit and a last stop are no departure. */
export function tripOrigins(t: Pick<Timetable, 'trips' | 'places' | 'noPickup'>): Required<Pick<TimetableIndex, 'fromPlaces' | 'tripFrom'>> {
  const open = firstOpenCall(t), at = new Map<number, number>(), fromPlaces: string[] = [];
  const tripFrom = t.trips.map(([, , , v], trip) => {
    const pos = open(trip);
    if (pos >= v.length / VISIT_FIELDS - 1) return -1;
    const place = v[pos * VISIT_FIELDS];
    return at.get(place) ?? at.set(place, fromPlaces.push(t.places[place]) - 1).get(place)!;
  });
  return { fromPlaces, tripFrom };
}

/** Each trip as the shard index lists it: [routeIdx, headsignIdx, dayMask, visit count, first departure] (CIV-3571). */
export function timetableTripStarts(t: Pick<Timetable, 'trips'>): TimetableIndex['trips'] {
  return t.trips.map(([r, h, m, v, km]) => [r, h, m, v.length / 3, v[1], v[v.length - 1], km ?? null]);
}

/**
 * CIV-3571 (#2044): a route's first departure on a day type, read from the published timetable: the earliest start of
 * its trips that run that day, in minutes after midnight of the service day. Atlas's day window starts at 5 AM, so its
 * route figures have no exact first time for a route that starts before then (Pittsburgh Regional Transit 1: 4:30 AM);
 * the timetable keeps every trip. Null when the timetable has no trip of these routes that day, or no starts (an index
 * released before the starts were added).
 */
export function firstDepartureOf(t: Pick<TimetableIndex, 'routes' | 'trips'>, routeIds: Iterable<string>, day: DayType): number | null {
  const starts = dayStartsOf(t, routeIds, day);
  return starts.length ? Math.min(...starts) : null;
}

const tripsByRoute = new WeakMap<object, Map<number, number[]>>();
/** CIV-6970: the positions of the routes' trips that run that day, in the file's order. The trips are sorted by route once: a list of routes read the whole file again for each (NJ Transit: 277 routes, 36,359 trips). */
function tripsOf(t: Pick<TimetableIndex, 'routes' | 'trips'>, routeIds: Iterable<string>, day: DayType): number[] {
  let byRoute = tripsByRoute.get(t.trips);
  if (!byRoute) {
    byRoute = new Map();
    for (let i = 0; i < t.trips.length; i++) { const route = t.trips[i][0], list = byRoute.get(route); if (list) list.push(i); else byRoute.set(route, [i]); }
    tripsByRoute.set(t.trips, byRoute);
  }
  const want = new Set(routeIds);
  const lists = t.routes.flatMap(([id], i) => (want.has(id) ? [byRoute.get(i) ?? []] : [])), all = lists.length === 1 ? lists[0] : lists.flat().sort((a, b) => a - b);
  return all.filter(i => t.trips[i][2] & DAY_BIT[day] && t.trips[i][4] != null);
}

/** Every start of the routes' trips that run that day (minutes after midnight of the service day). */
export function dayStartsOf(t: Pick<TimetableIndex, 'routes' | 'trips'>, routeIds: Iterable<string>, day: DayType): number[] {
  return tripsOf(t, routeIds, day).map(i => t.trips[i][4] as number);
}

/**
 * CIV-5103 (Atlas-Internal#1576): dayStartsOf split by the trip's headsign, so a direction's first trip can be read from the
 * timetable as the whole line's is (OC Transpo 7 weekday: the 4:30 AM "Rideau" trip is the westbound's first, though the
 * route figures start at 5 AM). Trips with no headsign are left out.
 */
export function dayStartsByHeadsignOf(t: Pick<TimetableIndex, 'routes' | 'trips' | 'headsigns'>, routeIds: Iterable<string>, day: DayType): Map<string, number[]> {
  const want = new Set(routeIds);
  const routes = new Set(t.routes.flatMap(([id], i) => (want.has(id) ? [i] : [])));
  const out = new Map<string, number[]>();
  for (const [route, h, mask, , start] of t.trips) {
    if (start == null || h < 0 || !routes.has(route) || !(mask & DAY_BIT[day])) continue;
    const name = t.headsigns[h];
    (out.get(name) ?? out.set(name, []).get(name)!).push(start);
  }
  return out;
}

/**
 * Atlas-Internal#1595 (CIV-5164): dayStartsOf split by each trip's direction (Timetable.tripDirections), the id the route's
 * rows are grouped by, so a direction's first and last read its own trips whatever their headsign says. Null on a timetable
 * built before trips carried their direction: dayStartsByHeadsignOf is then all there is.
 */
export function dayStartsByDirectionOf(t: Pick<TimetableIndex, 'routes' | 'trips' | 'tripDirections'>, routeIds: Iterable<string>, day: DayType): Map<number, number[]> | null {
  const dirs = t.tripDirections;
  if (!dirs || dirs.length !== t.trips.length) return null;
  const out = new Map<number, number[]>();
  for (const i of tripsOf(t, routeIds, day)) (out.get(dirs[i]) ?? out.set(dirs[i], []).get(dirs[i])!).push(t.trips[i][4] as number);
  return out;
}

/** CIV-7530: each trip of the routes that day with a direction: where it starts and ends in time, and its sign. A trip nobody can board at its first stop is left out. */
export function boardableTripsOf(t: Pick<TimetableIndex, 'routes' | 'trips' | 'tripDirections' | 'headsigns' | 'noPickup'>, routeIds: Iterable<string>, day: DayType): Array<{ trip: number; direction: number; start: number; end: number | null; toward: string | null }> | null {
  const dirs = t.tripDirections;
  if (!dirs || dirs.length !== t.trips.length) return null;
  const closed = noPickupOf(t);
  return tripsOf(t, routeIds, day).filter(i => !closed?.get(i)?.has(0)).map(i => ({ trip: i, direction: dirs[i], start: t.trips[i][4] as number, end: t.trips[i][5] ?? null, toward: t.trips[i][1] >= 0 ? t.headsigns[t.trips[i][1]] : null }));
}

/**
 * CIV-3629: whether the routes' first start that day (firstDepartureOf) may be the night before's after-midnight tail
 * written as 0:xx rather than the day's start: before the AM peak, and within PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN of the
 * day's last start a day later (#718's rule; the same day type stands in for the night before). Mason Transit 21's lone
 * 3:25 AM trip, 11 h 25 min after its 4 PM start, is not one; a 0:20 trip after a 23:50 one is.
 */
export function firstStartMayBeNightTail(t: Pick<TimetableIndex, 'routes' | 'trips'>, routeIds: Iterable<string>, day: DayType): boolean {
  return startsMayBeNightTail(dayStartsOf(t, routeIds, day));
}

/** firstStartMayBeNightTail's rule on a list of starts (one direction's, CIV-5103). */
export function startsMayBeNightTail(starts: readonly number[]): boolean {
  if (!starts.length) return false;
  const first = Math.min(...starts), last = Math.max(...starts);
  const gap = first + MINUTES_PER_DAY - last;
  return first < PERIOD_MINUTES.amPeak.start && gap >= 0 && gap <= PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN;
}

/**
 * CIV-3935 (#2145): the day's first start after the night before's after-midnight tail, where the first start may be that
 * tail (firstStartMayBeNightTail): the first start more than PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN after the one before it.
 * CTA Brown weekday: 0:00 … 1:30 (the night before), then 4:00 AM. Null when the first start isn't a tail, or the starts
 * never break that long (the tail and the day can't be told apart).
 */
export function dayFirstStartOf(t: Pick<TimetableIndex, 'routes' | 'trips'>, routeIds: Iterable<string>, day: DayType): number | null {
  return dayFirstAfterNightTail(dayStartsOf(t, routeIds, day));
}

/** dayFirstStartOf's rule on a list of starts (one direction's, CIV-5103). */
export function dayFirstAfterNightTail(list: readonly number[]): number | null {
  if (!startsMayBeNightTail(list)) return null;
  const starts = [...list].sort((a, b) => a - b);
  for (let i = 1; i < starts.length; i++) if (starts[i] - starts[i - 1] > PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN) return starts[i];
  return null;
}

/**
 * CIV-6783: a trip this many stops shorter than its direction's full-route bus is still a normal trip (one terminal more or
 * less: TTC 21's Sunday trips call at 44 or 45 stops); any shorter is a short trip.
 */
const TERMINAL_STOP_SLACK = 1;

/** Each direction's first full-route bus as its rows have it (fullTripFirst, CIV-4165), null where a row has none in the day window; null when any row lacks the field. */
export function rowFullFirsts(rows: ReadonlyArray<{ directionId?: unknown; fullTripFirst?: number | null }>): Map<number, number | null> | null {
  const out = new Map<number, number | null>();
  for (const row of rows) {
    if (row.fullTripFirst === undefined) return null;
    const dir = Number(row.directionId ?? 0), had = out.get(dir);
    out.set(dir, had === null || row.fullTripFirst === null ? null : Math.min(had ?? row.fullTripFirst, row.fullTripFirst));
  }
  return out.size ? out : null;
}

/** The first full-route bus of the whole line and of each direction, where the timetable bears it out. */
export interface FullRouteFirsts {
  line: number | null;
  byDirection: ReadonlyMap<number, number>;
  /** The short trips before each direction's first full-route bus, earliest first, so an answer can still name them. */
  shortBefore: ReadonlyArray<{ dir: number; start: number; stops: number }>;
  /** CIV-6956: the directions that start at their first full-route bus, past one short trip (firstsPastLoneShortTrips). */
  moved?: ReadonlySet<number>;
  /** CIV-6970: where each of those directions' first full-route bus starts, null where the index doesn't say: the short bus can start elsewhere (GO Kitchener). */
  startsAt?: ReadonlyMap<number, string | null>;
  /** CIV-6970: the directions whose first stays a short trip because the line can't start later with them (London 10 on Saturday) or it may be the night before's (Cincinnati 78 on weekdays). */
  stuck?: readonly StuckFirst[];
  /** CIV-6970: the line's first bus where it is one of those, `full` being the next full-route bus of either direction. */
  stuckLine?: StuckFirst;
}

/** A direction's first bus that is a short trip, with its stops and when the first full-route bus leaves. */
export interface StuckFirst { dir: number; start: number; stops: number; full: number }

/**
 * CIV-6783: the only routes (agency: route ids) whose first bus is read this way. For every agency the same rule moved TTC firsts
 * from morning to afternoon where the morning runs a slightly shorter regular pattern (134 Sunday: 31 of 33 stops).
 */
const FULL_ROUTE_FIRST_ROUTES: Readonly<Record<string, readonly string[]>> = { decatur: ['10'] }; // Decatur 52
export const readsFullRouteFirst = (slug: string, routeIds: Iterable<string>): boolean => [...routeIds].some(id => FULL_ROUTE_FIRST_ROUTES[slug]?.includes(id));

/**
 * CIV-6783 (Atlas-Internal#2013): the first bus that runs a route's whole line, where the day opens with short trips (Decatur
 * 52: 33 stops at 5:45 AM, then the 48-stop line from 6:15). The rows give each direction's first full-route bus but can't say
 * what the earlier trips are, so the timetable checks: a time is given only where every earlier trip is short. MBTA 60's rows
 * say 12:30 PM after a morning of normal trips, so it gets none. None either without trip directions, or with no trip then.
 */
export function fullRouteFirstsOf(t: Pick<TimetableIndex, 'routes' | 'trips' | 'tripDirections'>, routeIds: Iterable<string>, day: DayType, firsts: ReadonlyMap<number, number | null> | null): FullRouteFirsts {
  const dirs = t.tripDirections;
  const byDirection = new Map<number, number>();
  if (!firsts || !dirs || dirs.length !== t.trips.length) return { line: null, byDirection, shortBefore: [] };
  const want = new Set(routeIds);
  const routes = new Set(t.routes.flatMap(([id], i) => (want.has(id) ? [i] : [])));
  const own = t.trips.flatMap(([route, , mask, visits, start], i) => (start != null && routes.has(route) && mask & DAY_BIT[day] ? [{ dir: dirs[i], visits, start }] : []));
  const fullVisits = new Map([...firsts].map(([dir, at]) => [dir, Math.max(0, ...own.filter(x => x.dir === dir && x.start === at).map(x => x.visits))]));
  const isShort = (x: { dir: number; visits: number }) => x.visits < (fullVisits.get(x.dir) ?? 0) - TERMINAL_STOP_SLACK;
  for (const [dir, at] of firsts) if (at != null && fullVisits.get(dir)! > 0 && own.every(x => x.dir !== dir || x.start >= at || isShort(x))) byDirection.set(dir, at);
  const times = [...firsts.values()];
  const first = times.every(at => at != null) ? Math.min(...(times as number[])) : null;
  const line = first != null && [...fullVisits.values()].every(n => n > 0) && own.every(x => x.start >= first || isShort(x)) ? first : null;
  const shortBefore = own.filter(x => x.start < (byDirection.get(x.dir) ?? -Infinity)).sort((a, b) => a.start - b.start)
    .map(x => ({ dir: x.dir, start: x.start, stops: x.visits }));
  return { line, byDirection, shortBefore };
}

/**
 * CIV-6937 (Atlas-Internal#2153): a line whose first bus is a short trip, earlier than every direction's own first (Hamilton 26: a
 * 10-stop trip at 5:09 AM, beside 5:30 and 5:22). `firsts` is each direction's own first; the earliest of them is the line's first
 * full-route bus where the timetable bears it out: every trip before it is a short turn of its direction (SHORT_TURN_LEN_RATIO of the
 * day's longest trip's stops) and the new first bus is not. Null otherwise, and the line keeps its earlier bus: Omaha 4's
 * runs every stop, and TTC 35's 5:03 all but one.
 */
export function firstsPastShortTrips(t: Pick<TimetableIndex, 'routes' | 'trips' | 'tripDirections'>, routeIds: Iterable<string>, day: DayType, firsts: ReadonlyMap<number, number>): FullRouteFirsts | null {
  const dirs = t.tripDirections;
  if (!firsts.size || !dirs || dirs.length !== t.trips.length) return null;
  const { own, isShort } = dayTripsByLength(t, dirs, routeIds, day);
  const line = Math.min(...firsts.values());
  const before = own.filter(x => x.start < line);
  if (!before.length || !before.every(isShort) || !own.some(x => x.start === line && firsts.get(x.dir) === line && !isShort(x))) return null;
  const shortBefore = own.filter(x => x.start < (firsts.get(x.dir) ?? -Infinity) && isShort(x)).sort((a, b) => a.start - b.start);
  return { line, byDirection: firsts, shortBefore };
}

/** A route's trips on a day by direction, and whether one is a short turn of its direction's longest (SHORT_TURN_LEN_RATIO of its stops). */
function dayTripsByLength(t: Pick<TimetableIndex, 'routes' | 'trips'>, dirs: readonly (number | null)[], routeIds: Iterable<string>, day: DayType) {
  const own = tripsOf(t, routeIds, day).map(i => ({ trip: i, dir: dirs[i] as number, stops: t.trips[i][3], start: t.trips[i][4] as number }));
  const longest = new Map<number, number>();
  for (const x of own) longest.set(x.dir, Math.max(longest.get(x.dir) ?? 0, x.stops));
  return { own, isShort: (x: { dir: number; stops: number }) => x.stops < longest.get(x.dir)! * SHORT_TURN_LEN_RATIO };
}

/** CIV-6970: what a route's rows say of its first bus: the line's and each direction's, null where they say it only by the hour. */
export interface RowFirsts { line: number | null; directions: Array<[direction: number, first: number | null]> }

/**
 * CIV-6956, CIV-6970 (Atlas-Internal#2162, #2169; Ryan's CIV-4165: "counting only buses that run the whole route"): where exactly one trip
 * leaves a direction before its first full-route bus, and that trip is a short turn, the direction starts at the full-route bus and the
 * short trip is named (GO 65: 8:35 AM, past a 7-stop 7:07). Read from the timetable: the rows miss some of those buses. Left as they are:
 * a direction with more short trips first (they can be its regular early service, CTA 53A on Sunday), one whose lone trip runs a
 * branch of its own more than once that day (London 13 on Saturday), one whose longer trip doesn't show what the
 * whole route is (showsWholeRoute: CTtransit 272 on Saturday, MBTA B), one whose lone trip is the night before's last (TransLink N24 on Saturday), and one that
 * already gives neither bus. The line follows by firstsPastShortTrips' own test; where it can't, nothing moves and `stuck` says which firsts are short (London 10 on Saturday). Null when there is nothing to move or name; `moved` holds each such direction.
 */
export function firstsPastLoneShortTrips(t: Pick<TimetableIndex, 'routes' | 'trips' | 'tripDirections' | 'shortTurns' | 'loneRuns' | 'fullStarts'>, routeIds: readonly string[], day: DayType, rows: RowFirsts): FullRouteFirsts | null {
  const dirs = t.tripDirections;
  if (!dirs || dirs.length !== t.trips.length || !t.shortTurns) return null;
  const { own, isShort } = dayTripsByLength(t, dirs, routeIds, day);
  if (!own.length) return null;
  // The first an answer gives today (withTimetableFirst): the rows' own, or the timetable's where they have only the hour or miss a bus before 5 AM.
  const shown = (first: number | null, starts: readonly number[]) => {
    const earliest = dayFirstAfterNightTail(starts) ?? Math.min(...starts);
    return first == null || (earliest < first && earliest < SPARKLINE_START_HOUR * 60 && !startsMayBeNightTail(starts)) ? earliest : first;
  };
  /** Whether a direction's longest trips show what the whole route is: they run more than once on some day type or, on a small day, once on another too. */
  const showsWholeRoute = (dir: number, longest: number, trips: number) => {
    const runs = (d: DayType) => tripsOf(t, routeIds, d).filter(i => dirs[i] === dir && t.trips[i][3] >= longest * SHORT_TURN_LEN_RATIO).length;
    const others = (Object.keys(DAY_BIT) as DayType[]).filter(d => d !== day).map(runs);
    return runs(day) > 1 || others.some(n => n > 1) || (trips < LONE_LONG_TRIP_DAY_TRIPS && others.includes(1));
  };
  const shortTurns = new Set(t.shortTurns), alone = new Set<number>();
  for (let k = 0; k < (t.loneRuns?.length ?? 0); k += 2) if (t.loneRuns![k + 1] & DAY_BIT[day]) alone.add(t.loneRuns![k]);
  const said = new Map(rows.directions);
  const startPlace = new Map(t.fullStarts), startsAt = new Map<number, string | null>();
  const now = new Map<number, number>(), moved = new Map<number, number>(), moves: StuckFirst[] = [], stuck: StuckFirst[] = [];
  for (const dir of new Set(own.map(x => x.dir))) {
    const mine = own.filter(x => x.dir === dir).sort((a, b) => a.start - b.start), starts = mine.map(x => x.start), today = shown(said.get(dir) ?? null, starts);
    now.set(dir, today);
    const fullTrip = mine.find(x => !isShort(x))!, full = fullTrip.start, before = mine.filter(x => x.start < full);
    if (!said.has(dir) || before.length !== 1 || (today !== before[0].start && today !== full)) continue;
    // A branch counts as full-route where it runs more than once that day. One that doesn't still stays where no full-route bus does either.
    if (today !== full && !shortTurns.has(before[0].trip) && (!alone.has(before[0].trip) || mine.every(x => isShort(x) || alone.has(x.trip)))) continue;
    if (before[0].start < PERIOD_MINUTES.amPeak.start && full >= MINUTES_PER_DAY) continue; // the night before's last bus
    if (!showsWholeRoute(dir, Math.max(...mine.map(x => x.stops)), mine.length)) continue;
    const short = { dir, start: before[0].start, stops: before[0].stops, full };
    // It may be the night before's last (Cincinnati 78's 3:50 AM on weekdays), so nothing moves past it, but it is short either way.
    if (startsMayBeNightTail(starts)) {
      if (today !== full) stuck.push(short);
      continue;
    }
    now.set(dir, full);
    moved.set(dir, full);
    startsAt.set(dir, startPlace.get(fullTrip.trip) ?? null);
    if (today !== full) moves.push(short);
  }
  if (!moved.size && !stuck.length) return null;
  // The line's first where it is one of them: the first an answer shows, which can come after a bus the rows miss (London 10 on Saturday).
  const stuckFields = (): Pick<FullRouteFirsts, 'stuck' | 'stuckLine'> => {
    if (!stuck.length) return {};
    const lineFirst = shown(rows.line, own.map(x => x.start)), fulls = own.filter(x => !isShort(x)).map(x => x.start), at = stuck.find(x => x.start === lineFirst);
    return { stuck, ...(at && !fulls.includes(lineFirst) ? { stuckLine: { ...at, full: Math.min(...fulls.filter(s => s > lineFirst)) } } : {}) };
  };
  const line = Math.min(...now.values());
  if (own.some(x => x.start < line)) {
    const past = firstsPastShortTrips(t, routeIds, day, now);
    if (past && moved.size) return { ...past, moved: new Set(moved.keys()), startsAt, ...stuckFields() };
    if (shown(rows.line, own.map(x => x.start)) < line) {
      stuck.push(...moves);
      for (const { dir } of moves) moved.delete(dir);
    }
  }
  const shortBefore = own.filter(x => x.start < (moved.get(x.dir) ?? -Infinity)).sort((a, b) => a.start - b.start);
  return { line: null, byDirection: moved, shortBefore, moved: new Set(moved.keys()), startsAt, ...stuckFields() };
}

/** CIV-3557: a leg a reported feed problem names: [trip, from position, to position, minutes allowed, km]. */
export type FlaggedLeg = [trip: number, from: number, to: number, minutes?: number, km?: number];

/** One trip from a `from` place to a later `to` place: its route, headsign, departure and minutes. */
export interface TimetableRun {
  route: string; routeId: string; headsign: string | null; start: number; minutes: number;
  /** CIV-3557: the run passes a leg whose scheduled time the agency's feed has wrong (TimetableIndex.flagged). */
  flagged?: true;
  /** CIV-6221: the run's departure or arrival time is one Atlas worked out (TimetableIndex.estimated). */
  estimated?: true;
  /** CIV-3557: those legs' minutes allowed and km, where the timetable has them. */
  flaggedLegs?: Array<{ minutes: number; km: number }>;
}

type Visit = { trip: number; pos: number; dep: number; arr: number };

/** #1654: each trip's no-pickup positions (Timetable.noPickup), worked out once per index. */
const noPickupMemo = new WeakMap<object, Map<number, Set<number>>>();
export function noPickupOf(index: Pick<TimetableIndex, 'noPickup'>): Map<number, Set<number>> | null {
  if (!index.noPickup?.length) return null;
  let m = noPickupMemo.get(index);
  if (!m) {
    m = new Map();
    for (let k = 0; k < index.noPickup.length; k += 2) (m.get(index.noPickup[k]) ?? m.set(index.noPickup[k], new Set()).get(index.noPickup[k])!).add(index.noPickup[k + 1]);
    noPickupMemo.set(index, m);
  }
  return m;
}
/** CIV-6221: each trip's estimated positions (TimetableIndex.estimated), worked out once per index, as noPickupOf reads its pairs. */
const estimatedMemo = new WeakMap<object, Map<number, Set<number>>>();
function estimatedOf(index: Pick<TimetableIndex, 'estimated'>): Map<number, Set<number>> | null {
  if (!index.estimated?.length) return null;
  let m = estimatedMemo.get(index);
  if (!m) {
    m = new Map();
    for (let k = 0; k < index.estimated.length; k += 2) (m.get(index.estimated[k]) ?? m.set(index.estimated[k], new Set()).get(index.estimated[k])!).add(index.estimated[k + 1]);
    estimatedMemo.set(index, m);
  }
  return m;
}
const visitEstimated = (est: Map<number, Set<number>> | null, v: Visit) => !!est?.get(v.trip)?.has(v.pos);
export const visitsOf = (list: readonly number[] | undefined): Visit[] => {
  const out: Visit[] = [];
  for (let i = 0; list && i < list.length; i += 4) out.push({ trip: list[i], pos: list[i + 1], dep: list[i + 2], arr: list[i + 3] });
  return out;
};

/**
 * Every trip on the day type that stops at a `from` place and later at a `to` place: its first visit to a `from` place,
 * then its first later visit to a `to` place with no earlier arrival, as stopToStop reads a schedule (CIV-1650).
 */
export function tripsBetween(index: TimetableIndex, visitsAt: (place: string) => readonly number[] | undefined, from: Iterable<string>, to: Iterable<string>, day: DayType, routeIds?: ReadonlySet<string>): TimetableRun[] {
  const bit = DAY_BIT[day];
  const keep = (trip: number) => { const t = index.trips[trip]; return !!t && (t[2] & bit) !== 0 && (!routeIds || routeIds.has(index.routes[t[0]][0])); };
  const firstFrom = new Map<number, Visit>();
  for (const p of from) for (const v of visitsOf(visitsAt(p))) if (keep(v.trip) && (!firstFrom.has(v.trip) || v.pos < firstFrom.get(v.trip)!.pos)) firstFrom.set(v.trip, v);
  const firstTo = new Map<number, Visit>();
  for (const p of to) for (const v of visitsOf(visitsAt(p))) {
    const a = firstFrom.get(v.trip);
    if (!a || v.pos <= a.pos) continue;
    const seen = firstTo.get(v.trip);
    if (!seen || v.pos < seen.pos) firstTo.set(v.trip, v);
  }
  const legs = new Map<number, Array<[number, number, number?, number?]>>();
  for (const [trip, a, b, minutes, km] of index.flagged ?? []) (legs.get(trip) ?? legs.set(trip, []).get(trip)!).push([a, b, minutes, km]);
  const runs: TimetableRun[] = [];
  const estimated = estimatedOf(index);
  for (const [trip, b] of firstTo) {
    const a = firstFrom.get(trip)!;
    // The same minute counts: whole-minute files give neighbouring stops one time (TransLink 618 lost 10 of 12 buses), and `pos` already says which comes first.
    if (!(b.arr >= a.dep)) continue;
    const [r, h] = index.trips[trip];
    const passed = (legs.get(trip) ?? []).filter(([from, to]) => from >= a.pos && to <= b.pos);
    const measured = passed.flatMap(([, , minutes, km]) => (minutes != null && km != null ? [{ minutes, km }] : []));
    runs.push({ route: index.routes[r][1], routeId: index.routes[r][0], headsign: h >= 0 ? index.headsigns[h] : null, start: a.dep, minutes: b.arr - a.dep, ...(visitEstimated(estimated, a) || visitEstimated(estimated, b) ? { estimated: true as const } : {}), ...(passed.length ? { flagged: true as const } : {}), ...(measured.length ? { flaggedLegs: measured } : {}) });
  }
  return runs.sort((x, y) => x.start - y.start);
}

/**
 * Every departure from the places on the day type: each trip's first visit there that has a later stop to go to. With
 * `routeIds`, only trips on those routes (#2227, #2228: a platform's own routes, or the one route asked for).
 */
export function departuresFrom(index: TimetableIndex, visitsAt: (place: string) => readonly number[] | undefined, places: Iterable<string>, day: DayType, routeIds?: ReadonlySet<string> | null): Array<{ start: number; headsign: string | null; route: string | null; direction?: number; estimated?: true }> {
  const bit = DAY_BIT[day];
  const first = new Map<number, Visit>();
  const noPickup = noPickupOf(index);
  const estimated = estimatedOf(index);
  for (const p of places) for (const v of visitsOf(visitsAt(p))) {
    const t = index.trips[v.trip];
    if (!t || (t[2] & bit) === 0 || v.pos >= t[3] - 1) continue;
    // #1654: a visit where riders can't board is an arrival, not a departure.
    if (noPickup?.get(v.trip)?.has(v.pos)) continue;
    if (routeIds && !routeIds.has(index.routes[t[0]]?.[0] ?? '')) continue;
    if (!first.has(v.trip) || v.pos < first.get(v.trip)!.pos) first.set(v.trip, v);
  }
  return [...first.entries()].map(([trip, v]) => { const h = index.trips[trip][1]; return { start: v.dep, headsign: h >= 0 ? index.headsigns[h] : null, route: index.routes[index.trips[trip][0]]?.[1] ?? null, ...(index.tripDirections ? { direction: index.tripDirections[trip] } : {}), ...(visitEstimated(estimated, v) ? { estimated: true as const } : {}) }; }).sort((a, b) => a.start - b.start);
}

/** CIV-7530: every time people can board one of the routes' trips at a place that day: each of a trip's calls there, as a loop can call twice (departuresFrom gives its first). */
export function boardingsAt(index: TimetableIndex, visits: readonly number[] | undefined, day: DayType, routeIds: ReadonlySet<string>): Array<{ trip: number; at: number; direction?: number }> {
  const closed = noPickupOf(index);
  return [...visitsOf(visits)].filter(v => { const t = index.trips[v.trip]; return t && (t[2] & DAY_BIT[day]) !== 0 && v.pos < t[3] - 1 && routeIds.has(index.routes[t[0]]?.[0] ?? '') && !closed?.get(v.trip)?.has(v.pos); })
    .map(v => ({ trip: v.trip, at: v.dep, ...(index.tripDirections ? { direction: index.tripDirections[v.trip] } : {}) }));
}

/** CIV-7530: each trip's first position people can board it at (0 unless its first stops only let people off). */
export function firstOpenCall(index: Pick<TimetableIndex, 'noPickup'>): (trip: number) => number {
  const closed = noPickupOf(index);
  return trip => { const shut = closed?.get(trip); let pos = 0; while (shut?.has(pos)) pos++; return pos; };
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

/**
 * CIV-4433: every arrival at the places on the day type, departuresFrom's twin for transfer_waits: each trip's first visit
 * there that has an earlier stop to come from (a trip starting here brings no one). With `routeIds`, only those routes.
 */
export function arrivalsAt(index: TimetableIndex, visitsAt: (place: string) => readonly number[] | undefined, places: Iterable<string>, day: DayType, routeIds?: ReadonlySet<string> | null): Array<{ arrive: number; headsign: string | null }> {
  const bit = DAY_BIT[day];
  const first = new Map<number, Visit>();
  for (const p of places) for (const v of visitsOf(visitsAt(p))) {
    const t = index.trips[v.trip];
    if (!t || (t[2] & bit) === 0 || v.pos < 1) continue;
    if (routeIds && !routeIds.has(index.routes[t[0]]?.[0] ?? '')) continue;
    if (!first.has(v.trip) || v.pos < first.get(v.trip)!.pos) first.set(v.trip, v);
  }
  return [...first.entries()].map(([trip, v]) => { const h = index.trips[trip][1]; return { arrive: v.arr, headsign: h >= 0 ? index.headsigns[h] : null }; }).sort((a, b) => a.arrive - b.arrive);
}

/**
 * One agency's timetable from its main feed and its supplemental feeds (agencyFeeds.ts), as their trips are merged:
 * places, routes and headsigns renumbered, each trip's day mask kept. The day names are the main feed's.
 */
export function mergeTimetables(main: Timetable, extra: Timetable): Timetable {
  // Each route keeps the feed it came from, so a place is matched feed by feed as the local tool matched it (tripData.ts).
  const routeFeeds = main.routeFeeds ? [...main.routeFeeds] : main.routes.map(() => 0);
  const feed = Math.max(0, ...routeFeeds) + 1;
  const out: Timetable = { ...main, places: [...main.places], routes: [...main.routes], routeFeeds, headsigns: [...main.headsigns], trips: [...main.trips] };
  // #1568: km is measured for the whole agency only when every feed's timetable measured it.
  if (!extra.kmMeasured) delete out.kmMeasured;
  const index = <T>(list: T[], key: (x: T) => string) => new Map(list.map((x, i) => [key(x), i]));
  const places = index(out.places, x => x), routes = index(out.routes, x => x[0]), headsigns = index(out.headsigns, x => x);
  const add = <T>(list: T[], map: Map<string, number>, k: string, v: T) => { let i = map.get(k); if (i == null) { i = list.length; list.push(v); map.set(k, i); } return i; };
  const p = extra.places.map(x => add(out.places, places, x, x));
  const r = extra.routes.map(x => { const n = out.routes.length; const i = add(out.routes, routes, x[0], x); if (i === n) routeFeeds.push(feed); return i; });
  const h = extra.headsigns.map(x => add(out.headsigns, headsigns, x, x));
  const tripBase = out.trips.length;
  for (const [route, head, mask, v, km] of extra.trips) {
    const visits = v.slice();
    for (let k = 0; k < visits.length; k += 3) visits[k] = p[visits[k]];
    out.trips.push(km == null ? [r[route], head >= 0 ? h[head] : -1, mask, visits] : [r[route], head >= 0 ? h[head] : -1, mask, visits, km]);
  }
  // CIV-3557: the supplemental feed's flagged legs, on its trips' new numbers.
  const flagged: FlaggedLeg[] = [...(main.flagged ?? []), ...(extra.flagged ?? []).map(([t, ...rest]) => [t + tripBase, ...rest] as FlaggedLeg)];
  if (flagged.length) out.flagged = flagged;
  // #1654: the supplemental feed's no-pickup visits, on its trips' new numbers.
  const noPickup = [...(main.noPickup ?? []), ...(extra.noPickup ?? []).map((x, k) => (k % 2 === 0 ? x + tripBase : x))];
  if (noPickup.length) out.noPickup = noPickup;
  // CIV-6221: the supplemental feed's estimated visits, on its trips' new numbers.
  const estimated = [...(main.estimated ?? []), ...(extra.estimated ?? []).map((x, k) => (k % 2 === 0 ? x + tripBase : x))];
  if (estimated.length) out.estimated = estimated;
  // #1595: each trip's direction, only where both feeds' timetables have them (a trip without one would shift the rest).
  if (main.tripDirections && extra.tripDirections) out.tripDirections = [...main.tripDirections, ...extra.tripDirections];
  else delete out.tripDirections;
  // CIV-4513: the supplemental feed's child stops, on its trips' new numbers.
  if (main.childStops || extra.childStops) {
    const childStops: Record<string, number[]> = {};
    for (const [stop, pairs] of Object.entries(main.childStops ?? {})) childStops[stop] = pairs.slice();
    for (const [stop, pairs] of Object.entries(extra.childStops ?? {})) {
      const list = (childStops[stop] ??= []);
      for (let k = 0; k < pairs.length; k += 2) list.push(pairs[k] + tripBase, pairs[k + 1]);
    }
    out.childStops = childStops;
  }
  for (const d of Object.keys(out.days) as DayType[]) out.days[d] ??= extra.days[d];
  // CIV-7293: the supplemental feed's own dates, under its feed number; without them in both, none are known.
  if (main.datesRead && extra.datesRead) { out.datesRead = [...main.datesRead]; out.datesRead[feed] = extra.datesRead[0]; }
  else delete out.datesRead;
  return out;
}

/** CIV-4446: one route's scheduled service on a day type, from the timetable index. */
export interface RouteServiceAmount {
  /** Trips that day, each departure once (a frequency-based trip is one per expanded start). */
  trips: number;
  /** Each trip's first departure to its last arrival, summed (in service only: no layover or trips to the garage). */
  tripMinutes: number;
  /** Each trip's km along its shape, summed, over the trips that have one. */
  km: number;
  /** Trips with no shape to measure, left out of km. */
  tripsWithoutKm: number;
}

/**
 * CIV-4446: each route's service amounts on a day type, keyed by route id. Null for an index released before service
 * amounts (its trips carry no last arrival).
 */
export function serviceAmountsOf(index: Pick<TimetableIndex, 'routes' | 'trips'>, day: DayType): Map<string, RouteServiceAmount> | null {
  if (!index.trips.some(t => t[5] != null)) return null;
  const bit = DAY_BIT[day];
  const out = new Map<string, RouteServiceAmount>();
  for (const [r, , mask, , first, last, km] of index.trips) {
    if (!(mask & bit) || first == null || last == null) continue;
    const id = index.routes[r][0];
    const a = out.get(id) ?? out.set(id, { trips: 0, tripMinutes: 0, km: 0, tripsWithoutKm: 0 }).get(id)!;
    a.trips++;
    a.tripMinutes += last - first;
    if (km == null) a.tripsWithoutKm++; else a.km += km;
  }
  return out;
}
