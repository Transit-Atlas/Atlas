/** Points against drawn areas: inside or not, how far from the edge, and whether later zones cover one (CIV-6317). */
import type * as GeoJSON from 'geojson';
import { latDegreesFor, metresBetween } from './geoDistance';

/** Even-odd test of a [lon, lat] point against an area's boundary rings (holes and islands both work). */
export function insideRings(lon: number, lat: number, rings: readonly (readonly (readonly number[])[])[]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

type Ring = number[][];
export const polygonsOf = (g: GeoJSON.Geometry | null): Ring[][] => (g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : []);

/** 0 inside the zone, else the metres to its outline. */
export function metresFrom(point: { lat: number; lon: number }, g: GeoJSON.Geometry | null): number | null {
  const polygons = polygonsOf(g);
  if (!polygons.length) return null;
  if (polygons.some(rings => insideRings(point.lon, point.lat, rings))) return 0;
  // The closest point on each outline edge, found on a flat local projection (fine at these distances), then measured.
  const kx = Math.cos((point.lat * Math.PI) / 180);
  let best = Infinity;
  for (const rings of polygons) for (const ring of rings) for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = [(ring[i - 1][0] - point.lon) * kx, ring[i - 1][1] - point.lat], [bx, by] = [(ring[i][0] - point.lon) * kx, ring[i][1] - point.lat];
    const len = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = len ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / len)) : 0;
    best = Math.min(best, metresBetween(point, { lat: point.lat + ay + t * (by - ay), lon: point.lon + (ax + t * (bx - ax)) / kx }));
  }
  return best;
}

/** Two drawings of the same street edge can sit a few metres apart; that isn't a part left uncovered. */
const SAME_EDGE_METRES = 25;
const COVER_STEP_METRES = 200;

/** Whether `covers` together hold every part of `zone`: its corners, its edges and its inside, checked every 200 m. */
export function zoneCoveredBy(zone: GeoJSON.Geometry | null, covers: readonly (GeoJSON.Geometry | null)[]): boolean {
  const polygons = polygonsOf(zone);
  if (!polygons.length || !covers.length) return false;
  const held = (lon: number, lat: number) => covers.some(c => (metresFrom({ lat, lon }, c) ?? Infinity) <= SAME_EDGE_METRES);
  for (const rings of polygons) {
    for (const ring of rings) for (let i = 1; i < ring.length; i++) {
      const [a, b] = [ring[i - 1], ring[i]];
      const steps = Math.max(1, Math.ceil(metresBetween({ lat: a[1], lon: a[0] }, { lat: b[1], lon: b[0] }) / COVER_STEP_METRES));
      for (let s = 0; s < steps; s++) if (!held(a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps)) return false;
    }
    const lons = rings[0].map(p => p[0]), lats = rings[0].map(p => p[1]);
    const [w, e, south, n] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
    const dLat = latDegreesFor(COVER_STEP_METRES), dLon = dLat / Math.cos((south * Math.PI) / 180);
    for (let lat = south + dLat / 2; lat < n; lat += dLat) for (let lon = w + dLon / 2; lon < e; lon += dLon) {
      if (insideRings(lon, lat, rings) && !held(lon, lat)) return false;
    }
  }
  return true;
}
