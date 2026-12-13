import type { ReactNode } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { CardBackLink } from '../../../components/CardBack';
import Tag from '../../../components/ui/Tag';
import { HOVER_TRANSITION } from '../../../styles';
import { LocateFixed } from 'lucide-react';
import { LIVE_FOLLOW_LABEL, LIVE_FOLLOWING_LABEL, LIVE_FOLLOW_TITLE } from '../../../../shared/liveWording';
import { CardDirectionRow, CardReportButton, SidebarCardHeaderBlock, SidebarCardSection, SidebarCardShell, REPORT_REASON } from '../../../components/Interval/cardUi';
import { getVehicleColors } from '../../../../shared/colors';
import { liveReportFlagTitle, LIVE_TAB_LABEL } from '../../../../shared/noticeCopy';
import { liveVehicleReportDetails } from '../components/liveReport';
import type { useLiveLateness } from '../../../hooks/useLiveLateness';
import { cardTripEnd, placedRows, vehicleCardRows, vehicleRowName } from '../../../../shared/vehicleCardModel';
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
  /** CIV-5301: whether the map follows this vehicle, and the Follow button's toggle; no button when left out. */
  following?: boolean;
  onFollow?: () => void;
}

export function LiveVehicleCard({
  selectedGroup, cardVehicle, routeCardTitle, reportAgencyName, hasAgencies, selectedAgencyName, allListed, selectedRouteModeWord,
  selectedRouteModeLabel, cardDirectionLabel, cardAnalysis, cardAnalysisSettled, cardDirectionsReady, cardNowSec, measuredLateness, colorMode, onBack, backTo = LIVE_TAB_LABEL, following = false, onFollow,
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
          {onFollow && (
            // CIV-5301 (Ryan picked 1): Follow, beside the flag; the map keeps the vehicle centred until it is dragged or the card closes.
            <button
              type="button"
              onClick={onFollow}
              aria-pressed={following}
              title={LIVE_FOLLOW_TITLE}
              data-testid="live-follow"
              className={`shrink-0 inline-flex items-center gap-1 p-1 text-xs ${following ? 'font-bold text-[var(--accent)]' : 'text-[var(--text-dim)] hover:text-[var(--accent)]'} ${HOVER_TRANSITION}`}
            >
              <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
              {following ? LIVE_FOLLOWING_LABEL : LIVE_FOLLOW_LABEL}
            </button>
          )}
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
        {placedRows(vehicleCardRows(cardVehicle, cardDirectionLabel, cardTripEnd(cardVehicle.headsign, cardDirectionLabel, cardAnalysis), cardNowSec, measuredLateness), cardDirectionsReady && cardAnalysisSettled).map(row => (
          // #1876: the route card's direction row, as the vehicle list above uses it: the label in regular weight and only
          // the figure you scan for (the vehicle's early or late reading) in bold, the type rule of CIV-918.
          <CardDirectionRow
            key={row.label}
            label={row.label}
            labelWeight="regular"
            // Every row's value sits beside its label when it fits and otherwise drops to its own line at the right edge,
            // never at the left: "Left" and "Next stop" alike (CIV-2033).
            labelFit
            valueEnd
            value={
              <span
                style={row.status && row.status !== 'no_data' ? { color: getVehicleColors(row.status, colorMode).border } : undefined}
                className={`text-xs leading-snug text-right min-w-0 ${row.status ? 'font-black' : 'font-normal text-[var(--text-primary)]'}`}
              >
                {row.tag ? (
                  // The name stays whole; the tag drops under it when both don't fit on one line.
                  <span className="inline-flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1">
                    <span>{row.value}</span>
                    <Tag className="whitespace-nowrap">{row.tag}</Tag>
                  </span>
                ) : row.value}
              </span>
            }
          />
        ))}
      </SidebarCardSection>
    </SidebarCardShell>
  );
}
