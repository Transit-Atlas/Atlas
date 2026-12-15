import { useEffect, useMemo } from 'react';
import { onMapRoutes, useMapRoutesFor } from '../../context/MapRoutes';
import { useLiveVehiclesMapOverlay, type LiveVehicle } from '../../context/LiveVehiclesMapOverlay';
import { useAgencyGeo } from '../../hooks/useAgencyGeo';
import { useLiveFeeds } from '../../hooks/useLiveFeeds';
import { liveRouteKeyNow } from '../live/liveVehicles/liveRouteKeyNow';

const NO_VEHICLES: LiveVehicle[] = [];

export interface StudioLiveVehicles {
  vehicles: LiveVehicle[];
  /** Whether the feed has answered yet (vehicles or an error). */
  answered: boolean;
  feedError: string | null;
}

/**
 * CIV-5723 (Ryan: ""Live was not built to show live vehicle locations" is an obscene thing to say"): every Studio Live page,
 * with weekly figures or without (CIV-3188 b), draws the agency's current vehicles with the Live map's own vehicle layer;
 * an open route stays at full strength and the others fade, as on the Live map. One place for it (studioLiveVehicles guard).
 */
export function useStudioLiveVehicles(slug: string, route: string | null): StudioLiveVehicles {
  const { vehiclesBySlug, errorBySlug } = useLiveFeeds(true, [slug], slug);
  const feedError = errorBySlug[slug] ?? null;
  // CIV-5794: with no route open, only vehicles on routes the map's filters keep, as the network lines (MapRoutes).
  const mapRoutes = useMapRoutesFor(slug);
  const all = vehiclesBySlug[slug] ?? NO_VEHICLES;
  const vehicles = useMemo(() => (route || !mapRoutes ? all : onMapRoutes(all, mapRoutes, v => v.routeShortName)), [all, route, mapRoutes]);
  // CIV-5990: the open route in the map's own key form, as Live passes it, so the other routes' lines fade with their vehicles.
  const geo = useAgencyGeo(slug);
  const mapRouteKey = useMemo(() => (route ? liveRouteKeyNow(slug, geo, route) : null), [slug, geo, route]);
  const { setOverlay } = useLiveVehiclesMapOverlay();
  useEffect(() => {
    setOverlay({ vehicles, mapRouteKey, focus: route ? { agencySlug: slug, routeShortName: route } : null });
  }, [setOverlay, vehicles, mapRouteKey, slug, route]);
  useEffect(() => () => setOverlay(null), [setOverlay]);
  return { vehicles, answered: !!vehiclesBySlug[slug] || !!feedError, feedError };
}
