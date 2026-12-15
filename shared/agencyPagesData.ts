import summaries from './data/agency-pages.json';
import type { AgencyPageSummaries, AgencyPageSummary } from './agencyPages';
import { BETA_BUILD } from './config';
import { agencyPagesWhere } from './agencyShows';
import { agencyPageListed } from './agencyIndex';

export const AGENCY_PAGE_DATA = summaries as unknown as AgencyPageSummaries;

/** The same visibility rule as the map, read from the agency's `agencyPages` setting: preview-only agencies exist on beta, preview and dev builds, never on public. */
// CIV-4830 (accuracy first): an agency whose schedule (validThrough) has been over 90 days ended (CIV-4443's cut-off) gets no
// page, sitemap entry or area listing; History keeps it. CIV-5843: the rule itself is agencyPageListed in agencyIndex.ts, the
// one list the coverage counts read too, so the index count and the coverage count cannot disagree.
const visible = (a: AgencyPageSummary) => agencyPageListed(a, agencyPagesWhere(BETA_BUILD));
const VISIBLE_AGENCIES = AGENCY_PAGE_DATA.agencies.filter(visible);
const bySlug = new Map(VISIBLE_AGENCIES.map(a => [a.slug, a]));

export function getAgencyPageSummary(slug: string | undefined): AgencyPageSummary | undefined {
  return slug ? bySlug.get(slug) : undefined;
}

/** Agencies that get a page: every agency this build may show, including ones with no regular midday service (CIV-965). */
export function agencyPageSummaries(): AgencyPageSummary[] {
  return VISIBLE_AGENCIES;
}
