/**
 * CIV-2033 (Ryan picked 1, 2026-12-02: measure lateness like History, at the last stop passed, for every agency): one
 * route's timetable trips as the Live cloud reader needs them to measure a vehicle right now. The daily Studio Live job
 * writes one file per route (`<slug>-<route>-trips.json`, scripts/live/live-trip-times.ts) to the private Live bucket;
 * local-api/live-lateness.ts reads it with the vehicle's recent positions and measures with shared lastStopDelay, the
 * function History's analysis uses, so Live and History give the same figure for the same passage.
 *
 * Patterns are built as History builds them (scripts/live/live-segment-delay.ts patternFor): one per shape, its stops
 * from the shape's first trip, each placed along the shape, in order.
 */
import { buildShape, projectOntoShape } from './shapeProjection.js';
import { tripStopDelays, type ScheduledStopTime } from './stopDelay.js';
import { onTimeWindow } from './rules/live.js';
import { previousServiceDayStartEpoch, serviceDayStartEpoch, gtfsTimeToSec } from './liveVehicleDelay.js';
import { tidyStopName } from './liveStopName.js';
import { mapStopIdOf } from './liveStopIds.js';
import type { Pattern, PositionSample } from './segmentDelay.js';

/** History's vertex spacing for a pattern's shape (live-segment-delay.ts buildShape(…, 10)). */
export const TRIP_TIMES_SHAPE_DECIMATE_M = 10;

export interface RouteTripTimes {
  v: 1;
  agency: string;
  /** The route number riders know (route_short_name), as Live's cards name the route. */
  route: string;
  /** Stop id → its name. */
  stops: Record<string, string>;
  /** CIV-6504: stop id → the map's stop id, only where they differ (the TTC's Live timetable gives the map's id as stop_code,
   *  shared/liveStopIds.ts). The ids above stay the timetable's, as the vehicle feed reports them. */
  mapIds?: Record<string, string>;
  /** Shape id → the pattern: its shape's points ([lon, lat], decimated) and its stops along it ([stop id, metres]).
   *  `names`, where present, is this pattern's own timetable's names for stops whose name differs from `stops` above
   *  (the newest timetable's): a pattern kept from an older timetable keeps that timetable's names. */
  patterns: Record<string, { dir: number; pts: [number, number][]; stops: [string, number][]; names?: Record<string, string> }>;
  /** Trip id → its shape id and its stop departures ([stop id, seconds after the service day's start, timepoint 1/0]). */
  trips: Record<string, { p: string; t: [string, number, 0 | 1][] }>;
}

/** A route's file name: only plain route numbers (letters and digits), so a name always passes the Live files' filter. */
export function routeTripTimesFile(slug: string, route: string): string | null {
  return /^[a-z0-9-]+$/.test(slug) && /^[A-Za-z0-9]+$/.test(route) ? `${slug}-${route}-trips.json` : null;
}

type Row = Record<string, string>;

/** A trip's stop departures, grouped while reading stop_times.txt row by row (TTC's is too big to hold as rows). */
export type TimesByTrip = Map<string, { stopId: string; dep: number; tp: 0 | 1; seq: number }[]>;

/** Adds one stop_times.txt row to the grouping. */
export function addStopTime(times: TimesByTrip, st: Row): void {
  const time = st.departure_time || st.arrival_time;
  if (!time) return;
  const l = times.get(st.trip_id) ?? [];
  l.push({ stopId: st.stop_id, dep: gtfsTimeToSec(time), tp: st.timepoint === '1' ? 1 : 0, seq: Number(st.stop_sequence) });
  times.set(st.trip_id, l);
}

/** Every route's file from one timetable (routes, trips, stops, shapes rows and the grouped stop times). Routes with no shapes are left out. */
export function buildRouteTripTimes(
  slug: string,
  gtfs: { routes: Row[]; trips: Row[]; timesByTrip: TimesByTrip; stops: Row[]; shapes: Row[] },
  /** CIV-6504: the agency's liveTimetableStopCodes (shared/liveAgencyConfig.ts). */
  timetableStopCodes = false,
): RouteTripTimes[] {
  const shortOf = new Map(gtfs.routes.map(r => [r.route_id, (r.route_short_name || r.route_id).trim()]));
  const stopsById = new Map(gtfs.stops.map(s => [s.stop_id, s]));
  const timesByTrip = gtfs.timesByTrip;
  for (const l of timesByTrip.values()) l.sort((a, b) => a.seq - b.seq);
  const shapePts = new Map<string, { seq: number; lon: number; lat: number }[]>();
  for (const p of gtfs.shapes) {
    const l = shapePts.get(p.shape_id) ?? [];
    l.push({ seq: Number(p.shape_pt_sequence), lon: Number(p.shape_pt_lon), lat: Number(p.shape_pt_lat) });
    shapePts.set(p.shape_id, l);
  }
  const files = new Map<string, RouteTripTimes>();
  for (const trip of gtfs.trips) {
    const route = shortOf.get(trip.route_id);
    const times = timesByTrip.get(trip.trip_id);
    if (!route || !routeTripTimesFile(slug, route) || !times?.length || !trip.shape_id || !shapePts.has(trip.shape_id)) continue;
    let f = files.get(route);
    if (!f) { f = { v: 1, agency: slug, route, stops: {}, patterns: {}, trips: {} }; files.set(route, f); }
    if (!f.patterns[trip.shape_id]) {
      const pts = [...shapePts.get(trip.shape_id)!].sort((a, b) => a.seq - b.seq);
      const shape = buildShape(pts.map(p => [p.lon, p.lat]), TRIP_TIMES_SHAPE_DECIMATE_M);
      const stops: [string, number][] = [];
      let last = -1;
      for (const st of times) {
        const s = stopsById.get(st.stopId);
        if (!s) continue;
        const p = projectOntoShape(shape, Number(s.stop_lat), Number(s.stop_lon));
        if (!p || p.along < last) continue;
        stops.push([st.stopId, Math.round(p.along)]);
        last = p.along;
      }
      f.patterns[trip.shape_id] = { dir: Number(trip.direction_id) || 0, pts: shape.pts.map(([lon, lat]) => [round6(lon), round6(lat)]), stops };
    }
    f.trips[trip.trip_id] = { p: trip.shape_id, t: times.map(t => [t.stopId, t.dep, t.tp]) };
    for (const t of times) {
      if (f.stops[t.stopId]) continue;
      const row = stopsById.get(t.stopId);
      f.stops[t.stopId] = row?.stop_name ?? t.stopId;
      const mapId = row ? mapStopIdOf(row, timetableStopCodes) : t.stopId;
      if (mapId && mapId !== t.stopId) (f.mapIds ??= {})[t.stopId] = mapId;
    }
  }
  return [...files.values()];
}

/**
 * Several timetables' files for the same routes, oldest first, merged to one file per route. The newest timetable
 * wins where folders clash (a trip id in two keeps the newest trip, and `stops` holds the newest names), but a trip
 * only an older timetable has keeps that timetable's pattern and stop names: on the night a timetable changes, a
 * vehicle still reporting its old trip id is measured against its own timetable, never the new stops under its id.
 * A pattern the newer timetable repeats unchanged (same shape, stops and names) stays shared, so the file grows only
 * where a pattern or a name actually changed (the older pattern under a `#n` key, and its differing names on it).
 */
export function mergeRouteTripTimes(folders: readonly (readonly RouteTripTimes[])[]): RouteTripTimes[] {
  const merged = new Map<string, RouteTripTimes>();
  // Route -> pattern key -> the stop names of the timetable that version of the pattern came from.
  const origin = new Map<string, Map<string, Readonly<Record<string, string>>>>();
  for (const folder of folders) for (const f of folder) {
    const had = merged.get(f.route);
    if (!had) {
      merged.set(f.route, f);
      origin.set(f.route, new Map(Object.keys(f.patterns).map(k => [k, f.stops])));
      continue;
    }
    const origins = origin.get(f.route)!;
    for (const [key, pat] of Object.entries(f.patterns)) {
      const old = had.patterns[key];
      if (!old) continue;
      const sameNames = old.stops.every(([stopId]) => origins.get(key)?.[stopId] === f.stops[stopId]);
      const samePattern = old.dir === pat.dir && JSON.stringify(old.pts) === JSON.stringify(pat.pts) && JSON.stringify(old.stops) === JSON.stringify(pat.stops);
      if (sameNames && samePattern) continue;
      // The older version keeps its own key; its trips follow it, and the newer pattern takes the plain key.
      let renamed = `${key}#1`;
      for (let n = 2; had.patterns[renamed] || f.patterns[renamed]; n++) renamed = `${key}#${n}`;
      had.patterns[renamed] = old;
      delete had.patterns[key];
      for (const t of Object.values(had.trips)) if (t.p === key) t.p = renamed;
      origins.set(renamed, origins.get(key) ?? had.stops);
      origins.delete(key);
    }
    const mapIds = had.mapIds || f.mapIds ? { mapIds: { ...had.mapIds, ...f.mapIds } } : {};
    merged.set(f.route, { ...had, stops: { ...had.stops, ...f.stops }, ...mapIds, patterns: { ...had.patterns, ...f.patterns }, trips: { ...had.trips, ...f.trips } });
    for (const key of Object.keys(f.patterns)) origins.set(key, f.stops);
  }
  // Each kept older pattern carries only the names its timetable had that the file's (newest) stops no longer have.
  for (const f of merged.values()) for (const [key, pat] of Object.entries(f.patterns)) {
    const from = origin.get(f.route)?.get(key);
    if (!from) continue;
    const names: Record<string, string> = {};
    for (const [stopId] of pat.stops) { const name = from[stopId]; if (name != null && name !== f.stops[stopId]) names[stopId] = name; }
    if (Object.keys(names).length) pat.names = names;
  }
  return [...merged.values()];
}

/** A trip's stop names from its own timetable: the file's `stops` (the newest timetable), with its pattern's names over them where its timetable named a stop differently. */
export function tripStopNames(file: RouteTripTimes, tripId: string): Record<string, string> {
  const names = file.patterns[file.trips[tripId]?.p ?? '']?.names;
  return names ? { ...file.stops, ...names } : file.stops;
}

const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

function patternOf(file: RouteTripTimes, shapeId: string): Pattern | null {
  const p = file.patterns[shapeId];
  if (!p) return null;
  return { id: shapeId, directionId: p.dir, shape: buildShape(p.pts), stops: p.stops.map(([stopId, along]) => ({ stopId, along })) };
}

export interface MeasuredLateness {
  stopId: string;
  stopName: string;
  /** Actual minus timetable, seconds (positive = late), when the vehicle left that stop. */
  delaySec: number;
  /** Epoch seconds it left the stop. */
  leftAt: number;
  /** CIV-5300: every timetabled stop of this trip it left within the positions, in order, timed on the same service day. */
  stops: Array<{ stopId: string; delaySec: number; leftAt: number }>;
}

/**
 * How late a vehicle left the last stop it passed, from its positions on its current trip. A trip past midnight is timed
 * from the day before: of today's and yesterday's service day, the one that puts it nearest its timetable. Null when the
 * trip isn't in the file or no stop was left within the positions (never a guessed "on time").
 */
export function measureLateness(file: RouteTripTimes, tripId: string, samples: readonly PositionSample[], timeZone: string): MeasuredLateness | null {
  const trip = file.trips[tripId];
  if (!trip || samples.length < 2) return null;
  const pattern = patternOf(file, trip.p);
  if (!pattern) return null;
  const times: ScheduledStopTime[] = trip.t.map(([stopId, dep, tp]) => ({ stopId, dep, tp: tp === 1 }));
  const latest = Math.max(...samples.map(s => s.t));
  const today = serviceDayStartEpoch(latest, timeZone);
  const best = [today, previousServiceDayStartEpoch(today, timeZone)]
    .map(start => tripStopDelays(samples, pattern, times, start, onTimeWindow(file.agency)))
    .filter(rows => rows.length > 0)
    .sort((a, b) => Math.abs(a[a.length - 1].delaySec) - Math.abs(b[b.length - 1].delaySec))[0];
  if (!best) return null;
  const last = best[best.length - 1];
  return {
    stopId: last.stopId, stopName: tripStopNames(file, tripId)[last.stopId] ?? last.stopId, delaySec: Math.round(last.delaySec), leftAt: Math.round(last.t),
    stops: best.map(r => ({ stopId: r.stopId, delaySec: Math.round(r.delaySec), leftAt: Math.round(r.t) })),
  };
}

/** A stop as the map's published stops file gives it (the shape local-api/stopNames.ts loads). */
export interface MapStopPlace { name: string; lonLat: [number, number] | null }

/**
 * CIV-6091: a timetabled stop's name and place, without trusting a stop id across timetables.
 * The name is the timetable's own name for the id. The map's name and place are used only when
 * the two files agree on the id, meaning their names read alike once tidied the way the card
 * reads stop names (tidyStopName): then the map's name is returned as Next stop reads it, with
 * its place. Otherwise the place is null, never the map's place for a different stop that
 * happens to carry the same id. A stop the timetable does not name (or names only by its id)
 * gives no name, so the map's unverified name is never used alone.
 */
export function sameTimetableStopPlace(
  stopId: string,
  timetableStops: Readonly<Record<string, string>>,
  mapPlaces: ReadonlyMap<string, MapStopPlace> | null | undefined,
  /** CIV-6504: the file's mapIds. Where the file has them, a stop is the map's stop by its map id, with no name test. */
  mapIds?: Readonly<Record<string, string>>,
): { name: string | null; lonLat: [number, number] | null } {
  const own = timetableStops[stopId];
  const name = own && own !== stopId ? own : null;
  if (mapIds) {
    const map = mapIds[stopId] ? mapPlaces?.get(mapIds[stopId]) : undefined;
    return map?.name ? { name: map.name, lonLat: map.lonLat } : { name, lonLat: null };
  }
  const map = mapPlaces?.get(stopId);
  if (name && map?.name && tidyStopName(name.trim()) === tidyStopName(map.name.trim())) return { name: map.name, lonLat: map.lonLat };
  return { name, lonLat: null };
}
