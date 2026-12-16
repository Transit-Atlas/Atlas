import { useEffect, useRef } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { useLiveVehiclesMapOverlay } from '../../../context/LiveVehiclesMapOverlay';
import { liveVehiclesFingerprint } from '../../../utils/liveVehiclesFingerprint';
import type { MapFocus } from '../../../utils/routeFocus';
import type { FocusArea, FocusedVehicle, VehicleFly } from './types';

interface Args {
  active: boolean;
  allVehicles: LiveVehicle[];
  focusedVehicle: FocusedVehicle | null;
  vehicleFly: VehicleFly | null;
  /** A stop fly from a vehicle card stop (Studio's Live); absent on main Live, whose stop selection frames the stop itself. */
  stopFly?: VehicleFly | null;
  cardVehicleId: string | null;
  mapRouteKey: string | null;
  focus: MapFocus | null;
  focusArea: FocusArea | null;
  cardRef: React.RefObject<HTMLDivElement | null>;
  setOverlay: ReturnType<typeof useLiveVehiclesMapOverlay>['setOverlay'];
  openVehicleCard: (vehicle: LiveVehicle) => void;
  setVehiclePick: (ids: string[] | null) => void;
  /** CIV-5301: the vehicle Follow is on for, and what ends it. */
  followVehicle?: { agencySlug: string; id: string } | null;
  onFollowEnd?: () => void;
}

export function useLiveMapOverlay({ active, allVehicles, focusedVehicle, vehicleFly, stopFly = null, cardVehicleId, mapRouteKey, focus, focusArea, cardRef, setOverlay, openVehicleCard, setVehiclePick, followVehicle = null, onFollowEnd }: Args) {
  // Update map overlay — no cleanup that nulls overlay (prevents zoom-reset on poll).
  // Fingerprint skips setOverlay when poll data is unchanged so MapCanvas/deck don't churn.
  const lastOverlayFpRef = useRef('');
  // The page clears the overlay when it goes, so the same vehicles draw again if it comes straight back.
  useEffect(() => () => { lastOverlayFpRef.current = ''; }, []);
  useEffect(() => {
    if (!active) {
      lastOverlayFpRef.current = '';
      return;
    }
    const fp = [
      liveVehiclesFingerprint(allVehicles),
      mapRouteKey ?? '',
      focus ? `${focus.agencySlug}::${focus.routeShortName}::${focus.ids?.join(',') ?? '*'}` : '',
      focusedVehicle?.id ?? '',
      focusedVehicle?.ts ?? '',
      vehicleFly?.ts ?? '',
      stopFly?.ts ?? '',
      cardVehicleId ?? '',
      focusArea?.ts ?? '',
      followVehicle ? `${followVehicle.agencySlug}::${followVehicle.id}` : '',
    ].join('::');
    if (fp === lastOverlayFpRef.current) return;
    lastOverlayFpRef.current = fp;
    setOverlay({
      vehicles: allVehicles, focusedVehicle, vehicleFly, stopFly, vehicleCardId: cardVehicleId, mapRouteKey, focus, cardRef, focusArea, followVehicle, onFollowEnd,
      onMapClick: (_lonLat, vehicles) => {
        if (vehicles.length === 1) { openVehicleCard(vehicles[0]); return; }
        if (vehicles.length > 1) { setVehiclePick(vehicles.map(v => v.id)); return; }
        setVehiclePick(null);
      },
    });
  }, [active, allVehicles, focusedVehicle, vehicleFly, stopFly, cardVehicleId, mapRouteKey, focus, focusArea, setOverlay, cardRef, openVehicleCard, setVehiclePick, followVehicle, onFollowEnd]);
}
