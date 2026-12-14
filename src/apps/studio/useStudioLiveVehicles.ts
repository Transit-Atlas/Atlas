import { useEffect } from 'react';
import { useLiveVehiclesMapOverlay, type LiveVehicle } from '../../context/LiveVehiclesMapOverlay';
import { useLiveFeeds } from '../../hooks/useLiveFeeds';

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
  const vehicles = vehiclesBySlug[slug] ?? NO_VEHICLES;
  const { setOverlay } = useLiveVehiclesMapOverlay();
  useEffect(() => {
    setOverlay({ vehicles, focus: route ? { agencySlug: slug, routeShortName: route } : null });
  }, [setOverlay, vehicles, slug, route]);
  useEffect(() => () => setOverlay(null), [setOverlay]);
  return { vehicles, answered: !!vehiclesBySlug[slug] || !!feedError, feedError };
}
