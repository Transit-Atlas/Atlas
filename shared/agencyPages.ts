/**
 * Data and wording for the /agencies/<slug> pages. Pure and DOM-free so the build scripts, the
 * browser page and the tests all share one definition. Every number on a page is counted from
 * the per-route headways already published in the data release (see
 * scripts/build/build-agency-page-summaries.ts); nothing here measures anything new.
 */
export { AGENCY_PATH_PREFIX, agencyPagePath } from './pagePaths';
export type { AgencyPageColumn, AgencyPageRoute, AgencyPageIdentity, AgencyPageSummary, AgencyPageSummaries, AgencyPageData } from './agencyPages/types';
export { agencySpansArea, connectionNames, CONNECTS_WITH, PART_OF, namesList, PLACE_OTHERS, agencyPlaces } from './agencyPages/places';
export { agencyTitle, sharedOfficialNames, agencyMention, agencyPageTitle, agencyPageH1, agencyShortLabel, trimRedundantCity } from './agencyPages/titles';
export { agencyIntroSentence, introLead, modesText, agencyLeadSentence } from './agencyPages/intro';
export { agencyPageDescription } from './agencyPages/description';
export { FREQUENCY_BANDS, noMiddayIntroSentence, noMiddayBarSentence, NO_MIDDAY_SHORT, NO_MIDDAY_AGENCIES_LEAD, hasMiddayService, rushHourOnlyAgency, noMiddayServiceAgency, bandCounts, routesByMode, agencyStats, bestRoute } from './agencyPages/bands';
export { regionRushHourOnly, regionNoMiddayService, regionMembers, regionPageHref, areaAgencySummaries, areaRushHourOnly, areaNoMiddayService, areaPageStatus } from './agencyPages/regions';
export { listingEndedNotice, listingEndHasPassed, listingEndedPageLine, NO_END_DATE_LEAD, timetableStaleLine, noEndDateValidThrough, agencyDatesText, formatIso } from './agencyPages/dates';
export { AGENCY_DATA_SCRIPT_ID, agencyPageData, agencyPageWords, agencyMapHref, nearbyAgencies } from './agencyPages/page';
export { agencyBreadcrumbs, resolveAgencySeo, agencyPageJsonLd } from './agencyPages/seo';
