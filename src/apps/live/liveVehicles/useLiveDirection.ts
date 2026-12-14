import { useEffect, useState } from 'react';
import { useMapDismiss } from '../../../hooks/useMapDismiss';
import { useLiveViewUrl } from '../../../hooks/useLiveView';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import type { VehicleCardFrom } from './vehicleCardBack';
import type { FocusedVehicle, RouteGroup, SetState } from './types';

type Args = {
  dismissKey: number | undefined;
  active: boolean;
  selectedRoute: string | null;
  selectedGroup: RouteGroup | null;
  cardVehicle: LiveVehicle | null;
  pendingRouteRef: React.MutableRefObject<string | null>;
  openVehicleCard: (vehicle: LiveVehicle) => void;
  setVehicleCard: SetState<{ routeKey: string; id: string; from: VehicleCardFrom } | null>;
  setVehiclePick: SetState<string[] | null>;
  setSelectedRoute: SetState<string | null>;
  setFocusedVehicle: SetState<FocusedVehicle | null>;
};

/** The picked destination within a route, closing cards on an empty-map click, and the view's link. */
export function useLiveDirection({ dismissKey, active, selectedRoute, selectedGroup, cardVehicle, pendingRouteRef, openVehicleCard, setVehicleCard, setVehiclePick, setSelectedRoute, setFocusedVehicle }: Args) {
  // Direction drill-down within a route
  const [selectedDirection, setSelectedDirection] = useState<string | null>(null);
  // CIV-3816 (#2115): an empty-map click or Escape closes the open card, as on the regular map (useMapDismiss).
  useMapDismiss(dismissKey, active, () => {
    setVehicleCard(null);
    setVehiclePick(null);
    setSelectedDirection(null);
    setSelectedRoute(null);
    setFocusedVehicle(null);
  });
  useEffect(() => { setSelectedDirection(null); }, [selectedRoute]);
  useLiveViewUrl({
    active, selectedRoute, cardVehicleId: cardVehicle?.id ?? null, selectedDirection, selectedGroup, pendingRouteRef,
    onRestore: (vehicle, group) => {
      if (vehicle) openVehicleCard(vehicle);
      if (group) setSelectedDirection(group);
    },
  });
  return { selectedDirection, setSelectedDirection };
}
