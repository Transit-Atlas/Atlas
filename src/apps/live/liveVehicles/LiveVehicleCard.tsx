import { useMemo, type ReactNode } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { CardBackLink } from '../../../components/CardBack';
import Tag from '../../../components/ui/Tag';
import { HOVER_TRANSITION } from '../../../styles';
import { LocateFixed } from 'lucide-react';
import { LIVE_FOLLOW_LABEL, LIVE_FOLLOWING_LABEL } from '../../../../shared/liveWording';
import { CardDirectionRow, CardReportButton, SidebarCardHeaderBlock, SidebarCardSection, SidebarCardShell, REPORT_REASON } from '../../../components/Interval/cardUi';
import { getVehicleColors } from '../../../../shared/colors';
import { liveReportFlagTitle, LIVE_TAB_LABEL } from '../../../../shared/noticeCopy';
import { liveVehicleReportDetails } from '../components/liveReport';
import type { useLiveLateness } from '../../../hooks/useLiveLateness';
import { cardTripEnd, mapStopPatterns, nextStopIdAfter, placedRows, stopPatternsByMapDirection, vehicleCardLayout, vehicleCardRows, vehicleRowName, type VehicleCardStop } from '../../../../shared/vehicleCardModel';
import { tidyStopName } from '../../../../shared/liveStopName';
import { replacementBusText } from '../../../../shared/headsignDisplay';
import { CARD_NOTE } from '../../../styles';
import { LiveStopStrip, fadeIn } from './LiveStopStrip';
import type { useRouteAnalysis } from '../../../hooks/useRouteAnalysisPatterns';
import type { ColorMode, RouteId } from './types';

interface Props {
  selectedGroup: RouteId;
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
  /** CIV-6092: opens a strip stop's card through the host page's own stop-click path (its composite id, as a map click sends, and the vehicle's direction, for a page showing the other way); left out, stops stay plain text. */
  onStopClick?: (compositeId: string, directionId?: number | null) => void;
  /** CIV-6092: the agency's map data, for a stop the route's analysis doesn't hold (a detour just ended: the 504 back on King St West). */
  mapStops?: GeoJSON.FeatureCollection;
  /** Studio opens a stop's card only from its analysis, so there a stop only the map holds stays plain text. */
  analysisStopsOnly?: boolean;
}

export function LiveVehicleCard({
  selectedGroup, cardVehicle, routeCardTitle, reportAgencyName, hasAgencies, selectedAgencyName, allListed, selectedRouteModeWord,
  selectedRouteModeLabel, cardDirectionLabel, cardAnalysis, cardAnalysisSettled, cardDirectionsReady, cardNowSec, measuredLateness, colorMode, onBack, backTo = LIVE_TAB_LABEL, following = false, onFollow, onStopClick, mapStops, analysisStopsOnly = false,
}: Props) {
  // CIV-5299 (Ryan picked 1): a header (vehicle, direction, status), the trip's stop strip and small print, from the
  // card's own rows (vehicleCardLayout), so every word is the rows' own.
  const layout = vehicleCardLayout(placedRows(vehicleCardRows(cardVehicle, cardDirectionLabel, cardTripEnd(cardVehicle.headsign, cardDirectionLabel, cardAnalysis), cardNowSec, measuredLateness), cardDirectionsReady && cardAnalysisSettled), measuredLateness);
  const leftStops = layout.stops.filter(st => !st.next);
  const nextStop = layout.stops.find(st => st.next);
  const lastLeft = leftStops[leftStops.length - 1];
  const lastLeftId = lastLeft?.stopId ?? null;
  const lastLeftName = lastLeft?.name ?? null;
  const nextName = nextStop?.name ?? null;
  // CIV-6092: a strip stop is a button only when the route's stops (the analysis patterns and the map's own lines) hold
  // its name: by its id when that id has this name there (the TTC's live timetable numbers stops its own way, so its id
  // alone can be another stop's), else when the name is one stop's alone. Only the vehicle's own direction counts, so the
  // stop across the street never opens in its place; with no direction known, every direction does. The next stop first takes the pattern
  // stop after the last left one (nextStopIdAfter), so a loop serving its name twice still opens the visit ahead.
  // No match, plain text.
  const mapPatterns = useMemo(() => mapStopPatterns(mapStops, selectedGroup.routeShortName), [mapStops, selectedGroup.routeShortName]);
  const stopTarget = useMemo(() => {
    if (!onStopClick) return undefined;
    const slug = selectedGroup.agencySlug;
    const byDir = stopPatternsByMapDirection(cardAnalysis?.stopPatterns, mapPatterns);
    const own = cardVehicle.directionId != null ? byDir[String(cardVehicle.directionId)] : undefined;
    const patterns = own ?? Object.values(byDir).flat();
    const byName = new Map<string, Set<string>>();
    for (const p of patterns) for (const s of p.stops) {
      const key = tidyStopName(s.name);
      byName.set(key, (byName.get(key) ?? new Set()).add(s.stopId));
    }
    const analysed = analysisStopsOnly ? new Set(Object.values(cardAnalysis?.stopPatterns ?? {}).flat().flatMap(p => p.stops.map(s => s.stopId))) : null;
    const followingId = nextName ? nextStopIdAfter(patterns, lastLeftName ? [{ name: lastLeftName, stopId: lastLeftId ?? undefined }] : [], nextName) : null;
    return (stop: VehicleCardStop): string | null => {
      const found = byName.get(tidyStopName(stop.name));
      const id = stop.next && followingId ? followingId
        : stop.stopId && found?.has(stop.stopId) ? stop.stopId
        : found?.size === 1 ? [...found][0] : null;
      return id && (!analysed || analysed.has(id)) ? `${slug}::${id}` : null;
    };
  }, [onStopClick, cardAnalysis, mapPatterns, analysisStopsOnly, cardVehicle.directionId, selectedGroup.agencySlug, lastLeftId, lastLeftName, nextName]);
  // A replacement bus says so under the title, in the hover box's own words (replacementBusText).
  const replacement = replacementBusText(cardVehicle.replacementBus);
  return (
    <SidebarCardShell>
      <SidebarCardHeaderBlock>
        {/* Same header as the Live route card, with the report flag beside it as on the static route card (CIV-932). */}
        {/* CIV-2041: back to the list, titled "Live" whatever agencies are on screen. CIV-5301: on its own line above the
            title and its buttons, wrapping rather than cut short, so Follow beside the flag never crowds it. */}
        <CardBackLink onClick={onBack} wrap>
          {backTo}
        </CardBackLink>
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            {routeCardTitle}
            {replacement && <p className={CARD_NOTE}>{replacement}</p>}
          </div>
          {onFollow && (
            // CIV-5301 (Ryan picked 1): Follow, beside the flag; the map keeps the vehicle centred until it is dragged or the card closes.
            // Ryan: "the icons should look consistent": a plain icon button like the flag beside it (same lucide set, size,
            // stroke and padding), no pill; on, it takes the shared selected tint behind it and full-strength ink.
            <button
              type="button"
              onClick={onFollow}
              aria-pressed={following}
              // Ryan picked the icon only, with the word on hover; screen readers read the same word.
              title={following ? LIVE_FOLLOWING_LABEL : LIVE_FOLLOW_LABEL}
              aria-label={following ? LIVE_FOLLOWING_LABEL : LIVE_FOLLOW_LABEL}
              data-testid="live-follow"
              className={`shrink-0 rounded p-1 ${following ? 'bg-[var(--control-active-bg)] text-[var(--control-active-fg)]' : 'text-[var(--text-dim)] hover:text-[var(--accent)]'} ${HOVER_TRANSITION}`}
            >
              <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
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
        {(() => {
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
                  // Fades to each new reading (CIV-5299, "But 1").
                  <span key={layout.status.value} style={{ color: colour(layout.status.status), ...fadeIn }} className="ml-auto shrink-0 text-xs font-black whitespace-nowrap">{layout.status.value}</span>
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
                <LiveStopStrip key={cardVehicle.id} stops={layout.stops} colour={colour} stopTarget={stopTarget} onStopClick={onStopClick ? (compositeId) => onStopClick(compositeId, cardVehicle.directionId ?? null) : undefined} />
              )}
              {layout.smallPrint.length > 0 && <p className={CARD_NOTE}>{layout.smallPrint.map((text, k) => <span key={k}>{k > 0 && ' · '}{text}</span>)}</p>}
            </div>
          );
        })()}
      </SidebarCardSection>
    </SidebarCardShell>
  );
}
