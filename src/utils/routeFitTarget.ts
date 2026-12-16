import { boundingBox, lineCoordinates, pointCoordinate, type LonLat } from '../../shared/routeGeometry';

export type RouteFitTarget =
  | { kind: 'bounds'; bounds: [LonLat, LonLat] }
  | { kind: 'point'; center: LonLat };

type RouteFeatureLike = {
  geometry?: { type?: string; coordinates?: unknown } | null;
  properties?: Record<string, unknown> | null;
};

/**
 * Where the camera should go when a route is selected.
 *
 * Uses the route's drawn lines when it has any. A route with no line at all (noRouteShape: a Point
 * feature) falls back to its stops, matched through stopOrder against the stop features in the same
 * collection, and finally to the route's own Point. A single location is returned as a point so the
 * caller can fly to it — a zero-area box cannot be fitted.
 */
export function routeFitTarget(
  features: ReadonlyArray<RouteFeatureLike>,
  matches: (properties: Record<string, unknown>) => boolean,
): RouteFitTarget | null {
  const lines = routeLinesForFit(features, matches);
  return lines.length ? fitTargetForPoints(lines.flat()) : null;
}

/** One feature's lines, each part of a MultiLineString kept apart (never joined across the gap). */
function featureLines(geometry: RouteFeatureLike['geometry']): LonLat[][] {
  if (geometry?.type === 'MultiLineString' && Array.isArray(geometry.coordinates)) {
    return (geometry.coordinates as unknown[]).flatMap(part => {
      const line = lineCoordinates({ type: 'LineString', coordinates: part });
      return line.length ? [line] : [];
    });
  }
  const line = lineCoordinates(geometry);
  return line.length ? [line] : [];
}

/**
 * CIV-6108: a route's lines as the camera sees them, for the shared on-screen check (routeFraming): its drawn
 * lines, else its stops as single points, else its own point. The same points routeFitTarget fits.
 */
export function routeLinesForFit(
  features: ReadonlyArray<RouteFeatureLike>,
  matches: (properties: Record<string, unknown>) => boolean,
): LonLat[][] {
  const routeFeatures = features.filter(f => {
    const props = f.properties;
    return props != null && props.stopId == null && matches(props);
  });
  if (routeFeatures.length === 0) return [];

  const lines = routeFeatures.flatMap(f => featureLines(f.geometry));
  if (lines.length) return lines;

  const stopIds = new Set<string>();
  for (const f of routeFeatures) {
    const order = f.properties?.stopOrder;
    if (Array.isArray(order)) for (const id of order) stopIds.add(String(id));
  }
  if (stopIds.size > 0) {
    const points: LonLat[] = [];
    for (const f of features) {
      const stopId = f.properties?.stopId;
      if (stopId == null || !stopIds.has(String(stopId))) continue;
      const coord = pointCoordinate(f.geometry);
      if (coord) points.push(coord);
    }
    if (points.length) return points.map(point => [point]);
  }

  return routeFeatures
    .map(f => pointCoordinate(f.geometry))
    .filter((coord): coord is LonLat => coord != null)
    .map(point => [point]);
}

/** Bounds for a set of points, or a single point when they do not span any area. */
export function fitTargetForPoints(points: ReadonlyArray<LonLat>): RouteFitTarget | null {
  const box = boundingBox(points);
  if (!box) return null;
  const { minLng, minLat, maxLng, maxLat } = box;
  if (minLng === maxLng && minLat === maxLat) return { kind: 'point', center: [minLng, minLat] };
  return { kind: 'bounds', bounds: [[minLng, minLat], [maxLng, maxLat]] };
}
