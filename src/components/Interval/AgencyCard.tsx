import React, { useMemo, useState, useEffect, forwardRef } from 'react';
import { BETA_SITE_URL } from '../../../shared/seo';
import { liveEligibleRoutes } from '../../../shared/livePollingConfig';
import { ATLAS_MODE, FEATURES } from '../../../shared/config';
import { agencyPagePath } from '../../../shared/agencyPages';
import { AREA_LINK_MAX_CHARS, agencyRegionTitle, areaLinkFor, areaLinkName } from '../../../shared/agencyArea';
import { ON_DEMAND_PILL_LABEL, onDemandPillSelected } from '../../utils/onDemandPill';
import agencyPageSlugs from '../../../shared/data/agency-page-slugs.json';
import type { Agency } from '../../App';
import type { OpenInfoFn } from '../InfoPanel';
import type { AgencyLayers } from '../../hooks/useAgencyData';
import { CARD_NOTICE_FOOTER, CARD_NOTICE_INLINE, sidebarFrameStyle } from '../../styles';
import Panel, { PanelBody } from '../ui/Panel';
import RouteRowName from '../RouteRowName';
import Pill from '../ui/Pill';
import ModeFilterPillRow from '../ui/ModeFilterPillRow';
import { HIDDEN_AGENCY_NOTE, hiddenAgencyNoteFor } from '../../../shared/hiddenAgencyNote';
import { agencyCardTitle } from '../../../shared/agencyName';
import type { DayType, TimePeriod, ShapeProperties } from '../../hooks/useIntervalStats';
import { AgencyCardTop, AgencyDataSourceLink, CARD_HEADER_BLOCK, CARD_SUMMARY, CardHelpNotice, CardSectionLabel, CardReportButton, CorrectedDataNotice, NewScheduleDataNotice, REPORT_REASON } from './cardUi';
import { reportDetails, REPORT_DETAIL_LABELS } from '../../utils/reportIssue';
import { isoDate } from '../../../shared/dateText';
import { BACK_TO_MAP_LABEL, BETA_ROLLOUT_NOTICE, BETA_SERVICE_ROLLOUT_NOTICE, explainerFor, getRolloutNotice, notOnMapYetNotice, ON_DEMAND_NOT_MAPPED_NOTE, ROUTES_OUTSIDE_FILTERS_NOTICE, routesOutsideFiltersNotice, VIEW_ON_BETA, ON_DEMAND_SERVICE_LABEL, AGENCY_DETAILS_LABEL } from '../../../shared/noticeCopy';
import { onDemandCardName } from '../../utils/onDemandSelection';
import { onDemandCoverageNote } from '../../../shared/onDemandCoverage';
import { onDemandRunningNote } from '../../../shared/onDemandAvailability';
import ArrowLink from '../ui/ArrowLink';
import PanelEmpty from '../ui/PanelEmpty';
import { earliestFeedExpiry } from '../../../shared/feedAvailability';

import { OnDemandServiceCard } from './agencyCard/OnDemandServiceCard';
import { getRoutes, buildHeaderSummary, buildAgencyRouteFilters, routeMatchesAgencyFilter, buildAgencyRouteBuckets, type AgencyRouteFilterKey } from './agencyCard/agencyRoutes';
import { otherZoneServices, OnDemandHoursText } from './agencyCard/onDemandHours';
import { RouteListSection, agencyEmptyMessage } from './agencyCard/RouteListSection';

export { getRoutes, buildHeaderSummary, buildAgencyRouteFilters, routeMatchesAgencyFilter, buildAgencyRouteBuckets } from './agencyCard/agencyRoutes';
export type { AgencyRouteFilterKey } from './agencyCard/agencyRoutes';
export { OnDemandHoursRows } from './agencyCard/onDemandHours';
export { agencyEmptyMessage } from './agencyCard/RouteListSection';

interface Props {
  agency: Agency;
  layers: AgencyLayers;
  day: DayType;
  period: TimePeriod;
  maxHeadway: number;
  selectedModes: Set<number>;
  hideSpan: boolean;
  hideLimitedService: boolean;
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
  /** Closes the card: the "← Map" back link every card with nothing before it gets (CIV-929). */
  onClose: () => void;
  /** The agency's route data failed to load (N27). */
  loadFailed?: boolean;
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
  loadFailed = false,
  unpublished = false,
}, ref) {
  const routes = useMemo(
    () => getRoutes(layers, agency.slug, day, period, { maxHeadway, selectedModes, hideSpan, hideLimitedService }),
    [layers, agency.slug, day, period, maxHeadway, selectedModes, hideSpan, hideLimitedService],
  );
  const routeFilters = useMemo(() => buildAgencyRouteFilters(routes), [routes]);
  // N26: the agency's data is in, with routes on other days but none on this one.
  const noServiceToday = useMemo(() => routes.length === 0 && (layers[agency.slug]?.features ?? []).some(f => {
    const p = f.properties as ShapeProperties;
    return !!p.routeId && !(p as { stopId?: string }).stopId && !!p.day && p.day !== day;
  }), [routes.length, layers, agency.slug, day]);
  const [activeFilter, setActiveFilter] = useState<AgencyRouteFilterKey | null>(null);
  const [showOtherRoutes, setShowOtherRoutes] = useState(false);

  // null until the viewer picks the On-Demand pill or another pill (onDemandPillSelected).
  const [onDemandChoice, setOnDemandChoice] = useState<boolean | null>(null);

  useEffect(() => {
    setActiveFilter(null);
    setOnDemandChoice(null);
  }, [agency.slug]);

  const filteredRoutes = useMemo(() => {
    if (!activeFilter) return routes;
    return routes.filter(r => routeMatchesAgencyFilter(r, activeFilter));
  }, [routes, activeFilter]);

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
  const { primary: agencyNamePrimary, secondary: agencyNameSecondary } = useMemo(
    () => agencyCardTitle(agency),
    [agency],
  );
  // An on-demand-only agency's cards are named by its service ("GP Transit On-Demand"), with no place beside it,
  // so it fits on one line beside the report flag; the zone card has no place either (CIV-929).
  const agencyCardName = agency.onDemandOnly && agency.onDemandServiceArea
    ? onDemandCardName(agency.onDemandServiceArea, null, agencyNamePrimary)
    : agencyNamePrimary;
  const hasAboutPage = (agencyPageSlugs as string[]).includes(agency.slug);
  // The region link shows the region's name alone (CIV-929), not the area page's "All … agencies" label.
  const areaLink = hasAboutPage ? areaLinkFor(agency.slug) : null;
  const regionTitle = agencyRegionTitle(agency.slug);
  const hasSource = FEATURES.dataSourceLink && !!agency.websiteUrl;
  // A name too long for the line drops its trailing "area" (CIV-523); the full name stays on hover.
  const area = areaLink && regionTitle
    ? { href: areaLink.href, label: areaLinkName(regionTitle, hasSource ? AREA_LINK_MAX_CHARS.aboutAndSource : AREA_LINK_MAX_CHARS.about), title: regionTitle }
    : null;
  // One line right under the name (CIV-929): the area link, then "Source →" when that is on. The agency page's link sits
  // on the route count line instead (CIV-1785). Each opens in a new tab, since they leave the map; the area name is cut
  // with an ellipsis if it runs long.
  const agencyLinks = [
    area && (
      <ArrowLink key="area" size="xs" tone="inline" href={area.href} target="_blank" rel="noopener noreferrer" className="max-w-full [&>svg]:shrink-0" title={area.title}>
        <span className="truncate min-w-0">{area.label}</span>
      </ArrowLink>
    ),
    hasSource && <AgencyDataSourceLink key="source" agency={agency} />,
  ].filter(Boolean) as React.ReactNode[];
  const rolloutNotice = getRolloutNotice(agency);
  // CIV-1060: a hidden agency's note says why nothing shows, in the one approved pattern; no Learn more.
  const hiddenNote = hiddenAgencyNoteFor(agency.hiddenReason) ?? (unpublished ? HIDDEN_AGENCY_NOTE : null);
  const coverageNote = FEATURES.onDemand ? onDemandCoverageNote(agency) : null;
  // Zone not on the map yet: an "On-Demand" pill beside the mode pills instead of a notice block.
  const hasOnDemandPill = !agency.onDemandOnly && coverageNote?.kind === 'not-mapped';
  const onDemandOn = onDemandPillSelected({ hasPill: hasOnDemandPill, choice: onDemandChoice, routeCount: routes.length });
  const reportButton = (
    <CardReportButton
      title={`Agency issue: ${agency.name}`}
      // The data dates the route card's report sends too (CIV-932), so an agency report says how fresh its data is.
      details={reportDetails([
        [REPORT_DETAIL_LABELS.agency, agency.name],
        ['Day', day],
        ['Period', period],
        [REPORT_DETAIL_LABELS.scheduleAdded, isoDate(agency.lastRefreshedAt) ?? 'unknown'],
        [REPORT_DETAIL_LABELS.scheduleCoversUntil, isoDate(earliestFeedExpiry(agency)) ?? 'unknown'],
      ])}
      excludeReasons={[REPORT_REASON.stop, REPORT_REASON.line]}
    />
  );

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
        onClose={onClose}
      />
    );
  }


  return (
    <Panel
      ref={ref}
      data-report-anchor="true"
      sidebar
      enter
      style={sidebarFrameStyle(sidebarLeft, searchBarWidth)}
    >
      <div className={CARD_HEADER_BLOCK}>
        <AgencyCardTop
          name={agencyCardName}
          place={agency.onDemandOnly ? null : agencyNameSecondary}
          back={{ to: BACK_TO_MAP_LABEL, onClick: onClose }}
          facts={<>
            {agency.onDemandOnly ? ON_DEMAND_SERVICE_LABEL : buildHeaderSummary(filteredRoutes)}
            {/* CIV-1785 (Ryan): the agency page's link on the route count line, "15 routes · Details →". */}
            {hasAboutPage && <>
              <span className="mx-1 text-[var(--text-dim)] select-none" aria-hidden="true">·</span>
              <ArrowLink size="xs" tone="inline" href={agencyPagePath(agency.slug)} target="_blank" rel="noopener noreferrer">{AGENCY_DETAILS_LABEL}</ArrowLink>
            </>}
          </>}
          report={reportButton}
          links={agencyLinks}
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
          {/* CIV-1060: the hidden-agency note has no Learn more, so it shows even where the card has no info panel. */}
          {hiddenNote && !onInfoOpen && (
            <div className={`${CARD_NOTICE_FOOTER} space-y-1`}>
              <CardHelpNotice message={hiddenNote} />
            </div>
          )}
          {(agency.feedReviewStatus === 'review' || agency.overrideNote || rolloutNotice || hiddenNote) && onInfoOpen && (
            <div className={`${CARD_NOTICE_FOOTER} space-y-1`}>
              {hiddenNote && <CardHelpNotice message={hiddenNote} />}
              {rolloutNotice && (rolloutNotice === BETA_SERVICE_ROLLOUT_NOTICE || rolloutNotice === BETA_ROLLOUT_NOTICE ? (
                // N20 and N108 (Ryan): a beta-only agency or service points to the same page on beta, never preview; on beta itself, no link.
                <CardHelpNotice
                  message={rolloutNotice}
                  {...(ATLAS_MODE === 'beta' ? {} : { actionLabel: VIEW_ON_BETA, onLearnMore: () => window.location.assign(`${BETA_SITE_URL}${window.location.pathname}${window.location.search}`) })}
                />
              ) : (
                <CardHelpNotice
                  message={rolloutNotice}
                  onLearnMore={() => onInfoOpen('about', {
                    helpTopic: explainerFor('N19'),
                    agencyName: agency.name,
                    rolloutNotice,
                  })}
                />
              ))}
              {agency.feedReviewStatus === 'review' && !agency.overrideNote && (
                <NewScheduleDataNotice on="agency" agency={agency} onInfoOpen={onInfoOpen} />
              )}
              {agency.overrideNote && (
                <CorrectedDataNotice on="agency" agency={agency} overrideNote={agency.overrideNote} onInfoOpen={onInfoOpen} />
              )}
            </div>
          )}
        </AgencyCardTop>
      </div>

      <PanelBody>
        {onDemandOn ? (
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
    </Panel>
  );
});
