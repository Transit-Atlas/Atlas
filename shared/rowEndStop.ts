import type { ShapeProperties } from './cardTypes';
import { metresBetween, type LatLon } from './geoDistance';

/** A stop this close to the end of the row's line is the stop the line ends at. */
export const AT_LINE_END_M = 100;
/** The row's last listed stop is its end unless the line runs on this far past it (Metro-North's New Haven line is drawn to State St, 1 km past New Haven, where 44 of its trains end). */
const RUNS_ON_M = 1500;

/**
 * CIV-7795: the stop a row's buses end at, for a row whose sign names no place. stopOrder lists each stop once, so a loop's list ends
 * one stop short of where it started (Lindsay's Blue Line ends at Transit Hub, not Russell and Sussex), and a row of lone trips has no
 * list at all: both are read from where the row's line ends. Atlas Studio's rows have no line, so its build saves the answer
 * (lineEndStopId). An end the pipeline names (endStopId) always wins. Where half the buses turn back, the list can stop at the turn though the
 * row has figures past it: the same sign's row on another day (`rows`, the agency's) then gives the end (Brampton 11 on Sundays: Lisgar GO,
 * not Gateway Terminal, which its stops further west are already past).
 */
export function rowEndStopId(p: ShapeProperties, lineEnd: LatLon | null, stops: ReadonlyMap<string, LatLon>, rows: Iterable<ShapeProperties> = []): string | undefined {
  if (p.endStopId) return p.endStopId;
  const end = ownLineEnd(p, lineEnd, stops);
  if (end == null || !p.stopOrder?.length || end === p.stopOrder[0]) return end;
  for (const r of rows) {
    const list = r.stopOrder;
    if (r === p || r.routeId !== p.routeId || r.directionId !== p.directionId || r.headsign !== p.headsign || !list?.includes(end)) continue;
    const beyond = list.slice(list.indexOf(end) + 1);
    if (beyond.length > 1 && p.stopHeadways?.[beyond[beyond.length - 2]] != null) return r.endStopId ?? beyond[beyond.length - 1];
  }
  return end;
}

function ownLineEnd(p: ShapeProperties, lineEnd: LatLon | null, stops: ReadonlyMap<string, LatLon>): string | undefined {
  const first = p.stopOrder?.[0], last = p.stopOrder?.[p.stopOrder.length - 1];
  if (!lineEnd) return p.lineEndStopId ?? last;
  const away = (id: string | undefined) => { const at = id != null ? stops.get(id) : undefined; return at ? metresBetween(at, lineEnd) : Infinity; };
  const lastAway = away(last), firstAway = away(first);
  if (firstAway <= AT_LINE_END_M && firstAway < lastAway) return first;
  if (last != null && (lastAway <= RUNS_ON_M || lastAway === Infinity)) return last;
  let nearest = last, best = AT_LINE_END_M;
  for (const [id, at] of stops) { const d = metresBetween(at, lineEnd); if (d < best) { best = d; nearest = id; } }
  return nearest;
}

/** Whether the row's buses come back to the place being read: they end at one of its stops and leave from one (another platform of a hub counts). */
export function rowLoopsBackTo(p: ShapeProperties, endStopId: string, here: ReadonlySet<string> | undefined): boolean {
  if (!here?.has(endStopId)) return false;
  return p.stopOrder?.length ? here.has(p.stopOrder[0]) : [...here].some(id => p.stopLoneDepartures?.[id]?.length);
}

/** Where a row's drawn line ends; null for a row with none. */
export function lineEndOf(geometry: GeoJSON.Geometry | null | undefined): LatLon | null {
  const line = geometry?.type === 'LineString' ? geometry.coordinates : geometry?.type === 'MultiLineString' ? geometry.coordinates[geometry.coordinates.length - 1] : undefined;
  const end = line?.[line.length - 1];
  return end ? { lon: end[0], lat: end[1] } : null;
}

/** The stops being read and every other stop of the stations they are in. */
export function withStationStops(ids: ReadonlySet<string> | undefined, features: readonly GeoJSON.Feature[]): Set<string> {
  const all = new Set(ids ?? []);
  const points = features.flatMap(f => (f.geometry?.type === 'Point' && f.properties?.stopId != null ? [[String(f.properties.stopId), f.properties.parentStation ? String(f.properties.parentStation) : null] as const] : []));
  const stations = new Set(points.flatMap(([id, station]) => (all.has(id) ? [station ?? id] : [])));
  for (const [id, station] of points) if (station != null ? stations.has(station) : stations.has(id)) all.add(id);
  for (const station of stations) all.add(station);
  return all;
}
