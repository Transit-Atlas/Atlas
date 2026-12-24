import { useMemo } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { cleanRouteDisplayName, nameCase, routeShortLabel } from '../../../../shared/format';
import { buildRouteKey, splitRouteKey } from '../../../../shared/routeKey';
import { compareLiveRoutes } from '../../../../shared/liveGrouping';
import type { RouteGroup } from './types';
import { searchFold } from '../../../../shared/searchFold';

/** The name Live gives a route in its list and on a vehicle card's back link ("City Line"), on main Live and Studio's Live (CIV-5994). */
export const liveRouteDisplayName = (routeShortName: string, routeLongName: string | null | undefined, feedName?: string | null): string =>
  nameCase(cleanRouteDisplayName(routeLongName || feedName || routeShortLabel(routeShortName), routeShortName), 'route');

/** Every route with a vehicle out, narrowed to the routes the words typed match. A vehicle's own number is found by name instead (VehicleNumberResults, CIV-6048). */
export function useLiveRouteGroups(
  allVehicles: LiveVehicle[],
  query: string,
  layers: Record<string, GeoJSON.FeatureCollection>,
  localLayers: Record<string, GeoJSON.FeatureCollection>,
): RouteGroup[] {
  // The routes' long names, from the layers alone: a poll (new vehicles) or a search keystroke must not
  // rescan every feature of every loaded agency to relearn names that only change with the layers.
  const routeNamesByKey = useMemo(() => {
    const names = new Map<string, string>();
    for (const [slug, collection] of Object.entries({ ...localLayers, ...layers })) {
      for (const feature of collection.features) {
        const properties = feature.properties as { routeShortName?: string | null; routeLongName?: string | null } | null;
        if (!properties?.routeShortName || !properties.routeLongName) continue;
        names.set(buildRouteKey(slug, properties.routeShortName), properties.routeLongName);
      }
    }
    return names;
  }, [layers, localLayers]);

  // Filter + group by (agencySlug, routeShortName)
  return useMemo<RouteGroup[]>(() => {
    const q = searchFold(query);
    const filtered = q
      ? allVehicles.filter(v =>
          searchFold(v.routeShortName).includes(q) ||
          (v.displayName && searchFold(v.displayName).includes(q)) ||
          (v.headsign && searchFold(v.headsign).includes(q))
        )
      : allVehicles;

    const map = new Map<string, LiveVehicle[]>();
    for (const v of filtered) {
      const key = buildRouteKey(v.agencySlug, v.routeShortName);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(v);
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
  }, [allVehicles, query, routeNamesByKey]);
}
