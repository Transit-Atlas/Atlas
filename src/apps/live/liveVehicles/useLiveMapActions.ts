import { useCallback, useEffect, useMemo } from 'react';
import type { Agency } from '../../../App';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { buildRouteKey, splitRouteKey } from '../../../../shared/routeKey';
import { liveRouteKeyNow } from './liveRouteKeyNow';
import type { VehicleCardFrom } from './vehicleCardBack';
import { useAgencyGeoFetch } from './useLiveCardEffects';
import type { FocusArea, FocusedVehicle, RouteLayerFn, SetState, VehicleFly } from './types';

type Overlay = ReturnType<typeof import('../../../context/LiveVehiclesMapOverlay').useLiveVehiclesMapOverlay>['setOverlay'];

type Args = {
  selectedRoute: string | null;
  selectedRouteRef: React.MutableRefObject<string | null>;
  vehiclesBySlug: Record<string, LiveVehicle[]>;
  routeLayer: RouteLayerFn;
  agencies: Agency[];
  active: boolean;
  setOverlay: Overlay;
  setLocalLayers: SetState<Record<string, GeoJSON.FeatureCollection>>;
  setSelectedRoute: SetState<string | null>;
  setVehiclePick: SetState<string[] | null>;
  setVehicleCard: SetState<{ routeKey: string; id: string; from: VehicleCardFrom } | null>;
  setVehicleFly: SetState<VehicleFly | null>;
  setFocusedVehicle: SetState<FocusedVehicle | null>;
  setFocusArea: SetState<FocusArea | null>;
};

/** Loads the shapes a picked route needs, the map's key for it, opening a vehicle's card, and clearing the overlay. */
export function useLiveMapActions({ selectedRoute, selectedRouteRef, vehiclesBySlug, routeLayer, agencies, active, setOverlay, setLocalLayers, setSelectedRoute, setVehiclePick, setVehicleCard, setVehicleFly, setFocusedVehicle, setFocusArea }: Args) {
  useAgencyGeoFetch(selectedRoute, vehiclesBySlug, routeLayer, agencies, setLocalLayers);

  // The picked route in the map's own key form, so the map's shared selected-route styling and framing draw it.
  const mapRouteKey = useMemo(() => {
    if (!selectedRoute) return null;
    const { agencySlug: slug, routeId: rsn } = splitRouteKey(selectedRoute);
    const fc = slug ? routeLayer(slug) : undefined;
    return liveRouteKeyNow(slug, fc, rsn);
  }, [routeLayer, selectedRoute]);

  // A vehicle's card, from a dot click, the overlapping-dots pick list, or a shared link.
  const openVehicleCard = useCallback((vehicle: LiveVehicle) => {
    const key = buildRouteKey(vehicle.agencySlug, vehicle.routeShortName);
    setVehiclePick(null);
    const from: VehicleCardFrom = key === selectedRouteRef.current ? 'route' : 'map';
    if (key !== selectedRouteRef.current) setSelectedRoute(key);
    setVehicleCard({ routeKey: key, id: vehicle.id, from });
    // Framed beside the card (or above the phone sheet) like a vehicle picked from the list.
    setVehicleFly({ lat: vehicle.lat, lon: vehicle.lon, ts: Date.now() });
    setFocusedVehicle({ id: vehicle.id, lat: vehicle.lat, lon: vehicle.lon, ts: Date.now() });
  }, [selectedRouteRef, setFocusedVehicle, setSelectedRoute, setVehicleCard, setVehicleFly, setVehiclePick]);

  // Clear overlay when deactivating or unmounting. The camera requests go too, or re-entering Live replays the
  // last vehicle or place flight.
  useEffect(() => {
    if (active) return;
    setOverlay(null);
    setVehicleFly(null);
    setFocusArea(null);
  }, [active, setOverlay, setFocusArea, setVehicleFly]);
  useEffect(() => {
    return () => setOverlay(null);
  }, [setOverlay]);

  return { mapRouteKey, openVehicleCard };
}
