import type { RefObject } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { CardDirectionRow } from '../../../components/Interval/cardUi';
import { CARD_NOTE, CARD_NOTICE } from '../../../styles';
import { getVehicleColors } from '../../../../shared/colors';
import { andOthers } from '../../../../shared/overflowText';
import { speedText } from '../../../../shared/unitText';
import { delayLabel, vehicleRowName } from '../../../../shared/vehicleCardModel';
import type { ColorMode } from './types';

interface Props {
  listRef: RefObject<HTMLDivElement | null>;
  shownVehicles: LiveVehicle[];
  hiddenVehicles: number;
  colorMode: ColorMode;
  selectedRouteModeWord: string;
  onVehicleClick: (v: LiveVehicle) => void;
}

/** The open destination's vehicles, one row each; listed right under that destination's row (Ryan, 2026-11-27). */
export function LiveVehicleList({ listRef, shownVehicles, hiddenVehicles, colorMode, selectedRouteModeWord, onVehicleClick }: Props) {
  return (
          <div ref={listRef} className="space-y-2">
          {shownVehicles.map((v, i) => {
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
          {/* The card never scrolls: at the busiest times it lists as many vehicles as fit and counts the rest (all are on the map). */}
          {hiddenVehicles > 0 && <p className={`${CARD_NOTE} pt-1`}>{andOthers(hiddenVehicles, 'vehicle')}</p>}
          </div>
  );
}
