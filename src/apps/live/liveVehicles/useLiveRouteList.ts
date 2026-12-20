import { useCallback, useMemo } from 'react';
import type { Agency } from '../../../App';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import type { useViewport } from '../../../context/ViewportContext';
import { agencyFrameBounds } from '../../../hooks/useAgencyData';
import { LIVE_AGENCY_BBOXES } from '../../../../shared/livePollingConfig';
import { buildRouteKey, splitRouteKey } from '../../../../shared/routeKey';
import { liveAgencyStatus, worstLiveStatus, type LiveAgencyFeed } from '../../../../shared/liveStatus';
import { MIN_LIVE_ZOOM } from './constants';
import type { FocusArea, FocusedVehicle, SetState } from './types';
import { useLiveRouteGroups } from './useLiveRouteGroups';
import { useLiveListModel } from './useLiveListModel';

type Args = {
  allVehicles: LiveVehicle[];
  query: string;
  layers: Record<string, GeoJSON.FeatureCollection>;
  localLayers: Record<string, GeoJSON.FeatureCollection>;
  bounds: ReturnType<typeof useViewport>['bounds'];
  visibleSlugs: string[];
  agencies: Agency[];
  statusFeeds: LiveAgencyFeed[] | null;
  vehiclesBySlug: Record<string, LiveVehicle[]>;
  setFocusArea: SetState<FocusArea | null>;
  setSelectedRoute: SetState<string | null>;
  setFocusedVehicle: SetState<FocusedVehicle | null>;
};

/** CIV-2902 (#1797): the "Live" heading dot's state by the shared rule (CIV-2084): the worst of the feeds shown, on main Live and Studio's Live (CIV-6382). */
export function liveHeaderStatus(feeds: readonly LiveAgencyFeed[] | null | undefined): ReturnType<typeof worstLiveStatus> {
  const nowSec = Math.floor(Date.now() / 1000);
  return worstLiveStatus((feeds ?? []).map(f => liveAgencyStatus(f, nowSec)));
}

/** The route list the sidebar shows, the header dot's status, and the place and route click handlers. */
export function useLiveRouteList({ allVehicles, query, layers, localLayers, bounds, visibleSlugs, agencies, statusFeeds, vehiclesBySlug, setFocusArea, setSelectedRoute, setFocusedVehicle }: Args) {
  const routeGroups = useLiveRouteGroups(allVehicles, query, layers, localLayers);

  const { displayedRouteGroups, sidebarRouteGroups, offScreenOnly, vehiclesInViewport, monitoredRoutes, gapAgencies } = useLiveListModel(routeGroups, allVehicles, bounds, visibleSlugs, agencies);

  const handlePlaceClick = useCallback((slug: string) => {
    const bounds = agencyFrameBounds(agencies, slug, LIVE_AGENCY_BBOXES[slug]);
    if (!bounds) return;
    // CIV-3049: picking a place only flies the map there; the list then shows every route with a vehicle on screen.
    // Land safely above the tracking threshold so vehicles appear right away
    setFocusArea({ bounds, minZoom: MIN_LIVE_ZOOM + 0.2, ts: Date.now() });
  }, [agencies, setFocusArea]);

  const multipleAgencies = useMemo(() => {
    const slugs = new Set(sidebarRouteGroups.map(g => g.agencySlug));
    return slugs.size > 1;
  }, [sidebarRouteGroups]);
  // CIV-2902 (#1797): the header dot's state by the shared rule (CIV-2084).
  // CIV-2902 (Ryan's pick): the header names no agency, so its dot is the worst in view, as the bottom-right pill's.
  const headerStatus = useMemo(() => liveHeaderStatus(statusFeeds), [statusFeeds]);

  const handleRouteClick = useCallback((key: string) => {
    setSelectedRoute(prev => {
      if (prev === key) {
        setFocusedVehicle(null);
        return null;
      }
      const vehicles = vehiclesBySlug[splitRouteKey(key).agencySlug] ?? [];
      const v = vehicles.find(v => buildRouteKey(v.agencySlug, v.routeShortName) === key);
      if (v) setFocusedVehicle({ id: v.id, lat: v.lat, lon: v.lon, ts: Date.now() });
      return key;
    });
  }, [vehiclesBySlug, setSelectedRoute, setFocusedVehicle]);

  return { routeGroups, displayedRouteGroups, vehiclesInViewport, monitoredRoutes, handlePlaceClick, offScreenOnly, sidebarRouteGroups, multipleAgencies, headerStatus, handleRouteClick, gapAgencies };
}
