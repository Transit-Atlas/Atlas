import { useEffect, useMemo, useState } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { mergeIntoCardRows, orderAlongRoute } from '../../../../shared/liveGrouping';
import type { RouteId, RouteLayerFn } from './types';

interface Args {
  destination: string | null;
  vehiclesByDirection: ReturnType<typeof mergeIntoCardRows> | null;
  listVehicles: LiveVehicle[];
  selectedGroup: RouteId | null;
  routeLayer: RouteLayerFn;
  selectedRoute: string | null;
  selectedDirection: string | null;
}

/**
 * The open destination's vehicles (or the whole route's, where they can't be told apart), every one of them, along the route from first
 * stop to last (Ryan, CIV-1125). CIV-6330 (Ryan, "1 and next": "List them all on both"): Live's card named only as many as fit without
 * scrolling and counted the rest ("and 11 other vehicles"), which could be opened only from the map.
 */
export function useVehicleList({ destination, vehiclesByDirection, listVehicles, selectedGroup, routeLayer, selectedRoute, selectedDirection }: Args) {
  const allListed = useMemo(() => {
    const list = destination ? (vehiclesByDirection?.get(destination) ?? []) : listVehicles;
    const fc = selectedGroup ? routeLayer(selectedGroup.agencySlug) : undefined;
    return fc && selectedGroup ? orderAlongRoute(list, fc.features, selectedGroup.routeShortName) : list;
  }, [destination, vehiclesByDirection, listVehicles, selectedGroup, routeLayer]);
  // CIV-2901: the route card's vehicle list, closed until "N vehicles ›" is tapped; a new route or direction closes it.
  const [vehiclesOpen, setVehiclesOpen] = useState(false);
  useEffect(() => { setVehiclesOpen(false); }, [selectedRoute, selectedDirection]);
  return { allListed, vehiclesOpen, setVehiclesOpen };
}
