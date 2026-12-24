import React, { useMemo } from 'react';
import { FEATURES } from '../../../../shared/config';
import { AREA_LINK_MAX_CHARS, agencyRegionTitle, areaLinkFor, areaLinkName } from '../../../../shared/agencyArea';
import agencyPageSlugs from '../../../../shared/data/agency-page-slugs.json';
import { agencyCardTitle } from '../../../../shared/agencyName';
import type { Agency } from '../../../App';
import { AGENCY_DETAILS_LABEL } from '../../../../shared/noticeCopy';
import { agencyPagePath } from '../../../../shared/agencyPages';
import { scheduleCoversUntilText } from '../../../../shared/agencyPages/dates';
import { isoDate } from '../../../../shared/dateText';
import type { DayType, TimePeriod } from '../../../hooks/useIntervalStats';
import { useAgencyGeo } from '../../../hooks/useAgencyGeo';
import { reportDetails, REPORT_DETAIL_LABELS } from '../../../utils/reportIssue';
import { buildHeaderSummary, NO_LIST_FILTERS } from './agencyRoutes';
import { useAgencyModePills } from './useAgencyModePills';
import ModeFilterPillRow from '../../ui/ModeFilterPillRow';
import { AgencyCardTop, AgencyDataSourceLink, CARD_HEADER_BLOCK, CardReportButton, REPORT_REASON } from '../cardUi';
import ArrowLink from '../../ui/ArrowLink';
import { onDemandCardName } from '../../../utils/onDemandSelection';

/**
 * CIV-5554 (Ryan: "it does not look like an agency card whatsoever"; "i thought we were basically merging this card to look like
 * the normal live card"): an agency card's head, its name, place and links, read one way for every card that shows an agency:
 * the main map's agency card and Studio Live's network card. Only what sits under it differs (routes, or Live's figures).
 */
export function useAgencyCardHead(agency: Agency) {
  const { primary: agencyNamePrimary, secondary: agencyNameSecondary } = useMemo(() => agencyCardTitle(agency), [agency]);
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
  return { agencyNamePrimary, agencyNameSecondary, agencyCardName, hasAboutPage, hasSource, agencyLinks };
}

/**
 * The agency card's head block: its name, place, back link, report flag and links, with anything under them. CIV-6087 (Ryan:
 * "why does the top of these cards differ so much"): the facts line ("230 routes · Agency details") and the flag are built here,
 * so every card and Studio page that opens on an agency has the whole of the same top. `summary`: its route count in words.
 */
export function AgencyCardHeader({ agency, back, summary, day, period, children }: {
  agency: Agency;
  back?: { to: string; onClick: () => void };
  summary: string | null;
  day: DayType;
  period: TimePeriod;
  children?: React.ReactNode;
}) {
  const head = useAgencyCardHead(agency);
  return (
    <div className={CARD_HEADER_BLOCK}>
      <AgencyCardTop
        name={head.agencyCardName}
        place={agency.onDemandOnly ? null : head.agencyNameSecondary}
        back={back}
        facts={<>
          {summary}
          {/* CIV-1785 (Ryan): the agency page's link on the route count line, "15 routes · Details →". */}
          {head.hasAboutPage && <>
            {summary && <span className="mx-1 text-[var(--text-dim)] select-none" aria-hidden="true">·</span>}
            <ArrowLink size="xs" tone="inline" href={agencyPagePath(agency.slug)} target="_blank" rel="noopener noreferrer">{AGENCY_DETAILS_LABEL}</ArrowLink>
          </>}
        </>}
        report={(
          <CardReportButton
            title={`Agency issue: ${agency.name}`}
            // The data dates the route card's report sends too (CIV-932), so an agency report says how fresh its data is.
            details={reportDetails([
              [REPORT_DETAIL_LABELS.agency, agency.name],
              ['Day', day],
              ['Period', period],
              [REPORT_DETAIL_LABELS.scheduleAdded, isoDate(agency.lastRefreshedAt) ?? 'unknown'],
              [REPORT_DETAIL_LABELS.scheduleCoversUntil, scheduleCoversUntilText(agency)],
            ])}
            excludeReasons={[REPORT_REASON.stop, REPORT_REASON.line]}
          />
        )}
        links={head.agencyLinks}
      >
        {children}
      </AgencyCardTop>
    </div>
  );
}

/**
 * The same top on a Studio page with no route list of its own (Fleet, Schedules): its count is the agency card's, every route that
 * day, and its mode pills are the agency card's (useAgencyModePills). CIV-6087: picking one tells the page, through `onModeRoutes`,
 * the short names of that mode's routes (null for all), so the page keeps what it draws to them as Live's map does. Keep it stable.
 */
export function AgencyPageHeader({ agency, day, period, live, onModeRoutes }: {
  agency: Agency; day: DayType; period: TimePeriod;
  /** Studio Live's vehicles-only page: the routes running now and the routes the feed sends, so the pills count and grey as Live's
   *  full card does (CIV-6094): a mode with nothing running keeps its pill greyed, with why, instead of picking an empty list. */
  live?: { listed: ReadonlySet<string>; sent: ReadonlySet<string> };
  onModeRoutes?: (only: ReadonlySet<string> | null) => void;
}) {
  const geo = useAgencyGeo(agency.slug);
  const layers = useMemo(() => (geo ? { [agency.slug]: geo } : {}), [geo, agency.slug]);
  const { routeFilters, activeFilter, setActiveFilter, filteredRoutes } = useAgencyModePills({ layers, slug: agency.slug, day, period, filters: NO_LIST_FILTERS, live, onModeRoutes });
  const summary = geo ? buildHeaderSummary(filteredRoutes) : null;
  return (
    <AgencyCardHeader agency={agency} summary={summary} day={day} period={period}>
      {routeFilters.length > 0 && <ModeFilterPillRow filters={routeFilters} selected={activeFilter} onSelect={setActiveFilter} />}
    </AgencyCardHeader>
  );
}
