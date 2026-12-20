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
export const inBounds = (v: { lat: number; lon: number }, b: { s: number; n: number; w: number; e: number }) => v.lat >= b.s && v.lat <= b.n && v.lon >= b.w && v.lon <= b.e;

type Bounds = ReturnType<typeof useViewport>['bounds'];

/**
 * The routes with at least one vehicle on screen, for main Live's list and Studio's (CIV-6048). CIV-3049 (Ryan picked 1, "The
 * list always matches the map"): every agency's routes, as the map draws them; picking a place no longer narrows it. With
 * none on screen, `offScreenOnly`: the list keeps them all under an "Outside this view" line.
 */
export function useGroupsInView(routeGroups: RouteGroup[], bounds: Bounds): { inView: RouteGroup[]; listed: RouteGroup[]; offScreenOnly: boolean } {
  return useMemo(() => {
    const inView = bounds ? routeGroups.filter(g => g.vehicles.some(v => inBounds(v, bounds))) : routeGroups;
    const offScreenOnly = inView.length === 0 && routeGroups.length > 0;
    return { inView, listed: offScreenOnly ? routeGroups : inView, offScreenOnly };
  }, [routeGroups, bounds]);
}

export function useLiveListModel(routeGroups: RouteGroup[], allVehicles: LiveVehicle[], bounds: Bounds, visibleSlugs: string[], agencies: Agency[]) {
  const { inView: displayedRouteGroups, listed: sidebarRouteGroups, offScreenOnly } = useGroupsInView(routeGroups, bounds);

  const vehiclesInViewport = useMemo(() => {
    if (!bounds) return allVehicles.length;
    return allVehicles.filter(v => inBounds(v, bounds)).length;
  }, [allVehicles, bounds]);

  // CIV-6048: the agencies whose live gaps colour the map's lines: those with a vehicle on screen (all of them when none
  // is, as the list keeps them), never narrowed by the search box, so typing doesn't turn the lines grey (Studio's stay coloured).
  const gapAgencies = useMemo(() => {
    const onScreen = bounds ? allVehicles.filter(v => inBounds(v, bounds)) : allVehicles;
    return [...new Set((onScreen.length ? onScreen : allVehicles).map(v => v.agencySlug))].sort();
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
  return { displayedRouteGroups, sidebarRouteGroups, offScreenOnly, vehiclesInViewport, monitoredRoutes, gapAgencies };
}
