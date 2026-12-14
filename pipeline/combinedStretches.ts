/**
 * CIV-1092: shared stretches, where several route numbers run together, read as one combined service (the corridors
 * prototype, re-ported from parked/corridors-v2 onto the shared combining code). Ryan, 2026-10-28: "the colours on the
 * map are based on the combined frequencies where applicable instead of just each route individually"; on 2026-10-29
 * he picked "1": a Settings switch, "Combine shared stretches", off by default.
 *
 * A stretch is a run of at least COMBINED_STRETCH_MIN_STOPS stops in a row that at least COMBINED_STRETCH_MIN_ROUTES
 * route numbers serve in the same direction, each to the same next stop. It is read from the agency's timetable (the
 * same file and day the MCP reads) with the MCP's combined_frequency reading: every trip that stops at each of its
 * stops in turn, trips in the same minute as one (departureMerge, CIV-5146), the typical wait of the merged list
 * (pooledReadingInWindow), and where the list is too uneven for one figure, its longest wait; never worse than its best
 * route alone. Route values never read this.
 */
import { pooledReadingInWindow } from './stopPools.js';
import { clipLineBetweenPositions } from './geometry.js';
import { departureMerge, heldToBestPart } from '../shared/combinedService.js';
import { DAY_BIT, VISIT_FIELDS, splitTimetable, type Timetable } from '../shared/timetable.js';

const visitsOf = (list: readonly number[] | undefined) => {
  const out: Array<{ trip: number; pos: number; dep: number }> = [];
  for (let i = 0; list && i < list.length; i += 4) out.push({ trip: list[i], pos: list[i + 1], dep: list[i + 2] });
  return out;
};
import { PERIOD_KEYS, PERIOD_MINUTES, type PeriodKey } from '../shared/rules/periods.js';
import { COMBINED_STRETCH_MIN_ROUTES, COMBINED_STRETCH_MIN_STOPS } from '../shared/rules/frequency.js';
import { DAY_TYPES, type DayType } from '../shared/rules/days.js';

export type StretchWaits = Record<PeriodKey, number | null>;

/**
 * One period's reading: the wait drawn, whether it is the longest wait of an uneven list, whether it is a route's own
 * (the combined list read worse than one of its routes alone), and the departures it read.
 */
export interface StretchReading { wait: number | null; uneven: boolean; departures: number; trips: number; fromRoute?: true }

export interface CombinedStretch {
  /** Its places joined in travel order. */
  id: string;
  /** Its places (a stop's parent station, or the stop) in travel order, at least COMBINED_STRETCH_MIN_STOPS. */
  places: string[];
  /** The route numbers sharing every link of it, sorted. */
  routes: string[];
  /** The feed route ids behind those numbers, sorted. */
  routeIds: string[];
  /** The combined reading per period. */
  periods: Record<PeriodKey, StretchReading>;
  /** Each route number's own reading on the same stops, per period. */
  routePeriods: Record<string, Record<PeriodKey, StretchReading>>;
  /** The departures read (minutes after midnight of the service day), all routes, sorted. */
  starts: number[];
}

/** One period's reading of trips leaving at `starts`, as combined_frequency reads it (mcp/tripData.ts combinedReading). */
export function stretchReading(starts: readonly number[], start: number, end: number): StretchReading {
  const r = pooledReadingInWindow(starts, start, end);
  const { trips, departures } = departureMerge(starts, start, end);
  const wait = r.value != null ? Math.round(r.value) : r.worstWait;
  return { wait, uneven: r.value == null && r.worstWait != null, departures, trips };
}

const readings = (starts: readonly number[]) =>
  Object.fromEntries(PERIOD_KEYS.map(k => [k, stretchReading(starts, PERIOD_MINUTES[k].start, PERIOD_MINUTES[k].end)])) as Record<PeriodKey, StretchReading>;

/**
 * The combined reading, never worse than its best route alone: adding a route's trips can't make anyone wait longer, so
 * where the merged list reads worse, the best route's own wait is drawn (heldToBestPart, Atlas-Internal#1686).
 */
function combinedReadings(starts: readonly number[], own: ReadonlyArray<Record<PeriodKey, StretchReading>>): Record<PeriodKey, StretchReading> {
  const out = readings(starts);
  for (const k of PERIOD_KEYS) {
    const held = heldToBestPart(out[k].wait, own.map(o => o[k].wait));
    if (held.fromPart) out[k] = { ...out[k], wait: held.wait, uneven: false, fromRoute: true };
  }
  return out;
}

/** The waits drawn, per period. */
export const stretchWaits = (periods: Record<PeriodKey, StretchReading>): StretchWaits =>
  Object.fromEntries(PERIOD_KEYS.map(k => [k, periods[k].wait])) as StretchWaits;

/** Every shared stretch on the day type, sorted by id. */
export function findCombinedStretches(timetable: Timetable, day: DayType): CombinedStretch[] {
  const bit = DAY_BIT[day];
  // One shard holding every place: each place's visits as [trip, position, departure, arrival].
  const { shards: [all] } = splitTimetable(timetable, undefined, Infinity);
  const visitsAt = (place: string) => all.places[place];

  // Each link (a place to the next place a trip stops at) and the route numbers that run it.
  const linkRoutes = new Map<string, Set<string>>();
  const linkRouteIds = new Map<string, Set<string>>();
  const tripLinks: string[][] = [];
  for (const [r, , mask, visits] of timetable.trips) {
    if ((mask & bit) === 0) continue;
    const [routeId, name] = timetable.routes[r];
    const links: string[] = [];
    for (let k = 0; k + VISIT_FIELDS < visits.length; k += VISIT_FIELDS) {
      const a = timetable.places[visits[k]], b = timetable.places[visits[k + VISIT_FIELDS]];
      if (a === b) continue;
      const link = `${a}>${b}`;
      links.push(link);
      (linkRoutes.get(link) ?? linkRoutes.set(link, new Set()).get(link)!).add(name);
      (linkRouteIds.get(link) ?? linkRouteIds.set(link, new Set()).get(link)!).add(routeId);
    }
    tripLinks.push(links);
  }

  // Runs of links along a trip that the same route numbers share, long enough to be a stretch.
  const keyOf = (link: string) => [...linkRoutes.get(link)!].sort().join('|');
  const runs = new Map<string, { links: string[]; key: string }>();
  for (const links of tripLinks) {
    for (let i = 0; i < links.length;) {
      const key = keyOf(links[i]);
      let j = i + 1;
      while (j < links.length && keyOf(links[j]) === key) j++;
      if (linkRoutes.get(links[i])!.size >= COMBINED_STRETCH_MIN_ROUTES && j - i + 1 >= COMBINED_STRETCH_MIN_STOPS) {
        const run = links.slice(i, j);
        runs.set(run.join(','), { links: run, key });
      }
      i = j;
    }
  }
  // A trip that starts or ends inside a stretch yields part of it; keep the whole one.
  const found = [...runs.values()];
  const kept = found.filter(r => !found.some(o => o !== r && o.key === r.key && o.links.length > r.links.length
    && `,${o.links.join(',')},`.includes(`,${r.links.join(',')},`)));

  const out: CombinedStretch[] = [];
  for (const { links, key } of kept) {
    const places = [links[0].split('>')[0], ...links.map(l => l.split('>')[1])];
    const routeIds = [...new Set(links.flatMap(l => [...linkRouteIds.get(l)!]))].sort();
    // Every trip that stops at each of the stretch's stops in turn, from its first departure there: a trip that skips
    // one (an express) is no departure for a rider at that stop, so it isn't counted (Strategy's count 5).
    const between: Array<{ route: string; start: number }> = [];
    for (const v of visitsOf(visitsAt(places[0]))) {
      const t = timetable.trips[v.trip];
      if ((t[2] & bit) === 0) continue;
      const visits = t[3];
      if (!places.every((p, i) => timetable.places[visits[(v.pos + i) * VISIT_FIELDS]] === p)) continue;
      if (!(visits[(v.pos + places.length - 1) * VISIT_FIELDS + 2] > v.dep)) continue;
      between.push({ route: timetable.routes[t[0]][1], start: v.dep });
    }
    if (!between.length) continue;
    const routes = key.split('|');
    const routePeriods: Record<string, Record<PeriodKey, StretchReading>> = {};
    for (const name of routes) routePeriods[name] = readings(between.filter(t => t.route === name).map(t => t.start));
    const starts = between.map(t => t.start).sort((a, b) => a - b);
    out.push({ id: places.join('>'), places, routes, routeIds, periods: combinedReadings(starts, Object.values(routePeriods)), routePeriods, starts });
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** A published route line: what a stretch is drawn along. */
export interface RouteLineFeature {
  geometry: { type: string; coordinates: unknown };
  properties: { routeId?: unknown; day?: unknown; stopOrder?: unknown; stopPositions?: unknown };
}

/**
 * Each stretch as a map line, drawn along a published line of one of its routes that stops at every stretch place in
 * order, clipped from the first to the last (so it lies on the drawn route line, 4ac3cbda8). A stretch no route line
 * covers is left out rather than drawn as a straight line where no vehicle runs. `placeOf` maps a stop to its place.
 */
export function stretchFeatures(stretches: readonly CombinedStretch[], lines: readonly RouteLineFeature[], day: DayType, placeOf: (stopId: string) => string) {
  const out: Array<{ type: 'Feature'; geometry: { type: 'LineString'; coordinates: number[][] }; properties: Record<string, unknown> }> = [];
  const onDay = lines.filter(f => f.geometry.type === 'LineString' && f.properties.day === day && Array.isArray(f.properties.stopOrder));
  for (const s of stretches) {
    const ids = new Set(s.routeIds);
    let line: number[][] | null = null;
    for (const f of onDay) {
      if (!ids.has(String(f.properties.routeId))) continue;
      const order = (f.properties.stopOrder as string[]).map(placeOf);
      const positions = f.properties.stopPositions as number[] | undefined;
      if (!positions || positions.length !== order.length) continue;
      const at: number[] = [];
      for (const p of s.places) {
        const i = order.indexOf(p, at.length ? at[at.length - 1] + 1 : 0);
        if (i < 0) break;
        at.push(i);
      }
      if (at.length !== s.places.length) continue;
      line = clipLineBetweenPositions(f.geometry.coordinates as number[][], positions[at[0]], positions[at[at.length - 1]]);
      if (line && line.length >= 2) break;
    }
    if (!line || line.length < 2) continue;
    out.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: line },
      properties: { isCorridor: true, corridorId: s.id, day, routeIds: s.routeIds, routeNames: s.routes, waits: stretchWaits(s.periods) },
    });
  }
  return out;
}

/** A stop's place as the timetable keeps it: a place itself, or a child stop's station (Timetable.childStops). */
export function placeOfStop(t: Timetable): (stopId: string) => string {
  const station = new Map<string, string>();
  for (const [stop, pairs] of Object.entries(t.childStops ?? {})) {
    const trip = t.trips[pairs[0]];
    if (trip) station.set(stop, t.places[trip[3][pairs[1] * VISIT_FIELDS]]);
  }
  return id => station.get(id) ?? id;
}

/** CIV-1092: an agency's stretch lines for every day type in one FeatureCollection (`<slug>-stretches.json`, agencyStretchesKey). */
export function agencyStretches(timetable: Timetable, lines: readonly RouteLineFeature[]) {
  const placeOf = placeOfStop(timetable);
  return { type: 'FeatureCollection' as const, features: DAY_TYPES.flatMap(day => stretchFeatures(findCombinedStretches(timetable, day), lines, day, placeOf)) };
}
