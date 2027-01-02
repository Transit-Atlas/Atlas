import { splitRouteKey } from '../../../shared/routeKey';

/** The number riders know a route by, from the map's key for it: what Studio's Live opens a route with. */
export function routeNumberOf(key: string, geo: GeoJSON.FeatureCollection | null | undefined): string {
  const { routeId } = splitRouteKey(key);
  const f = geo?.features.find(x => x.geometry?.type !== 'Point' && String(x.properties?.routeId) === routeId);
  return String(f?.properties?.routeShortName ?? routeId);
}
