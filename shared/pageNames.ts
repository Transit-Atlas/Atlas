import { TAB_TITLE_MAX } from './rules/limits';
/**
 * Every page's one name (Ryan, 2026-11-15, the page-names refactor): the header, the footer, back and close links, the
 * page's own heading and the start of its browser tab all read these, so a page is never called two things. Names are
 * title case (docs/style/VISUAL.md). A link to a page says its name, except where Ryan set a one-word link: the footer's
 * "About" (the page is "About Atlas").
 */
export const SITE_NAME = 'Atlas';
/**
 * The hosted MCP's one product name (CIV-5127): its product page, footer link, the internal pages' and tester pages'
 * wording, and the legal pages (which quote it; mcpProductName.test.ts keeps every place in step and fails on the old
 * names). CIV-4977 (Ryan, 2026-12-11, picked 1: "Atlas MCP", to match Atlas Live and Atlas Studio).
 */
export const MCP_PRODUCT_NAME = 'Atlas MCP';
/** The MCP's short name: the footer's Product link (short names, like Studio and Live; CIV-4977 decision, CIV-5373) and the internal MCP page. */
const MCP_SHORT_NAME = 'MCP';
/**
 * The products' one name each (CIV-5147, Ryan, 2026-12-11: "1 then refactor the names maybe"): every shown string that
 * names a product reads these, never a hand-typed copy (productNames.test.ts fails on one).
 */
export const PRODUCT_NAMES = {
  live: 'Atlas Live',
  studio: 'Atlas Studio',
  mcp: MCP_PRODUCT_NAME,
} as const;
/**
 * The hosted MCP server's own name, as the claude.ai connector shows it and as its tools, notes and limit messages call
 * it (its serverInfo title). It is still "Atlas Studio", not the product page's MCP_PRODUCT_NAME: the rename waits on
 * CIV-5125 (CIV-5147, manager 2026-12-12). Until then it reads the Studio product name; nothing here changes what shows.
 */
export const MCP_SERVER_TITLE: string = PRODUCT_NAMES.studio;
/** CIV-4693: Atlas's X account, the share cards' twitter:site (index.html carries it; xHandle.test.ts checks they match). */
export const X_HANDLE = '@transitatlasfyi';
/** What Atlas is, in one clause; ATLAS_MAP_SUMMARY is the sentence (the About hero, the Researchers search description). */
export const ATLAS_MAP_CLAUSE = 'Atlas turns published agency schedules into a map you can explore by frequency, time of day, agency and place';
export const ATLAS_MAP_SUMMARY = `${ATLAS_MAP_CLAUSE}.`;

export const PAGE_NAMES = {
  map: 'Map',
  /** A Live route page's name in its tab (CIV-284, Ryan's pick: "Live Reports"). */
  liveReports: 'Live Reports',
  /** The all-agencies page's links. */
  agencies: 'Agencies',
  /** The all-agencies page's heading and tab (CIV-1614: "area", not "region"). */
  agencyIndex: 'All Agencies and Areas',
  research: 'Research',
  /** CIV-1697 (Ryan, 2026-11-15): "Docs" on links, heading and tab, back from the page-names refactor's "Documentation". */
  docs: 'Docs',
  /** The footer's one-word link to the About page (Ryan: link names are one word). */
  about: 'About',
  aboutPage: 'About Atlas',
  /** The release notes, at /changelog: one name for the page, its link and the map's panel (Ryan). */
  whatsNew: 'What’s New',
  terms: 'Terms of Service',
  privacy: 'Privacy Policy',
  /** The footer's legal links, one word each. */
  termsLink: 'Terms',
  privacyLink: 'Privacy',
  /** CIV-1630 (Ryan, option 1): the public footer's link to the beta site, first in the legal row. */
  betaLink: 'Beta',
  /** CIV-1320: the page for planners, and its footer link (Ryan: "For Planners" to keep it shorter). */
  planners: 'For Transit Planners',
  plannersLink: 'For Planners',
  /** CIV-1709: the page for researchers, and its footer link. Proposed, waiting on Ryan's OK. */
  researchers: 'For Researchers',
  /** CIV-1694: the header link to Atlas Studio (local only). Proposed, waiting on Ryan's OK. */
  studio: 'Studio',
  /** CIV-1693: Studio's vehicle-count tool. CIV-4304 (Editorial; Ryan: "Live, Fleet, and Schedules are apps"): "Fleet". */
  studioVehicles: 'Fleet',
  /** CIV-1715: Studio's before/after schedule comparison. Ryan, 2026-11-19 (CIV-1922): "I said to make a page called Schedules". */
  studioSchedules: 'Schedules',
  /** CIV-1871: the local table of what each agency has (StudioCoveragePage). Coverage, then Status (2026-11-21), then
   * Features (CIV-5787, 2026-12-14: Ryan "shoudl be renamed to features maybe"; its columns are the features). */
  studioCoverage: 'Features',
  /** CIV-3254: the hosted MCP's product page. CIV-4543 (Editorial, on Ryan's "but ai sounds like we offer a ai assistant" and "Why not /products/mcp"): "Atlas Studio MCP". CIV-4977 (Ryan, 2026-12-10: "pls rename http://localhost:5182/products/mcp to just MCP"): "MCP"; then (2026-12-11, picked 1) "Atlas MCP", to match Atlas Live and Atlas Studio. */
  aiAssistant: MCP_PRODUCT_NAME,
  /** CIV-4301: Live's product page, named as Ryan's approved opening names it ("Atlas Live shows where vehicles are right now…"). */
  liveProduct: PRODUCT_NAMES.live,
  /** CIV-4301: Studio's product page, named as its approved opening names it (CIV-4304, Editorial: "Atlas Studio is a set of tools…"). */
  studioProduct: PRODUCT_NAMES.studio,
  /** The internal MCP page (/internal/mcp): its title, and where its subpages' back entries return to (CIV-4925). */
  mcpDocs: MCP_SHORT_NAME,
  /** CIV-5373: the footer's Product link to the MCP product page; the footer keeps short names (Studio, Live, MCP). */
  mcp: MCP_SHORT_NAME,
} as const;

/** CIV-7412 (wording picks, 2026-12-11): Studio's Fleet page as every MCP note and tool description names it. */
export const STUDIO_FLEET_PAGE = `${PRODUCT_NAMES.studio}'s ${PAGE_NAMES.studioVehicles} page`;

/** Map features' names, for card and help text that names them (CIV-4304): the same words as their buttons and tags. */
export const FEATURE_NAMES = {
  compare: 'Compare',
  history: 'History',
} as const;

/** The footer's link-column headings (CIV-1699, Ryan: For Planners gets its own "Product" column, Studio joins it later). */
export const FOOTER_HEADINGS = {
  explore: 'Explore',
  learn: 'Learn',
  /** CIV-4899 (Ryan: "should we rename Product in the footer to products plural", "1"): the column lists several products. */
  product: 'Products',
  /** Ryan: the column is "Atlas" and its link "About" (link names are one word). */
  atlas: 'Atlas',
} as const;

/**
 * The internal home's section headings (/internal). CIV-5973 (Ryan, 2026-12-15, picked 1 twice, "1 and next"): Analytics
 * and Build stats get their own "Stats" section.
 */
export const INTERNAL_HEADINGS = {
  tools: 'Tools',
  stats: 'Stats',
  diagnostics: 'Diagnostics',
} as const;

/** Browser tab titles stay within this many characters (shared/rules/limits.ts). */
export { TAB_TITLE_MAX };

/**
 * The one browser tab format: "<page name> | Atlas", with an optional detail after the name
 * ("Docs: Data, Frequency and Methods | Atlas"). A title that would pass TAB_TITLE_MAX drops the detail,
 * then the brand, never the page name. Only the home page leads with the brand.
 */
export function tabTitle(name: string, detail?: string): string {
  const options = [
    ...(detail ? [`${name}: ${detail} | ${SITE_NAME}`] : []),
    `${name} | ${SITE_NAME}`,
  ];
  return options.find(t => t.length <= TAB_TITLE_MAX) ?? name;
}
