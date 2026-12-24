import type { MapGeoJSONFeature } from 'maplibre-gl';
import { metresPerPixel } from '../../../../shared/geoDistance';
import { projectOntoShape, shapesFromGeometry } from '../../../../shared/shapeProjection';

/**
 * Of the lines a click reached, the one closest to it. CIV-6693: History opens one route per click with no route list, and
 * took the first line within the click distance, so a click on TTC 66 opened 80. Lines within a pixel of the closest (routes
 * sharing a street) keep the map's own order.
 */
export function nearestLineHit<F extends Pick<MapGeoJSONFeature, 'geometry'>>(at: { lat: number; lng: number }, zoom: number, hits: readonly F[]): F {
  const metres = hits.map(f => Math.min(Infinity, ...shapesFromGeometry(f.geometry as Parameters<typeof shapesFromGeometry>[0])
    .map(shape => projectOntoShape(shape, at.lat, at.lng)?.perpDistM ?? Infinity)));
  const limit = Math.min(...metres) + metresPerPixel(at.lat, zoom);
  return hits[metres.findIndex(m => m <= limit)] ?? hits[0];
}
