import { useMemo, useState, useEffect, forwardRef } from 'react';
import { BETA_SITE_URL } from '../../../shared/seo';
import { liveEligibleRoutes } from '../../../shared/livePollingConfig';
import { ATLAS_MODE, FEATURES } from '../../../shared/config';
import { ON_DEMAND_PILL_LABEL, onDemandPillSelected } from '../../utils/onDemandPill';
import type { Agency } from '../../App';
import type { OpenInfoFn } from '../InfoPanel';
import type { AgencyLayers } from '../../hooks/useAgencyData';
import { CARD_NOTICE_FOOTER, CARD_NOTICE_INLINE } from '../../styles';
import { SidebarReportPanel, PanelBody } from '../ui/Panel';
import RouteRowName from '../RouteRowName';
import Pill from '../ui/Pill';
import ModeFilterPillRow from '../ui/ModeFilterPillRow';
import { HIDDEN_AGENCY_NOTE, hiddenAgencyNoteFor } from '../../../shared/hiddenAgencyNote';
import type { DayType, TimePeriod, ShapeProperties } from '../../hooks/useIntervalStats';
import { CARD_SUMMARY, CardHelpNotice, CardSectionLabel, CorrectedDataNotice, NewScheduleDataNotice } from './cardUi';
import { temporaryScheduleUntil } from '../../../shared/feedAvailability';
import { routeCardFeedDates } from '../../../shared/routeCardRoute';
import { expiredFeedNotice } from '../../../shared/noticeCopy';
import { routeNoticeLearnMore } from './panels/routeNoticeLearnMore';
import { BACK_TO_MAP_LABEL, BETA_ROLLOUT_NOTICE, BETA_SERVICE_ROLLOUT_NOTICE, explainerFor, getRolloutNotice, noRoutesMatchText, notOnMapYetNotice, ON_DEMAND_NOT_MAPPED_NOTE, ROUTES_OUTSIDE_FILTERS_NOTICE, routesOutsideFiltersNotice, temporaryScheduleNotice, VIEW_ON_BETA, ON_DEMAND_SERVICE_LABEL } from '../../../shared/noticeCopy';
import { onDemandCoverageNote } from '../../../shared/onDemandCoverage';
import { onDemandRunningNote } from '../../../shared/onDemandAvailability';
import PanelEmpty from '../ui/PanelEmpty';

import { OnDemandServiceCard } from './agencyCard/OnDemandServiceCard';
import { buildHeaderSummary, buildAgencyRouteBuckets } from './agencyCard/agencyRoutes';
import { useAgencyModePills } from './agencyCard/useAgencyModePills';
import { otherZoneServices, OnDemandHoursText } from './agencyCard/onDemandHours';
import { RouteListSection, agencyEmptyMessage } from './agencyCard/RouteListSection';
import { AgencyCardHeader, useAgencyCardHead } from './agencyCard/AgencyCardHeader';

export { getRoutes, buildHeaderSummary, buildAgencyRouteFilters, routeMatchesAgencyFilter, buildAgencyRouteBuckets } from './agencyCard/agencyRoutes';
export { OnDemandHoursRows } from './agencyCard/onDemandHours';
export { agencyEmptyMessage } from './agencyCard/RouteListSection';

/** The map's filters the card reads its routes by; SelectionCards passes them through as they are. */
export interface AgencyCardFilters {
  day: DayType;
  period: TimePeriod;
  maxHeadway: number;
  selectedModes: Set<number>;
  hideSpan: boolean;
  hideLimitedService: boolean;
}

interface Props extends AgencyCardFilters {
  agency: Agency;
  layers: AgencyLayers;
  onRouteSelect: (key: string) => void;
  sidebarLeft?: number;
  searchBarWidth?: number;
  onInfoOpen?: OpenInfoFn;
  onDemandFocus?: boolean;
  onDemandZoneId?: string | null;
  /** The on-demand card's back link to the agency card (CIV-900); shown only when that is a different card. */
  onBackToAgency?: () => void;
  /** Opens one zone's card, as clicking the zone on the map does (the whole-service card's zone rows). */
  onSelectOnDemandZone?: (zoneId: string) => void;
  /** Closes the card: the "← Map" back link every card with nothing before it gets (CIV-929). None on a page whose own panel the card is. */
  onClose?: () => void;
  /**
   * CIV-5554 (Ryan: "it does not look like an agency card whatsoever"; "i thought we were basically merging this card to look like
   * the normal live card"): Studio Live's network card is this card, with Live's figures above its route list and the routes
   * running now as the list (`only`: the routes of the picked mode pill, null for all; `none`: what to say when none of them is out). The page draws the panel around it.
   */
  live?: { figures: React.ReactNode; /** The short names in that list: the mode pills count these, so a pill never promises a route the list hasn't got. A mode with none of them keeps its pill, greyed (CIV-6094). */ listed: ReadonlySet<string>; /** Every short name Live has data for, in view or not: recorded this week, or with a vehicle out now. A greyed pill's reason reads it. */ sent: ReadonlySet<string>; routes: (only: ReadonlySet<string> | null, none: string | null) => React.ReactNode; /** Told the routes of the picked mode pill, null for all (and when the card goes), so the map keeps to them too (CIV-6094). Keep it stable. */ onModeRoutes?: (only: ReadonlySet<string> | null) => void };
  /** The agency's route data failed to load (N27). */
  loadFailed?: boolean;
  /** CIV-6048: Studio's Live card keeps one notice line, the first that applies; the main map shows every notice. */
  oneNotice?: boolean;
  /** #1899: a hidden agency whose route file was never published; its card shows the hidden-agency note. */
  unpublished?: boolean;
}


export const AgencyCard = forwardRef<HTMLDivElement, Props>(function AgencyCard({
  agency,
  layers,
  day,
  period,
  maxHeadway,
  selectedModes,
  hideSpan,
  hideLimitedService,
  onRouteSelect,
  sidebarLeft,
  searchBarWidth,
  onInfoOpen,
  onDemandFocus = false,
  onDemandZoneId = null,
  onBackToAgency,
  onSelectOnDemandZone,
  onClose,
  live,
  oneNotice = false,
  loadFailed = false,
  unpublished = false,
}, ref) {
  // CIV-6087: the mode pills are built once for every card that opens on an agency (useAgencyModePills).
  const { routes, routeFilters, activeFilter, setActiveFilter, filteredRoutes, modeRoutes } = useAgencyModePills({
    layers, slug: agency.slug, day, period, filters: { maxHeadway, selectedModes, hideSpan, hideLimitedService },
    live: live && { listed: live.listed, sent: live.sent }, onModeRoutes: live?.onModeRoutes,
  });
  // N26: the agency's data is in, with routes on other days but none on this one.
  const noServiceToday = useMemo(() => routes.length === 0 && (layers[agency.slug]?.features ?? []).some(f => {
    const p = f.properties as ShapeProperties;
    return !!p.routeId && !(p as { stopId?: string }).stopId && !!p.day && p.day !== day;
  }), [routes.length, layers, agency.slug, day]);
  const [showOtherRoutes, setShowOtherRoutes] = useState(false);

  // null until the viewer picks the On-Demand pill or another pill (onDemandPillSelected).
  const [onDemandChoice, setOnDemandChoice] = useState<boolean | null>(null);

  useEffect(() => {
    setOnDemandChoice(null);
  }, [agency.slug]);

  const { matching: matchingRoutes, other: otherRoutes } = useMemo(
    () => buildAgencyRouteBuckets(filteredRoutes),
    [filteredRoutes],
  );
  const hasFilterSplit = otherRoutes.length > 0 && maxHeadway !== Infinity;

  useEffect(() => {
    setShowOtherRoutes(false);
  }, [agency.slug, maxHeadway, period, day]);

  const activeFilterLabel = routeFilters.find(f => f.key === activeFilter)?.label;

  const liveRoutes = useMemo(
    () => liveEligibleRoutes(agency.slug),
    [agency.slug]
  );
  const liveShortNames = useMemo(() => new Set(liveRoutes.map(r => r.displayRouteShortName)), [liveRoutes]);
  // CIV-5554: the card's head (name, place, links) is read once for every agency card (useAgencyCardHead).
  const { agencyNamePrimary, agencyCardName, hasSource } = useAgencyCardHead(agency);
  const rolloutNotice = getRolloutNotice(agency);
  // CIV-6428 (Atlas-Internal#1945): an agency whose feed has expired says so, in the route card's own words and Learn more
  // (N2, or N3 for a feed kept by hand); like the route card, it wins over the temporary-schedule note (N148).
  const { routeIsStale: feedExpired, expDateStr } = routeCardFeedDates(agency);
  const expiredCode = agency.manualFeedSource ? 'N3' : 'N2';
  const temporaryUntil = feedExpired ? null : temporaryScheduleUntil(agency, agency);
  // CIV-1060: a hidden agency's note says why nothing shows, in the one approved pattern; no Learn more.
  const hiddenNote = hiddenAgencyNoteFor(agency.hiddenReason) ?? (unpublished ? HIDDEN_AGENCY_NOTE : null);
  const coverageNote = FEATURES.onDemand ? onDemandCoverageNote(agency) : null;
  // Zone not on the map yet: an "On-Demand" pill beside the mode pills instead of a notice block.
  const hasOnDemandPill = !agency.onDemandOnly && coverageNote?.kind === 'not-mapped';
  const onDemandOn = onDemandPillSelected({ hasPill: hasOnDemandPill, choice: onDemandChoice, routeCount: routes.length });

  // The card's notices in order: N2/N3 (CIV-6428), N148 (CIV-6069), the hidden-agency note (CIV-1060, no Learn more, so it shows
  // even where the card has no info panel), then the rollout, new-schedule and corrected-data notices (Learn more only where the
  // card has an info panel). CIV-6048 (Ryan: "this is sitll so messy 4 different notices"): `oneNotice` keeps the first only.
  const notices: { key: 'expired' | 'temporary' | 'group'; el: React.ReactNode }[] = [];
  if (feedExpired) notices.push({ key: 'expired', el: (
    <CardHelpNotice
      message={expiredFeedNotice(agency.name, expDateStr, agency.manualFeedSource)}
      onLearnMore={onInfoOpen && (() => onInfoOpen('about', routeNoticeLearnMore(expiredCode, { routeAgency: agency, expDateStr })))}
    />
  ) });
  if (temporaryUntil) notices.push({ key: 'temporary', el: (
    <CardHelpNotice
      message={temporaryScheduleNotice('agency', temporaryUntil)}
      onLearnMore={onInfoOpen && (() => onInfoOpen('about', { helpTopic: explainerFor('N148'), agencyName: agency.name }))}
    />
  ) });
  if (hiddenNote) notices.push({ key: 'group', el: <CardHelpNotice message={hiddenNote} /> });
  if (onInfoOpen && rolloutNotice) notices.push({ key: 'group', el: rolloutNotice === BETA_SERVICE_ROLLOUT_NOTICE || rolloutNotice === BETA_ROLLOUT_NOTICE ? (
    // N20 and N108 (Ryan): a beta-only agency or service points to the same page on beta, never preview; on beta itself, no link.
    <CardHelpNotice
      message={rolloutNotice}
      {...(ATLAS_MODE === 'beta' ? {} : { actionLabel: VIEW_ON_BETA, onLearnMore: () => window.location.assign(`${BETA_SITE_URL}${window.location.pathname}${window.location.search}`) })}
    />
  ) : (
    <CardHelpNotice
      message={rolloutNotice}
      onLearnMore={() => onInfoOpen('about', { helpTopic: explainerFor('N19'), agencyName: agency.name, rolloutNotice })}
    />
  ) });
  if (onInfoOpen && agency.feedReviewStatus === 'review' && !agency.overrideNote) notices.push({ key: 'group', el: <NewScheduleDataNotice on="agency" agency={agency} onInfoOpen={onInfoOpen} /> });
  if (onInfoOpen && agency.overrideNote) notices.push({ key: 'group', el: <CorrectedDataNotice on="agency" agency={agency} overrideNote={agency.overrideNote} onInfoOpen={onInfoOpen} /> });
  const shownNotices = oneNotice ? notices.slice(0, 1) : notices;
  const groupNotices = shownNotices.filter(n => n.key === 'group');

  // A link's on-demand card waits for the service's zones instead of flashing the routes card (CIV-929).
  if (onDemandFocus && agency.onDemandServiceArea) {
    return (
      <OnDemandServiceCard
        ref={ref}
        agency={agency}
        serviceArea={agency.onDemandServiceArea}
        day={day}
        period={period}
        agencyNamePrimary={agencyNamePrimary}
        agencyCardName={agencyCardName}
        hasSource={hasSource}
        coverageNote={coverageNote}
        onDemandZoneId={onDemandZoneId}
        sidebarLeft={sidebarLeft}
        searchBarWidth={searchBarWidth}
        onInfoOpen={onInfoOpen}
        onBackToAgency={onBackToAgency}
        onSelectOnDemandZone={onSelectOnDemandZone}
        onClose={() => onClose?.()}
      />
    );
  }


  const content = (
    <>
      <AgencyCardHeader
          agency={agency}
          back={onClose && { to: BACK_TO_MAP_LABEL, onClick: onClose }}
          summary={agency.onDemandOnly ? ON_DEMAND_SERVICE_LABEL : buildHeaderSummary(live && activeFilter ? filteredRoutes.filter(r => live.listed.has(r.shortName)) : filteredRoutes)}
          day={day}
          period={period}
        >
          {!agency.onDemandOnly && agency.onDemandServiceArea?.serviceName && (() => {
            const service = agency.onDemandServiceArea;
            // Every on-demand service in the shared row style (CIV-962): its name bold like a route with no number,
            // and its hours in grey; a service with no confirmed hours says so, as its zone card does. A line under it
            // keeps it apart from the mode pills; with no pills, the header's own line already ends it.
            const services = [
              { serviceName: service.serviceName!, availability: service.availability, serviceHours: service.serviceHours },
              ...otherZoneServices(service),
            ];
            return (
              <div className={`mt-2 border-t border-[var(--border-primary)] pt-2 ${routeFilters.length > 0 || hasOnDemandPill ? 'border-b pb-2' : ''}`}>
                <CardSectionLabel>{ON_DEMAND_SERVICE_LABEL}</CardSectionLabel>
                {services.map((item, index) => (
                  <div key={item.serviceName} className={index > 0 ? 'mt-1.5' : ''}>
                    <p className="text-xs text-[var(--text-primary)] leading-snug"><RouteRowName shortName={item.serviceName} /></p>
                    {item.availability || item.serviceHours ? (
                      <OnDemandHoursText
                        availability={item.availability}
                        serviceHours={item.serviceHours}
                        className={CARD_SUMMARY}
                      />
                    ) : (
                      <p className={CARD_SUMMARY}>{onDemandRunningNote(undefined, day, period)}</p>
                    )}
                  </div>
                ))}
                {service.tripRules && <p className="text-xs leading-snug text-[var(--text-muted)] mt-1">{service.tripRules}</p>}
                {coverageNote?.kind === 'partly-mapped' && (
                  <p className="text-xs leading-snug text-[var(--text-muted)] mt-1">{notOnMapYetNotice(coverageNote.missing)}</p>
                )}
              </div>
            );
          })()}
          {(routeFilters.length > 0 || hasOnDemandPill) && (
            <ModeFilterPillRow
              filters={routeFilters}
              selected={onDemandOn ? null : activeFilter}
              onSelect={key => { setOnDemandChoice(false); setActiveFilter(key); }}
            >
              {hasOnDemandPill && (
                <Pill
                  onClick={() => { setActiveFilter(null); setOnDemandChoice(!onDemandOn); }}
                  selected={onDemandOn}
                  className="px-2"
                >
                  {ON_DEMAND_PILL_LABEL}
                </Pill>
              )}
            </ModeFilterPillRow>
          )}
          {shownNotices.filter(n => n.key === 'expired').map(n => <div key="expired" className={CARD_NOTICE_FOOTER} data-testid="agency-card-feed-expired">{n.el}</div>)}
          {shownNotices.filter(n => n.key === 'temporary').map(n => <div key="temporary" className={CARD_NOTICE_FOOTER}>{n.el}</div>)}
          {groupNotices.length > 0 && <div className={`${CARD_NOTICE_FOOTER} space-y-1`}>{groupNotices.map((n, i) => <div key={i}>{n.el}</div>)}</div>}
      </AgencyCardHeader>

      <PanelBody>
        {live ? (
          <div className="px-4 pt-2 pb-2">
            {live.figures}
            {onDemandChoice && onDemandOn
              ? <PanelEmpty>{ON_DEMAND_NOT_MAPPED_NOTE}</PanelEmpty>
              : live.routes(modeRoutes, activeFilter ? noRoutesMatchText(activeFilterLabel) : null)}
          </div>
        ) : onDemandOn ? (
          <PanelEmpty>{ON_DEMAND_NOT_MAPPED_NOTE}</PanelEmpty>
        ) : filteredRoutes.length === 0 ? (
          (() => {
            const empty = agencyEmptyMessage({ activeFilterLabel, loadFailed, hiddenNote, noServiceToday, day });
            return empty ? <PanelEmpty kind={empty.kind}>{empty.text}</PanelEmpty> : null;
          })()
        ) : hasFilterSplit ? (
          <>
            {matchingRoutes.length > 0 && (
              <RouteListSection
                routes={matchingRoutes}
                liveShortNames={liveShortNames}
                onRouteSelect={onRouteSelect}
              />
            )}
            {otherRoutes.length > 0 && (
              <>
                <div className={CARD_NOTICE_INLINE}>
                  {!showOtherRoutes ? (
                    <CardHelpNotice
                      message={routesOutsideFiltersNotice(otherRoutes.length)}
                      actionLabel="Show"
                      onLearnMore={() => setShowOtherRoutes(true)}
                    />
                  ) : (
                    <CardHelpNotice
                      message={ROUTES_OUTSIDE_FILTERS_NOTICE}
                      actionLabel="Hide"
                      onLearnMore={() => setShowOtherRoutes(false)}
                    />
                  )}
                </div>
                {showOtherRoutes && (
                  <RouteListSection
                    routes={otherRoutes}
                    liveShortNames={liveShortNames}
                    onRouteSelect={onRouteSelect}
                    dimmed
                  />
                )}
              </>
            )}
          </>
        ) : (
          <RouteListSection
            routes={filteredRoutes}
            liveShortNames={liveShortNames}
            onRouteSelect={onRouteSelect}
          />
        )}
      </PanelBody>
    </>
  );
  return live ? content : <SidebarReportPanel ref={ref} sidebarLeft={sidebarLeft} searchBarWidth={searchBarWidth}>{content}</SidebarReportPanel>;
});
