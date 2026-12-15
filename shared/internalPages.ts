import { HEADER_TAG_INTERNAL } from './siteMode';
import { BUILD_STATS_COPY } from './buildStats';
import { ANALYTICS_PATH, BUILD_STATS_PATH, INTERNAL_ROADMAP_PATH, INTERNAL_PATH, INTERNAL_RESEARCH_PATH, LIVE_PATH, MCP_DOCS_PATH, STUDIO_COVERAGE_PATH, STUDIO_PATH } from './rules/paths';
import { MCP_DOCS } from './mcpDocsCopy';
import { ANALYTICS_COPY } from './analyticsReport';
import { FOOTER_HEADINGS, INTERNAL_HEADINGS, PAGE_NAMES } from './pageNames';
import { INTERNAL_RESEARCH_COPY } from './internalResearch';
import { FEATURE_INVENTORY_COPY } from './featureInventory';

/**
 * The local-only pages (CIV-1872): the /internal home page lists each once, in groups, and the content-page header's
 * internal links take the first few. The wording is new UI text (Ryan signs it off word for word), so it all lives here.
 * Every address is the page's own, read from where it is defined.
 */

export interface InternalPage {
  title: string;
  description: string;
  path: string;
  /** CIV-5785/5835 (Ryan: "add a arrow beside the ones that open a different page like studio and live ... vs status and mcp
   *  which keep u in this area of the site"): true where the page leaves the internal area; it is drawn with the arrow. */
  leaves: boolean;
}

export interface InternalGroup {
  heading: string;
  pages: readonly InternalPage[];
}

export const INTERNAL_HOME_TITLE = HEADER_TAG_INTERNAL;

export const DIAGNOSTICS_PERFORMANCE_PATH = '/dev/diagnostics/performance';

export const INTERNAL_GROUPS: readonly InternalGroup[] = [
  // CIV-5835 (Ryan, 2026-12-14: "feel like studio should be split from the other things here too idk", picked 1): Studio in
  // its own Products section at the top, with the arrow; Tools keeps the internal pages.
  {
    heading: FOOTER_HEADINGS.product,
    pages: [
      { title: PAGE_NAMES.studio, description: 'Schedules and buses needed, for one agency at a time.', path: STUDIO_PATH, leaves: true },
    ],
  },
  {
    heading: INTERNAL_HEADINGS.tools,
    pages: [
      { title: PAGE_NAMES.studioCoverage, description: 'What each agency has: map, History, Live, Studio and the MCP’s figures.', path: STUDIO_COVERAGE_PATH, leaves: false },
      { title: MCP_DOCS.title, description: MCP_DOCS.card, path: MCP_DOCS_PATH, leaves: false },
      { title: INTERNAL_RESEARCH_COPY.title, description: INTERNAL_RESEARCH_COPY.card, path: INTERNAL_RESEARCH_PATH, leaves: false },
    ],
  },
  // CIV-5786 (Ryan, 2026-12-14, picked 1: "rename to Roadmap, in its own Planning section apart from the everyday tools").
  {
    heading: INTERNAL_HEADINGS.planning,
    pages: [
      { title: FEATURE_INVENTORY_COPY.title, description: FEATURE_INVENTORY_COPY.card, path: INTERNAL_ROADMAP_PATH, leaves: false },
    ],
  },
  // CIV-5973 (Ryan, 2026-12-15, picked 1: a new "Stats" section beside Planning, apart from the everyday tools).
  {
    heading: INTERNAL_HEADINGS.stats,
    pages: [
      { title: ANALYTICS_COPY.title, description: ANALYTICS_COPY.card, path: ANALYTICS_PATH, leaves: false },
      { title: BUILD_STATS_COPY.title, description: BUILD_STATS_COPY.card, path: BUILD_STATS_PATH, leaves: false },
    ],
  },
  {
    heading: INTERNAL_HEADINGS.diagnostics,
    pages: [
      { title: 'Load measurements', description: 'How long this page took to load, and what it asked for.', path: DIAGNOSTICS_PERFORMANCE_PATH, leaves: false },
    ],
  },
];

/** The header's internal links (dev only): the main internal products, then More, which opens the home page. */
export const INTERNAL_HEADER_LINKS: readonly {
  label: string;
  path: string;
  /** CIV-5785: true where the link leaves the internal area (Studio, Live); it is drawn with the arrow, in-area links without. */
  leaves: boolean;
  /** Drawn with the arrow though it stays in the area: More (Ryan: "more should have an arrow beside it"). */
  arrow?: true;
}[] = [
  { label: PAGE_NAMES.studio, path: STUDIO_PATH, leaves: true },
  { label: 'Live', path: LIVE_PATH, leaves: true },
  { label: MCP_DOCS.title, path: MCP_DOCS_PATH, leaves: false },
  { label: PAGE_NAMES.studioCoverage, path: STUDIO_COVERAGE_PATH, leaves: false },
  { label: 'More', path: INTERNAL_PATH, leaves: false, arrow: true },
];

/** CIV-5785: whether a header link or home card is drawn with the arrow. */
export const internalLinkHasArrow = (link: { leaves: boolean; arrow?: true }): boolean => link.leaves || !!link.arrow;
