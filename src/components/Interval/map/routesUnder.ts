import type { MapGeoJSONFeature } from 'maplibre-gl';
import { dedupeRouteKeysByDisplay } from '../../../../shared/routeKey';
import { routeKey, type ShapeProperties } from '../../../hooks/useIntervalStats';
import { MAP_HIT_PRIORITY, topMapHit } from './mapHitTargets';

/** Below this zoom a click where several routes' lines meet zooms in instead of listing them. */
export const ROUTE_LIST_MIN_ZOOM = 11;

/** The routes of the lines a click reached, each once, as riders see them: what the route list offers. */
export function routeKeysOf(hits: readonly Pick<MapGeoJSONFeature, 'properties'>[]): string[] {
  return dedupeRouteKeysByDisplay(hits.map(({ properties: p }) => ({
    key: routeKey(p as unknown as ShapeProperties & { agencySlug: string }),
    agencySlug: String(p.agencySlug ?? ''),
    shortName: String(p.routeShortName ?? p.routeId ?? ''),
    longName: p.routeLongName as string | null | undefined,
  })));
}

const ROUTE_LINES = MAP_HIT_PRIORITY.filter(rule => rule.kind === 'route');

/** One agency's routes under a point of the map, by the main map's own route lines and click distance (Studio's pages draw over them). */
export function agencyRoutesUnder(map: Parameters<typeof topMapHit>[0], point: { x: number; y: number }, agencySlug: string): string[] {
  return routeKeysOf((topMapHit(map, point, ROUTE_LINES)?.features ?? []).filter(f => f.properties.agencySlug === agencySlug));
}
