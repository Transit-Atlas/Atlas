import { useMemo } from 'react';
import type { Agency } from '../../../App';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import type { useViewport } from '../../../context/ViewportContext';
import { LIVE_POLLING_ROUTES } from '../../../../shared/livePollingConfig';
import { agencyNameBySlug } from '../../../../shared/agencyName';
import { nameCase } from '../../../../shared/format';
import { buildRouteKey } from '../../../../shared/routeKey';
import { ELIGIBLE_SLUGS } from './constants';
import type { RouteGroup } from './types';

/** CIV-5588: a vehicle inside the map's bounds (south, north, west, east), as the list and the count read it. */
const inBounds = (v: { lat: number; lon: number }, b: { s: number; n: number; w: number; e: number }) => v.lat >= b.s && v.lat <= b.n && v.lon >= b.w && v.lon <= b.e;

type Bounds = ReturnType<typeof useViewport>['bounds'];

export function useLiveListModel(routeGroups: RouteGroup[], allVehicles: LiveVehicle[], bounds: Bounds, visibleSlugs: string[], agencies: Agency[]) {
  // Viewport-filter the sidebar list: only show routes with at least one vehicle on screen. CIV-3049 (Ryan picked 1, "The
  // list always matches the map"): every agency's routes, as the map draws them; picking a place no longer narrows it.
  const displayedRouteGroups = useMemo(() => {
    if (!bounds) return routeGroups;
    return routeGroups.filter(g => g.vehicles.some(v => inBounds(v, bounds)));
  }, [routeGroups, bounds]);

  const vehiclesInViewport = useMemo(() => {
    if (!bounds) return allVehicles.length;
    return allVehicles.filter(v => inBounds(v, bounds)).length;
  }, [allVehicles, bounds]);

  const monitoredRoutes = useMemo(() => {
    return LIVE_POLLING_ROUTES
      .filter(r => ELIGIBLE_SLUGS.has(r.slug) && visibleSlugs.includes(r.slug))
      .map(r => ({
        key: buildRouteKey(r.slug, r.displayRouteShortName),
        agencySlug: r.slug,
        routeShortName: r.displayRouteShortName,
        label: r.displayName ? nameCase(r.displayName, 'route') : r.displayRouteShortName,
        agencyName: agencyNameBySlug(agencies, r.slug),
      }));
  }, [visibleSlugs, agencies]);
  return { displayedRouteGroups, vehiclesInViewport, monitoredRoutes };
}
