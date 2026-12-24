import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import CardDirectionRow from '../../../components/Interval/RouteDirectionRow';
import { CARD_NOTICE } from '../../../styles';
import { getVehicleColors } from '../../../../shared/colors';
import { speedText } from '../../../../shared/unitText';
import { delayLabel, vehicleRowName } from '../../../../shared/vehicleCardModel';
import type { ColorMode } from './types';

interface Props {
  vehicles: LiveVehicle[];
  colorMode: ColorMode;
  selectedRouteModeWord: string;
  onVehicleClick: (v: LiveVehicle) => void;
}

/** The open destination's vehicles, every one, one row each (CIV-6330); listed right under that destination's row (Ryan, 2026-11-27). */
export function LiveVehicleList({ vehicles, colorMode, selectedRouteModeWord, onVehicleClick }: Props) {
  return (
          <div className="space-y-2">
          {vehicles.map((v, i) => {
            const colors = getVehicleColors(v.status, colorMode);
            return (
              // The route card's direction row (CIV-1117 preview), with the vehicle's delay at the right end.
              <CardDirectionRow
                key={v.id}
                label={vehicleRowName(v, i, selectedRouteModeWord)}
                labelWeight="regular"
                singleLine
                onClick={() => onVehicleClick(v)}
                // No status at all where the feed gives none (TTC streetcars), not an empty field (CIV-1043).
                // One line per vehicle (CIV-1125 option B): the speed beside the delay, at the right.
                value={(v.speedKmh != null || delayLabel(v)) ? (
                  <span className="inline-flex items-center gap-2 shrink-0 whitespace-nowrap">
                    {v.speedKmh != null && <span className={CARD_NOTICE}>{speedText(v.speedKmh)}</span>}
                    {delayLabel(v) && (
                      <span
                        style={{ color: v.status === 'no_data' ? undefined : colors.border }}
                        className={`text-xs font-black ${v.status === 'no_data' ? 'text-[var(--text-muted)]' : ''}`}
                      >
                        {delayLabel(v)}
                      </span>
                    )}
                  </span>
                ) : undefined}
              />
            );
          })}
          </div>
  );
}
