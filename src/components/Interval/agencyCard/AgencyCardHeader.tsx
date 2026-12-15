import React, { useMemo } from 'react';
import { FEATURES } from '../../../../shared/config';
import { AREA_LINK_MAX_CHARS, agencyRegionTitle, areaLinkFor, areaLinkName } from '../../../../shared/agencyArea';
import agencyPageSlugs from '../../../../shared/data/agency-page-slugs.json';
import { agencyCardTitle } from '../../../../shared/agencyName';
import type { Agency } from '../../../App';
import { AgencyCardTop, AgencyDataSourceLink, CARD_HEADER_BLOCK } from '../cardUi';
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

/** The agency card's head block: its name, place, back link, facts line, report button and links, with anything under them. */
export function AgencyCardHeader({ agency, back, facts, report, children }: {
  agency: Agency;
  back?: { to: string; onClick: () => void };
  facts?: React.ReactNode;
  report?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const head = useAgencyCardHead(agency);
  return (
    <div className={CARD_HEADER_BLOCK}>
      <AgencyCardTop
        name={head.agencyCardName}
        place={agency.onDemandOnly ? null : head.agencyNameSecondary}
        back={back}
        facts={facts}
        report={report}
        links={head.agencyLinks}
      >
        {children}
      </AgencyCardTop>
    </div>
  );
}
