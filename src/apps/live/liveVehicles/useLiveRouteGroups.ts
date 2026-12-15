import { useMemo } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { cleanRouteDisplayName, nameCase, routeShortLabel } from '../../../../shared/format';
import { buildRouteKey, splitRouteKey } from '../../../../shared/routeKey';
import { compareLiveRoutes } from '../../../../shared/liveGrouping';
import type { RouteGroup } from './types';

/** The name Live gives a route in its list and on a vehicle card's back link ("City Line"), on main Live and Studio's Live (CIV-5994). */
export const liveRouteDisplayName = (routeShortName: string, routeLongName: string | null | undefined, feedName?: string | null): string =>
  nameCase(cleanRouteDisplayName(routeLongName || feedName || routeShortLabel(routeShortName), routeShortName), 'route');

/**
 * Whether the words typed are this vehicle's number ("4503"): the whole number only, so "50" doesn't pull in every 50xx car
 * (#1470). The one rule for main Live's search and Studio's (CIV-6001).
 */
export const isVehicleNumber = (v: Pick<LiveVehicle, 'id' | 'vehicleLabel'>, query: string): boolean => {
  const q = query.toLowerCase().trim();
  return q !== '' && (v.id.toLowerCase() === q || v.vehicleLabel?.toLowerCase() === q);
};

export function useLiveRouteGroups(
  allVehicles: LiveVehicle[],
  query: string,
  layers: Record<string, GeoJSON.FeatureCollection>,
  localLayers: Record<string, GeoJSON.FeatureCollection>,
): RouteGroup[] {
  // Filter + group by (agencySlug, routeShortName)
  return useMemo<RouteGroup[]>(() => {
    const q = query.toLowerCase().trim();
    const filtered = q
      ? allVehicles.filter(v =>
          v.routeShortName.toLowerCase().includes(q) ||
          (v.displayName && v.displayName.toLowerCase().includes(q)) ||
          (v.headsign && v.headsign.toLowerCase().includes(q)) ||
          isVehicleNumber(v, q)
        )
      : allVehicles;

    const map = new Map<string, LiveVehicle[]>();
    for (const v of filtered) {
      const key = buildRouteKey(v.agencySlug, v.routeShortName);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(v);
    }

    const routeNamesByKey = new Map<string, string>();
    for (const [slug, collection] of Object.entries({ ...localLayers, ...layers })) {
      for (const feature of collection.features) {
        const properties = feature.properties as { routeShortName?: string | null; routeLongName?: string | null } | null;
        if (!properties?.routeShortName || !properties.routeLongName) continue;
        routeNamesByKey.set(buildRouteKey(slug, properties.routeShortName), properties.routeLongName);
      }
    }

    return [...map.entries()]
      .map(([key, vs]) => {
        const { agencySlug, routeId: routeShortName } = splitRouteKey(key);
        const lateCount = vs.filter(v => v.status === 'late').length;
        const earlyCount = vs.filter(v => v.status === 'early').length;
        const dominantStatus: LiveVehicle['status'] =
          lateCount > 0 ? 'late' : earlyCount > 0 ? 'early' : vs[0].status;
        const displayName = liveRouteDisplayName(routeShortName, routeNamesByKey.get(key), vs[0].displayName);
        return { agencySlug, routeShortName, displayName, vehicles: vs, lateCount, earlyCount, dominantStatus };
      })
      .sort(compareLiveRoutes);
  }, [allVehicles, query, layers, localLayers]);
}
