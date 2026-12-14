import React from 'react';
import { placeAlreadyInName } from '../../../../shared/agencyName';
import { FEATURES } from '../../../../shared/config';
import { SOURCE_LINK_ARIA_LABEL, SOURCE_LINK_LABEL, OPENS_IN_NEW_TAB_HINT } from '../../../../shared/noticeCopy';
import ArrowLink from '../../ui/ArrowLink';
import { OutboundLink } from '../../OutboundLink';
import { CardBackLink } from '../../CardBack';
import { CARD_SUMMARY, CARD_TITLE } from './cardStyles';

/** An agency's name in bold with its place beside it in lighter text on the same line; no place when the name
 *  already says it ("Grande Prairie Transit On-Demand", not "… Grande Prairie"). */
export function AgencyNameHeading({
  name,
  place,
  as: Tag = 'p',
  className = '',
}: {
  name: string;
  place?: string | null;
  as?: 'p' | 'h2';
  className?: string;
}) {
  return (
    <Tag className={`${CARD_TITLE} ${className}`}>
      {name}
      {place && !placeAlreadyInName(name, place) && <>{' '}<span className="font-medium text-[var(--text-muted)] whitespace-nowrap">{place}</span></>}
    </Tag>
  );
}

/**
 * The one top every agency card shares, in every mode (CIV-929): a back link ("← Map" when nothing came
 * before the card), the agency name in bold with its place beside it, an optional region link on one line
 * under it, one grey facts line for the mode, and the report flag on the right. Anything else the card needs under
 * the top goes in `children`.
 */
export function AgencyCardTop({
  name,
  place,
  back,
  links = [],
  facts,
  report,
  as,
  children,
}: {
  name: string;
  place?: string | null;
  /** Optional where the card has nowhere to go back to (Studio Live's agency view, CIV-5554). */
  back?: { to: string; onClick: () => void };
  /** The links line under the name ("Austin area → · About →"), kept to one line (CIV-929). */
  links?: React.ReactNode[];
  facts?: React.ReactNode;
  report?: React.ReactNode;
  as?: 'p' | 'h2';
  children?: React.ReactNode;
}) {
  // A grid, so the links line can run under the report flag (CIV-523) while the name, facts and the rest keep their width beside it.
  return (
    <div className={`grid items-start min-w-0 ${report ? 'grid-cols-[minmax(0,1fr)_auto] gap-x-2' : 'grid-cols-1'}`}>
      <div className="min-w-0">
        {back && <CardBackLink onClick={back.onClick}>{back.to}</CardBackLink>}
        <AgencyNameHeading as={as} name={name} place={place} className="mb-0" />
      </div>
      {report ? <div className="col-start-2 row-start-1">{report}</div> : null}
      {links.length > 0 && (
        // One line, dot between links; only the first (the area name) gives way, cut with an ellipsis.
        <p className="col-span-full mt-0.5 flex items-center min-w-0 text-xs whitespace-nowrap">
          {links.map((link, i) => (
            <React.Fragment key={i}>
              {i > 0 && <span className="mx-1 shrink-0 text-[var(--text-dim)] select-none" aria-hidden="true">·</span>}
              <span className={i === 0 ? 'flex min-w-0' : 'flex shrink-0'}>{link}</span>
            </React.Fragment>
          ))}
        </p>
      )}
      {(facts || children) && (
        <div className="col-start-1 min-w-0">
          {facts && <p className={CARD_SUMMARY}>{facts}</p>}
          {children}
        </div>
      )}
    </div>
  );
}

/** "Source": a link to the agency's own website in an agency card's header. Beta-only; nothing for an agency with no website. */
export function AgencyDataSourceLink({ agency }: { agency: { slug: string; websiteUrl?: string } }) {
  if (!FEATURES.dataSourceLink || !agency.websiteUrl) return null;
  return (
    <ArrowLink as={OutboundLink} size="xs" tone="inline" href={agency.websiteUrl} kind="agency_website" agencySlug={agency.slug} aria-label={SOURCE_LINK_ARIA_LABEL} title={OPENS_IN_NEW_TAB_HINT}>
      {SOURCE_LINK_LABEL}
    </ArrowLink>
  );
}
