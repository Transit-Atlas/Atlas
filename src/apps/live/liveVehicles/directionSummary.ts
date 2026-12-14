import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { vehicleStatus } from '../../../../shared/colors';
import { vehicleModeCount } from '../../../../shared/format';

/** One-line summary of a destination's vehicles: "10 vehicles · 2 late" (a streetcar route), "3 buses". */
export function directionSummary(vehicles: LiveVehicle[], modeWord: string): string {
  const count = vehicleModeCount(vehicles.length, modeWord);
  const late = vehicles.filter(v => vehicleStatus(v) === 'late').length;
  return late > 0 ? `${count} · ${late} late` : count;
}
