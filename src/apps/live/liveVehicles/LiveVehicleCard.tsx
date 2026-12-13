import type { ReactNode } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { CardBackLink } from '../../../components/CardBack';
import Tag from '../../../components/ui/Tag';
import { CardDirectionRow, CardReportButton, SidebarCardHeaderBlock, SidebarCardSection, SidebarCardShell, REPORT_REASON } from '../../../components/Interval/cardUi';
import { getVehicleColors } from '../../../../shared/colors';
import { liveReportFlagTitle, LIVE_TAB_LABEL } from '../../../../shared/noticeCopy';
import { liveVehicleReportDetails } from '../components/liveReport';
import type { useLiveLateness } from '../../../hooks/useLiveLateness';
import { cardTripEnd, placedRows, vehicleCardLayout, vehicleCardRows, vehicleRowName } from '../../../../shared/vehicleCardModel';
import { CARD_NOTE } from '../../../styles';
import type { useRouteAnalysis } from '../../../hooks/useRouteAnalysisPatterns';
import type { ColorMode, RouteGroup } from './types';

interface Props {
  selectedGroup: RouteGroup;
  cardVehicle: LiveVehicle;
  routeCardTitle: ReactNode;
  reportAgencyName: string | null;
  hasAgencies: boolean;
  selectedAgencyName: string | null;
  allListed: LiveVehicle[];
  selectedRouteModeWord: string;
  selectedRouteModeLabel: string | null;
  cardDirectionLabel: string | undefined;
  cardAnalysis: ReturnType<typeof useRouteAnalysis>['value'];
  cardAnalysisSettled: boolean;
  cardDirectionsReady: boolean;
  cardNowSec: number;
  /** CIV-2033: the card's Status and Left rows, measured at the last stop the vehicle left. */
  measuredLateness: ReturnType<typeof useLiveLateness>;
  colorMode: ColorMode;
  onBack: () => void;
  /** CIV-5302: the screen the back link returns to (vehicleCardBack); Live when left out. */
  backTo?: string;
}

export function LiveVehicleCard({
  selectedGroup, cardVehicle, routeCardTitle, reportAgencyName, hasAgencies, selectedAgencyName, allListed, selectedRouteModeWord,
  selectedRouteModeLabel, cardDirectionLabel, cardAnalysis, cardAnalysisSettled, cardDirectionsReady, cardNowSec, measuredLateness, colorMode, onBack, backTo = LIVE_TAB_LABEL,
}: Props) {
  return (
    <SidebarCardShell>
      <SidebarCardHeaderBlock>
        {/* Same header as the Live route card, with the report flag beside it as on the static route card (CIV-932). */}
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            {/* CIV-2041: back to the list, titled "Live" whatever agencies are on screen. */}
            <CardBackLink onClick={onBack}>
              {backTo}
            </CardBackLink>
            {routeCardTitle}
          </div>
          <CardReportButton
            title={liveReportFlagTitle(reportAgencyName, hasAgencies, selectedGroup.routeShortName, vehicleRowName(cardVehicle, Math.max(0, allListed.findIndex(v => v.id === cardVehicle.id)), selectedRouteModeWord))}
            details={liveVehicleReportDetails({ agencySlug: selectedGroup.agencySlug, agencyName: selectedAgencyName ?? selectedGroup.agencySlug, routeShortName: selectedGroup.routeShortName, vehicle: cardVehicle })}
            showLiveReason
            excludeReasons={[REPORT_REASON.stop]}
          />
        </div>
      </SidebarCardHeaderBlock>
      {/* CIV-2024: the heading names the mode ("Streetcar", where the vehicle word alone would be "Vehicle"); the
          vehicle's number is the card's first row. */}
      <SidebarCardSection label={selectedRouteModeLabel ?? selectedRouteModeWord}>
        {(() => {
          // CIV-5299 (Ryan picked 1): a header (vehicle, direction, status), the trip's stop strip and small print, from the
          // card's own rows (vehicleCardLayout), so every word is the rows' own.
          const layout = vehicleCardLayout(placedRows(vehicleCardRows(cardVehicle, cardDirectionLabel, cardTripEnd(cardVehicle.headsign, cardDirectionLabel, cardAnalysis), cardNowSec, measuredLateness), cardDirectionsReady && cardAnalysisSettled), measuredLateness);
          const colour = (status: string | null | undefined) => (status && status !== 'no_data' ? getVehicleColors(status as LiveVehicle['status'], colorMode).border : undefined);
          return (
            <div className="space-y-2" data-testid="vehicle-card-layout">
              <div className="flex items-baseline gap-2 min-w-0">
                <p className="min-w-0 text-sm leading-snug text-[var(--text-primary)]">
                  {layout.vehicle && <span className="font-black">{layout.vehicle}</span>}
                  {layout.vehicle && layout.direction && ' '}
                  {layout.direction && <span>{layout.direction.value}</span>}
                </p>
                {layout.status && (
                  <span style={{ color: colour(layout.status.status) }} className="ml-auto shrink-0 text-xs font-black whitespace-nowrap">{layout.status.value}</span>
                )}
              </div>
              {layout.endsAt && (
                <CardDirectionRow
                  label={layout.endsAt.label}
                  labelWeight="regular"
                  labelFit
                  valueEnd
                  value={layout.endsAt.tag ? (
                    <span className="inline-flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1 text-xs"><span>{layout.endsAt.value}</span><Tag className="whitespace-nowrap">{layout.endsAt.tag}</Tag></span>
                  ) : <span className="text-xs">{layout.endsAt.value}</span>}
                />
              )}
              {layout.stops.length > 0 && (
                // CIV-5300: each stop the trip left, its dot in its status colour by the agency's on-time rule, then the next stop.
                <ol className="relative max-h-48 overflow-y-auto pl-4" data-testid="vehicle-stop-strip">
                  <span aria-hidden="true" className="absolute left-1 top-2 bottom-2 w-0.5 bg-[var(--border-primary)]" />
                  {layout.stops.map((st, k) => (
                    <li key={`${st.name}:${k}`} className="relative flex items-baseline gap-2 py-0.5 text-xs leading-snug">
                      <span
                        aria-hidden="true"
                        className="absolute -left-4 top-[5px] h-2.5 w-2.5 rounded-full"
                        style={st.next ? { background: 'var(--bg-primary)', border: '1.5px solid var(--text-dim)' } : { background: colour(st.status) ?? 'var(--text-dim)' }}
                      />
                      <span className={`min-w-0 ${st.next ? 'font-bold' : ''} text-[var(--text-primary)]`}>{st.next && st.label ? `${st.label}: ` : ''}{st.name}</span>
                      {st.value && <span style={{ color: colour(st.status) }} className="ml-auto shrink-0 font-black whitespace-nowrap">{st.value}</span>}
                    </li>
                  ))}
                </ol>
              )}
              {layout.smallPrint.length > 0 && <p className={CARD_NOTE}>{layout.smallPrint.join(' · ')}</p>}
            </div>
          );
        })()}
      </SidebarCardSection>
    </SidebarCardShell>
  );
}
