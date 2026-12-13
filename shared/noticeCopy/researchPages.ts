/**
 * CIV-4897: the research index's and data pages' shared words (TEXT.md: no UI label typed into a component). CIV-5082: each
 * draft page's own words live with it in Atlas-Editorial (site/shared/pageCopy.ts), merged over these.
 */
import { searchPlaceholder } from './emptyStates';

export const RESEARCH_PAGE_COPY = {
  agencySearch: searchPlaceholder('an agency'),
  columns: {
    agency: 'Agency',
    country: 'Country',
    source: 'Source',
    sourceLink: 'Its page',
    agencies: 'Agencies',
    count: 'Count',
    routes: 'Routes',
  },
  /** CIV-5082: the dev server with no Atlas-Editorial checkout, so no draft cards or pages. */
  draftsNotLoaded: 'Drafts not loaded: there is no Atlas-Editorial checkout on this Mac.',
} as const;
