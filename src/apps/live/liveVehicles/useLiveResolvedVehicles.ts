import { useEffect, useMemo, useState } from 'react';
import type { Agency } from '../../../App';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { agencyFrameBounds } from '../../../hooks/useAgencyData';
import { useLiveRouteRequest } from '../../../hooks/useLiveView';
import { resolveLiveVehicles } from '../../../utils/liveResolveVehicles';
import { LIVE_AGENCY_BBOXES } from '../../../../shared/livePollingConfig';
import { buildRouteKey, splitRouteKey } from '../../../../shared/routeKey';
import { MIN_LIVE_ZOOM } from './constants';
import type { FocusArea, FocusedVehicle, Props, RouteLayerFn, SetState } from './types';

type Args = {
  active: boolean;
  agencies: Agency[];
  routeRequest: Exclude<Props['routeRequest'], undefined>;
  visibleSlugs: string[];
  vehiclesBySlug: Record<string, LiveVehicle[]>;
  loadingBySlug: Record<string, boolean>;
  errorBySlug: Record<string, string | null>;
  routeLayer: RouteLayerFn;
  selectedRoute: string | null;
  setSelectedRoute: SetState<string | null>;
  setFocusedVehicle: SetState<FocusedVehicle | null>;
  setFocusArea: SetState<FocusArea | null>;
  pendingRouteRef: React.MutableRefObject<string | null>;
  /** CIV-6108: a route handed over from a link (useLiveRouteRequest's open), by its Live key. */
  onRequestOpen?: (key: string) => void;
};

/** Every vehicle in view with its direction filled in, the route handed over from the map, and the loading and error state. */
export function useLiveResolvedVehicles({ active, agencies, routeRequest, visibleSlugs, vehiclesBySlug, loadingBySlug, errorBySlug, routeLayer, selectedRoute, setSelectedRoute, setFocusedVehicle, setFocusArea, pendingRouteRef, onRequestOpen }: Args) {
  // The picked route's vehicles' directions from their trips (the analysis's timetable, via useLiveTripDirections below).
  const [tripDirections, setTripDirections] = useState<ReadonlyMap<string, number> | null>(null);

  // Fill missing direction metadata from static directional route shapes. Some
  // GTFS-RT feeds provide vehicle positions without direction_id or headsign.
  // One reading for every Live view (resolveLiveVehicles, CIV-3159): Studio's panel resolves its vehicles the same way.
  const resolvedVehiclesBySlug = useMemo(() => {
    const resolved: Record<string, LiveVehicle[]> = {};
    for (const [slug, vehicles] of Object.entries(vehiclesBySlug)) {
      resolved[slug] = resolveLiveVehicles(vehicles, routeLayer(slug), tripDirections, v => buildRouteKey(slug, v.routeShortName) === selectedRoute);
    }
    return resolved;
  }, [vehiclesBySlug, routeLayer, selectedRoute, tripDirections]);

  useLiveRouteRequest({
    active, routeRequest, visibleSlugs, pendingRouteRef,
    open: key => { setFocusedVehicle(null); onRequestOpen?.(key); setSelectedRoute(key); },
    flyTo: slug => {
      const bbox = agencyFrameBounds(agencies, slug, LIVE_AGENCY_BBOXES[slug]);
      if (bbox) setFocusArea({ bounds: bbox, minZoom: MIN_LIVE_ZOOM + 0.2, ts: Date.now() });
    },
  });


  // Clear selected route when it's no longer in view
  useEffect(() => {
    if (!selectedRoute) return;
    if (!visibleSlugs.includes(splitRouteKey(selectedRoute).agencySlug)) {
      setSelectedRoute(null);
      setFocusedVehicle(null);
    }
  }, [visibleSlugs, selectedRoute, setSelectedRoute, setFocusedVehicle]);

  const allVehicles = useMemo(() => Object.values(resolvedVehiclesBySlug).flat(), [resolvedVehiclesBySlug]);
  const isLoading = Object.values(loadingBySlug).some(Boolean);
  const errors = Object.values(errorBySlug).filter(Boolean) as string[];

  return { tripDirections, setTripDirections, allVehicles, isLoading, errors };
}
