/**
 * CIV-5327 (Ryan: "I wonder if we should come up with a temporary page of features then from there we can basically decide
 * where/how they appear", "I feel like this is getting very chaotic and disorganized"): every Atlas feature once, with its
 * one-line benefit, its one home page and the other pages that give only that line and a link. Strategy's placement plan
 * (2026-12-12, on CIV-5327) sets `home` and `also`; `today` is where page copy describes each feature now (a sweep of main,
 * 2026-12-12). The /internal/features page renders this file, and product pages are to read their lines from it later, so
 * a feature is worded in one place only.
 *
 * `benefit` is Editorial's (CIV-5325): one line per feature, used on every page. Left null until Editorial writes it.
 */
import { PAGE_NAMES, PRODUCT_NAMES } from './pageNames';
import { BETA_TAG } from './siteMode';
import { ABOUT_PATH, CHANGELOG_PATH, DOCS_PATH, HOME_PATH, LIVE_PRODUCT_PATH, MCP_PRODUCT_PATH, PLANNERS_PATH, RESEARCHERS_PATH, STUDIO_PRODUCT_PATH } from './rules/paths';

/** The pages a feature can be described on, each with its own name and address. */
export const FEATURE_PAGES = {
  map: { name: PAGE_NAMES.map, path: HOME_PATH },
  about: { name: PAGE_NAMES.aboutPage, path: ABOUT_PATH },
  planners: { name: PAGE_NAMES.planners, path: PLANNERS_PATH },
  researchers: { name: PAGE_NAMES.researchers, path: RESEARCHERS_PATH },
  live: { name: PAGE_NAMES.liveProduct, path: LIVE_PRODUCT_PATH },
  studio: { name: PAGE_NAMES.studioProduct, path: STUDIO_PRODUCT_PATH },
  mcp: { name: PAGE_NAMES.aiAssistant, path: MCP_PRODUCT_PATH },
  docs: { name: PAGE_NAMES.docs, path: DOCS_PATH },
  whatsNew: { name: PAGE_NAMES.whatsNew, path: CHANGELOG_PATH },
  footer: { name: 'Footer', path: null },
} as const;

export type FeaturePage = keyof typeof FEATURE_PAGES;

/** Who can see the feature today. */
export type FeatureState = 'public' | 'beta' | 'dev' | 'off' | 'draft';

export interface Feature {
  key: string;
  /** The feature's working name, as Strategy's inventory gives it. */
  name: string;
  /** Editorial's one-line benefit (CIV-5325); null until written. */
  benefit: string | null;
  state: FeatureState;
  /** Pages whose copy describes it today. */
  today: readonly FeaturePage[];
  /** The plan's one home page, the only one with the full description; null where the plan gives it none. */
  home: FeaturePage | null;
  /** Why it has no home page, or a home only for now. */
  homeNote?: string;
  /** Pages that give only the benefit line and a link. */
  also: readonly FeaturePage[];
  /** Strategy's note on the plan, where it has one. */
  note?: string;
}

export const FEATURES_INVENTORY: readonly Feature[] = [
  { key: 'frequencyMap', name: 'Frequency map', benefit: null, state: 'public', today: ['about', 'planners', 'docs', 'whatsNew', 'footer'], home: 'about', homeNote: 'The map has no product page, so About describes it.', also: ['planners', 'researchers'] },
  { key: 'dayTimeMaps', name: 'Day and time-of-day maps', benefit: null, state: 'public', today: ['about', 'planners', 'docs'], home: 'about', also: ['planners'] },
  { key: 'frequencyFilter', name: 'Frequency filter', benefit: null, state: 'public', today: ['planners', 'docs', 'whatsNew'], home: 'about', also: ['planners'] },
  { key: 'compare', name: 'Compare', benefit: null, state: 'public', today: ['planners', 'researchers', 'docs', 'whatsNew'], home: 'about', also: ['researchers'], note: 'Pages say "desktop" on one and "desktop and tablet" on another: one wording.' },
  { key: 'routeCard', name: 'Route card (hourly chart, branches)', benefit: null, state: 'public', today: ['planners', 'docs', 'whatsNew'], home: 'about', also: ['planners'] },
  { key: 'stopCard', name: 'Stop card', benefit: null, state: 'public', today: ['docs'], home: 'about', also: [] },
  { key: 'agencyPages', name: 'Agency and area pages', benefit: null, state: 'public', today: ['planners', 'docs', 'whatsNew', 'footer'], home: 'about', also: ['footer'] },
  { key: 'mapExport', name: 'Map image export and share links', benefit: null, state: 'public', today: ['planners', 'researchers', 'docs', 'whatsNew'], home: 'about', also: ['planners', 'researchers'] },
  { key: 'settings', name: 'Settings (display, route visibility)', benefit: null, state: 'public', today: [], home: null, homeNote: 'In the map only.', also: [] },
  { key: 'betaMapItems', name: 'On-demand zones, section colours and other beta map items', benefit: null, state: 'beta', today: ['docs', 'whatsNew'], home: null, homeNote: 'None until public.', also: [] },
  { key: 'devMapItems', name: 'Nearby routes, part-period lines, context layer', benefit: null, state: 'dev', today: ['docs'], home: null, homeNote: 'None until public.', also: [] },
  { key: 'history', name: 'History', benefit: null, state: 'beta', today: ['researchers', 'mcp', 'docs', 'whatsNew'], home: 'researchers', homeNote: 'For now: History has no product page. An About card later.', also: [] },
  { key: 'liveMap', name: 'Live map', benefit: null, state: 'off', today: ['live', 'planners', 'mcp', 'docs', 'footer'], home: 'live', also: ['about', 'planners'] },
  { key: 'bunching', name: 'Bunching and gaps', benefit: null, state: 'off', today: ['live'], home: 'live', also: ['planners'] },
  { key: 'lateness', name: 'Weekly lateness reports', benefit: null, state: 'off', today: ['live', 'planners'], home: 'live', also: ['planners'], note: 'Pitched differently on Planners, Live, Studio and Studio’s About text today.' },
  { key: 'fleet', name: 'Fleet', benefit: null, state: 'dev', today: ['studio', 'planners', 'mcp'], home: 'studio', also: ['planners'], note: 'Four names today ("Vehicles Needed at Every Frequency", "Fleet", "buses needed", "Vehicles needed"): "Fleet" everywhere.' },
  { key: 'schedules', name: 'Schedules', benefit: null, state: 'dev', today: ['studio', 'planners'], home: 'studio', also: ['planners'], note: '"Before and After a Schedule Change" goes; "Schedules", as the Studio tab.' },
  { key: 'slowest', name: 'Slowest stretches', benefit: null, state: 'dev', today: ['studio'], home: 'studio', also: ['planners'] },
  { key: 'status', name: 'Status (coverage)', benefit: null, state: 'dev', today: [], home: null, homeNote: 'Internal only.', also: [] },
  { key: 'mcp', name: PRODUCT_NAMES.mcp, benefit: null, state: 'dev', today: ['mcp', 'about', 'studio', 'footer'], home: 'mcp', also: ['about', 'studio', 'researchers'], note: 'Studio’s AI card becomes a one-line link here.' },
  { key: 'stories', name: 'Research stories (Night, Frequent Service, drafts)', benefit: null, state: 'draft', today: ['about', 'footer'], home: null, homeNote: 'Research, once published.', also: [] },
  { key: 'support', name: 'Docs, What’s New, Report a problem, Request a demo', benefit: null, state: 'public', today: ['docs', 'whatsNew', 'footer', 'planners', 'researchers', 'live', 'studio', 'mcp'], home: null, homeNote: 'Their own places.', also: [] },
];

/** Words on the /internal/features page (dev only). */
export const FEATURE_INVENTORY_COPY = {
  title: 'Features',
  card: 'Every feature, where it shows today and where the plan puts it.',
  lead: 'Every Atlas feature once: the pages that describe it today, and the plan’s one home page, where its full description goes, with the pages that give only its one line and a link.',
  columns: { feature: 'Feature', state: 'Who sees it', today: 'Described today on', home: 'Plan: home', also: 'Plan: line and link on', benefit: 'One line' },
  states: { public: 'Public', beta: BETA_TAG, dev: 'Dev only', off: 'Off', draft: 'Draft' } satisfies Record<FeatureState, string>,
  noBenefit: 'Editorial writes this',
  noPage: 'None',
} as const;

/** A page's name, for the inventory's lists. */
export const featurePageName = (page: FeaturePage): string => FEATURE_PAGES[page].name;
