import { useMemo } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { PickVehicleList } from './PickVehicleList';
import type { ColorMode } from './types';
import { searchFold } from '../../../../shared/searchFold';

/**
 * Whether the words typed are this vehicle's number ("4503"): the whole number only, so "50" doesn't pull in every 50xx car
 * (#1470). The one rule for main Live's search and Studio's (CIV-6001).
 */
export const isVehicleNumber = (v: Pick<LiveVehicle, 'id' | 'vehicleLabel'>, query: string): boolean => {
  const q = searchFold(query);
  return q !== '' && (searchFold(v.id) === q || (v.vehicleLabel != null && searchFold(v.vehicleLabel) === q));
};

/** The vehicles whose whole number was typed. */
export const useVehiclesByNumber = (vehicles: readonly LiveVehicle[] | undefined, query: string): LiveVehicle[] =>
  useMemo(() => (vehicles ?? []).filter(v => isVehicleNumber(v, query)), [vehicles, query]);

/**
 * CIV-6048: the vehicle a search found by its number, named, its row opening its card: main Live's search and Studio's draw
 * this one list (main Live listed only the vehicle's route). Opening one ends the search.
 */
export function VehicleNumberResults({ found, colorMode, modeWordFor, vehicleNounFor, onOpen, onSearchDone }: {
  found: LiveVehicle[];
  colorMode: ColorMode;
  modeWordFor: (agencySlug: string, routeShortName: string) => string;
  vehicleNounFor: (agencySlug: string, routeShortName: string) => string;
  onOpen: (v: LiveVehicle) => void;
  onSearchDone?: () => void;
}) {
  return <PickVehicleList pickVehicles={found} colorMode={colorMode} modeWordFor={modeWordFor} vehicleNounFor={vehicleNounFor} onPick={v => { onOpen(v); onSearchDone?.(); }} />;
}
