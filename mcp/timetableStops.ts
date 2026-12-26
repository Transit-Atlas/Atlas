/**
 * CIV-7322 (Atlas-Internal#2303): a route's stops read from the agency's published timetable, for a direction whose rows carry no stop
 * list. A row gets one only where two of its stops have an all-day figure, so a route with a trip or two each way (Redwood Coast 199,
 * River Valley 421) answered with no stops and no starting stop, while the timetable that gives its first and last trips has both.
 */
import type { DayType } from '../shared/rules/days';
import { DAY_BIT, shardFor } from '../shared/timetable';
import type { ShapeProperties } from '../shared/cardTypes';
import { currentStore, rowDayTrips } from './atlasData';
import type { TimetablePattern, TimetableStops } from './atlasData/timetablePatterns';
import { MAX_SHARD_READS } from './tripData';

type WithStops = { directionId?: unknown; stopOrder?: unknown };
const hasList = (row: WithStops) => Array.isArray(row.stopOrder) && row.stopOrder.length > 1;

/** The directions none of whose rows with trips that day carry a stop list (a row with none is never listed, stopsInOrderOf). */
export function directionsWithoutStops(rows: readonly WithStops[]): Set<number> {
  const listed = new Set(rows.filter(r => hasList(r) && rowDayTrips(r as ShapeProperties) > 0).map(r => Number(r.directionId ?? 0)));
  return new Set(rows.map(r => Number(r.directionId ?? 0)).filter(d => !listed.has(d)));
}

/** Those directions' stop patterns that day, most-run first; null where every direction has a list, or the timetable can't tell. */
export async function timetableStopsFor(slug: string, routeIds: readonly string[], day: DayType, rows: readonly WithStops[]): Promise<TimetableStops | null> {
  const wanted = directionsWithoutStops(rows), store = currentStore();
  if (!wanted.size) return null;
  const index = (await store.timetableIndex?.(slug)) ?? null;
  if (!index?.tripDirections || !store.timetableShard) return null;
  const own = new Set(routeIds), stops = ((await store.stops(slug)) ?? []), served = stops.filter(s => s.routeIds.some(id => own.has(id)));
  // A place is the parent station where the stop has one, as the timetable files it.
  const places = [...new Set(served.map(s => s.parent ?? s.id))], shards = [...new Set(places.map(p => shardFor(index, p)))];
  if (!places.length || shards.length > MAX_SHARD_READS) return null;
  const loaded = new Map(await Promise.all(shards.map(async n => [n, (await store.timetableShard!(slug, n)) ?? {}] as const)));
  const visits = new Map<number, Array<[seq: number, place: string]>>();
  for (const place of places) {
    const at = loaded.get(shardFor(index, place))?.[place] ?? [];
    for (let i = 0; i < at.length; i += 4) {
      const trip = index.trips[at[i]];
      if (!trip || !(trip[2] & DAY_BIT[day]) || !own.has(index.routes[trip[0]][0]) || !wanted.has(index.tripDirections[at[i]])) continue;
      (visits.get(at[i]) ?? visits.set(at[i], []).get(at[i])!).push([at[i + 1], place]);
    }
  }
  const patterns = new Map<string, TimetablePattern>(), signs = new Map<string, Map<string | null, number>>();
  for (const [trip, list] of visits) {
    // A trip some of whose stops aren't among those read would give a list with a gap in it.
    if (list.length !== index.trips[trip][3] || list.length < 2) continue;
    const stopOrder = list.sort((a, b) => a[0] - b[0]).map(([, place]) => place), directionId = index.tripDirections[trip], key = `${directionId}|${stopOrder.join('|')}`;
    const same = patterns.get(key);
    if (same) same.departuresInDay++; else patterns.set(key, { directionId, stopOrder, departuresInDay: 1, headsign: null });
    const sign = index.headsigns[index.trips[trip][1]] || null, count = signs.get(key) ?? signs.set(key, new Map()).get(key)!;
    count.set(sign, (count.get(sign) ?? 0) + 1);
  }
  if (!patterns.size) return null;
  for (const [key, count] of signs) patterns.get(key)!.headsign = [...count].sort((a, b) => b[1] - a[1])[0][0];
  const names = new Map(served.map(s => [s.parent ?? s.id, s.name]));
  for (const s of stops) if (names.has(s.id)) names.set(s.id, s.name);
  return { patterns: [...patterns.values()].sort((a, b) => b.departuresInDay - a.departuresInDay || b.stopOrder.length - a.stopOrder.length || a.directionId - b.directionId), names };
}
