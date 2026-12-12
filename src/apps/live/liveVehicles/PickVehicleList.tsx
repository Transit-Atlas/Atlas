import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import RouteListRow from '../../../components/RouteListRow';
import { getVehicleColors } from '../../../../shared/colors';
import { cleanRouteShortName, GENERIC_VEHICLE } from '../../../../shared/format';
import { delayLabel, vehicleCardName, vehicleRowName } from '../../../../shared/vehicleCardModel';
import type { ColorMode } from './types';

interface Props {
  pickVehicles: LiveVehicle[];
  colorMode: ColorMode;
  modeWordFor: (agencySlug: string, routeShortName: string) => string;
  vehicleNounFor: (agencySlug: string, routeShortName: string) => string;
  onPick: (v: LiveVehicle) => void;
}

/** Overlapping dots: one row per vehicle under the click. */
export function PickVehicleList({ pickVehicles, colorMode, modeWordFor, vehicleNounFor, onPick }: Props) {
  return <>{
              pickVehicles.map((v, i) => {
                const modeWord = modeWordFor(v.agencySlug, v.routeShortName);
                const colors = getVehicleColors(v.status, colorMode);
                // CIV-2044 (Ryan: "1", "Streetcar 4632 · 501"): each row is one vehicle, so it leads with the vehicle.
                const number = vehicleCardName(v, GENERIC_VEHICLE);
                return (
                  <RouteListRow
                    key={v.id}
                    shortName={number ? `${vehicleNounFor(v.agencySlug, v.routeShortName)} ${number}` : vehicleRowName(v, i, modeWord)}
                    name={`· ${cleanRouteShortName(v.routeShortName)}`}
                    onClick={() => onPick(v)}
                    variant="spaced"
                    right={delayLabel(v) ? (
                      <span
                        style={{ color: v.status === 'no_data' ? undefined : colors.border }}
                        className={`text-xs font-black shrink-0 whitespace-nowrap ml-3 ${v.status === 'no_data' ? 'text-[var(--text-muted)]' : ''}`}
                      >
                        {delayLabel(v)}
                      </span>
                    ) : undefined}
                  />
                );
              })
  }</>;
}
