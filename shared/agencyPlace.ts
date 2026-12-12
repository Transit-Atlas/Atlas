/**
 * Where an agency runs, as points (CIV-3282, CIV-3289, #2062): its stops, the route file's stop points and every route
 * line's two ends. The stops index (<slug>-stops.json) holds only stops some line lists in stopOrder, and a line too thin
 * to have stop headways (a "span" line) lists none, so on its own it can cover one corridor of a network (Ontario
 * Northland: 8 of 223 stops). The route file's stop points carry every stop; the line ends cover a file without them. One definition for the release gate's wrong-place check
 * (pipeline/releaseDiff.ts) and Atlas Studio's `list_agencies near` (mcp/atlasData.ts).
 */
import { metresBetween } from './geoDistance.js';

/** [lat, lon]. */
export type LatLon = readonly [number, number];

interface LineGeometry { type?: string; coordinates?: unknown }
type PlaceFeature = { geometry?: LineGeometry | null; properties?: Record<string, unknown> | null };

/** [lat, lon] of the first and last coordinate of each LineString or MultiLineString. */
export function lineEndPoints(features: Iterable<{ geometry?: LineGeometry | null }>): LatLon[] {
  const out: LatLon[] = [];
  for (const f of features) {
    const g = f.geometry;
    if (g?.type !== 'LineString' && g?.type !== 'MultiLineString') continue;
    const coords = g.coordinates;
    if (!Array.isArray(coords) || coords.length === 0) continue;
    const line = (g.type === 'MultiLineString' ? coords.flat() : coords) as number[][];
    for (const pt of [line[0], line[line.length - 1]]) {
      if (!Array.isArray(pt)) continue;
      const lat = Number(pt[1]);
      const lon = Number(pt[0]);
      if (Number.isFinite(lat) && Number.isFinite(lon)) out.push([lat, lon]);
    }
  }
  return out;
}

/** #2062: [lat, lon] of the route file's stop points (Point features carrying a stopId), every stop the agency serves. */
export function stopPointsOf(features: Iterable<PlaceFeature>): LatLon[] {
  const out: LatLon[] = [];
  for (const f of features) {
    const g = f.geometry;
    if (g?.type !== 'Point' || f.properties?.stopId == null || !Array.isArray(g.coordinates)) continue;
    const lat = Number(g.coordinates[1]);
    const lon = Number(g.coordinates[0]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) out.push([lat, lon]);
  }
  return out;
}

/** The agency's place points: its stops ([lat, lon]), the route file's stop points and its route lines' ends. */
export function placePoints(stops: Iterable<LatLon>, features: Iterable<PlaceFeature>): LatLon[] {
  const all = [...features];
  const out: LatLon[] = [];
  for (const [lat, lon] of stops) if (Number.isFinite(lat) && Number.isFinite(lon)) out.push([lat, lon]);
  out.push(...stopPointsOf(all), ...lineEndPoints(all));
  return out;
}

/**
 * Grid step (degrees, about 1 km) a place file keeps one point per cell of, so a big network's file stays small. A distance read
 * from the file is at most one cell's diagonal (about 1.4 km) more than the true one. CIV-5169 (Atlas-Internal#1600): at 0.05
 * (about 5 km) Hamilton Street Railway read 3 km from the city of Hamilton, its nearest stop 0.02 km away, and Burlington
 * Transit closer; 0.01 makes the release's file about 8 times bigger (about 2.3 MB for 644 agencies), still one read a call.
 */
export const PLACE_GRID_DEG = 0.01;

/** One point per PLACE_GRID_DEG cell, rounded to 3 decimals (about 100 m), in first-seen order. */
export function thinPlacePoints(points: Iterable<LatLon>, step = PLACE_GRID_DEG): Array<[number, number]> {
  const seen = new Set<string>();
  const out: Array<[number, number]> = [];
  for (const [lat, lon] of points) {
    const cell = `${Math.floor(lat / step)},${Math.floor(lon / step)}`;
    if (seen.has(cell)) continue;
    seen.add(cell);
    out.push([Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000]);
  }
  return out;
}

/** Distance (km) from `center` ([lat, lon]) to the nearest of `points` ([lat, lon]); null with no usable point. */
export function nearestPointKm(center: LatLon, points: Iterable<LatLon>): number | null {
  let best = Infinity;
  const from = { lat: center[0], lon: center[1] };
  for (const [lat, lon] of points) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    // Cheap reject before the exact distance: 1 degree of latitude is about 111 km.
    if (Math.abs(lat - center[0]) * 111 > best) continue;
    const km = metresBetween(from, { lat, lon }) / 1000;
    if (km < best) best = km;
  }
  return Number.isFinite(best) ? best : null;
}
