/**
 * Every feature switch Atlas has, in one place (rules audit 4.1, move 10): the build-time VITE_* switches (envFlag),
 * the Atlas mode, each feature's *_ENABLED value, the FEATURES registry, FEATURE_ROUTES and the History v2 switch.
 * The VITE_* reads stay literal import.meta.env reads so Vite can drop off features from each build. Flag docs:
 * docs/FEATURE_FLAGS.md.
 */
import { ANALYTICS_PATH, BUILD_STATS_PATH, INTERNAL_PATH, INTERNAL_RESEARCH_PATH, MCP_DOCS_PATH, MCP_SETUP_PATH, MCP_TOOLS_PATH, MCP_GENERATE_PATH, MCP_USERS_PATH, MCP_ANALYTICS_PATH, MCP_QUESTIONS_PATH, MCP_TESTING_PATH, MCP_ANALYTICS_COMBINED_PATH, RESEARCH_PATH, STUDIO_CHANGES_PATH, STUDIO_AI_PATH, STUDIO_COVERAGE_PATH, STUDIO_PATH, STUDIO_VEHICLES_PATH, LIVE_PRODUCT_PATH, STUDIO_PRODUCT_PATH, MCP_PRODUCT_PATH, researchPagePath, researchStoryPath, dataPath } from './paths.ts';
import { resolveAtlasMode, type AtlasMode } from '../atlasMode.ts';

// Live and History cover a tiny sliver of agencies with no scaling plan yet (Ryan, 2026-07-29) --
// off by default until that's resolved. Env-driven rather than a hardcoded constant so production
// and beta can build the same main commit with different feature exposure.
function envFlag(name: 'VITE_LIVE_ENABLED' | 'VITE_LIVE_REPORTS_ENABLED' | 'VITE_HISTORY_ENABLED' | 'VITE_BETA_BUILD' | 'VITE_PREVIEW_BUILD' | 'VITE_CARD_CLICK_TO_FLAG_ENABLED' | 'VITE_UNEVEN_BANNER_ENABLED' | 'VITE_HISTORY_DAY_PICKER_ENABLED'): boolean {
  return typeof import.meta !== 'undefined' && import.meta?.env?.[name] === 'true';
}

export const LIVE_ENABLED = envFlag('VITE_LIVE_ENABLED');
// Live reports only: the static route and agency pages (/apps/live/:agency, /apps/live/:agency/:route), reading the
// published analysis JSON from R2. Nothing realtime: the map vehicle layer, stop-card arrivals and the route-card
// delay stay behind VITE_LIVE_ENABLED and the local-only endpoints (#867).
export const LIVE_REPORTS_ENABLED = envFlag('VITE_LIVE_REPORTS_ENABLED');
export const HISTORY_ENABLED = envFlag('VITE_HISTORY_ENABLED');
// Click-to-flag a specific value on a card (frequency, route name, etc.) to report it directly,
// no typing required. New/unproven interaction -- beta only until it's been used for real.
export const CARD_CLICK_TO_FLAG_ENABLED = envFlag('VITE_CARD_CLICK_TO_FLAG_ENABLED');
// "Service is uneven" route-card banner. The threshold that decides when a period's worst gap
// is worth surfacing to a rider needed more real-feed tuning than a single main push should
// carry -- beta only until it's been validated against a lot more agencies (2026-08-08).
export const UNEVEN_BANNER_ENABLED = envFlag('VITE_UNEVEN_BANNER_ENABLED');
// CIV-1959 B3 (#1620): the cards show each branch's own reading beside the trunk's, and the existing no-number words ("Runs irregularly in this
// period") for a branch with too few trips to read. On in the live bundle since 2026-11-21 (#1620, deploy 960c0407a). #1825: always on, not an env
// switch, because the MCP, the agency pages and schedule_changes run in Node, where no VITE_ variable exists. They read the switch as off and gave
// the card's old figures ("every 237" for B35's Sunday midday Limited branch, which runs every 12 from 12:57 PM), so they disagreed with the live card.
export const BRANCH_READINGS_ENABLED = true;
// CIV-4166 (CIV-3534 Phase 4): a route row's hourly waits are read from its direction's main stretch (stretchMeta.main),
// the Dec 7 rule ("every number Atlas gives... the hour-by-hour bars... read on the route's main shared stretch"), in
// shared/routeReadingFields.ts. On since Ryan's go for the Phase 4 batch (2026-12-08, picked 1). A constant, not an env switch, for the #1825
// reason above: the MCP and agency pages run in Node and must read what the cards read.
export const MAIN_STRETCH_READINGS_ENABLED = true;
export type { AtlasMode } from '../atlasMode.ts';

function getAtlasMode(): AtlasMode {
  // Plain import.meta.env (not import.meta?.env) so Vite and Vitest both resolve it; the
  // guard covers tsx scripts, where import.meta.env is undefined.
  return resolveAtlasMode(typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : undefined);
}

export const ATLAS_MODE = getAtlasMode();
export const BETA_BUILD = ATLAS_MODE !== 'public';
export const PREVIEW_BUILD = ATLAS_MODE === 'preview';
// The research stories (/research and its story pages, the header and footer links, the About page's research section,
// their prerendered pages and sitemap entries, the Night and Bustang apps). Local only (Ryan, 2026-11-20, CIV-1996: "I wonder
// if the research stories should all be internal right now", chose "Local only"): on the Vite dev server, as the planners and
// researchers pages are, never on beta, preview or public builds.
export const RESEARCH_APPS_ENABLED = typeof import.meta !== 'undefined' && !!import.meta.env && !!import.meta.env.DEV;
// #1074 (CIV-770): the weekday-to-Sunday fall-off story, on the Frequent service story's switch. Not listed on /research yet.
export const FALLOFF_STORY_ENABLED = RESEARCH_APPS_ENABLED;
// CIV-1425 / CIV-1646: History's Weekday/Saturday/Sunday picker. On in beta and dev (Boston's weekend values are
// built); public stays off until Ryan turns it on, which the env var still does anywhere. Needs History on too.
export const HISTORY_DAY_PICKER_ENABLED = HISTORY_ENABLED && (ATLAS_MODE === 'beta' || ATLAS_MODE === 'dev' || envFlag('VITE_HISTORY_DAY_PICKER_ENABLED'));
// Shared links and shared map images carry utm tags so analytics can count shared visits.
// Beta-only until it's been seen working end to end.
export const SHARE_UTM_ENABLED = ATLAS_MODE === 'beta' || ATLAS_MODE === 'dev';
// While a mode (Live, History, Compare) is active, the other mode tabs shrink to icons. On in every build since Ryan's
// OK for the public site (CIV-2214, 2026-11-24).
export const COLLAPSE_MODE_TABS_ENABLED = true;
// #690: route lines drawn in segments coloured by the pooled per-stop tier (every trip at each
// stop), with the route-level tier still deciding the filter. Beta and dev only until the
// segment colours have been looked at on real routes.
export const SEGMENT_COLOURS_ENABLED = ATLAS_MODE === 'beta' || ATLAS_MODE === 'dev';
// CIV-1822 (CIV-1579 option 1): the frequency filter reads each route's frequent shared middle (its trunk, tv_) instead
// of the value its slowest branch sets (rv_). On only where section colours are on, so a slower branch is drawn in its
// own colour rather than the trunk's; it goes public when section colours do (Ryan, CIV-1830).
export const TRUNK_FILTER_ENABLED = SEGMENT_COLOURS_ENABLED;
// Population density / median household income shading under the route lines (CIV-482). There is no production data URL yet, so even where the flag is on the control stays hidden
// unless a dev-only file URL is set (CONTEXT_LAYER_URL below).
// CIV-524 (Ryan, 2026-11-14: "I think it should be local only"): local dev only, like the connections bar; off on
// public, preview and beta.
export const CONTEXT_LAYER_ENABLED = typeof import.meta !== 'undefined' && !!import.meta.env && !!import.meta.env.DEV;
// Local testing only: a PMTiles URL for the context layer (served by vite from tmp/dev-context, see
// vite.config.ts). Ignored in every built site, so a deployed build can never be pointed at other data.
const devContextUrl: unknown =
  typeof import.meta !== 'undefined' && import.meta.env?.DEV ? import.meta.env.VITE_CONTEXT_LAYER_URL : undefined;
export const CONTEXT_LAYER_URL: string | undefined =
  typeof devContextUrl === 'string' && devContextUrl ? devContextUrl : undefined;
// On-demand zones, the On-demand filter chip and the standalone on-demand agencies. Beta and
// preview only until Ryan signs off on the public launch (CIV-23); launch flips this one value.
export const ON_DEMAND_PUBLIC = false;
export const ON_DEMAND_ENABLED = ON_DEMAND_PUBLIC || BETA_BUILD;
// Local testing only: read on-demand files from a dev path instead of R2 (CIV-50). Ignored in
// every built site, so a deployed build can't be pointed at other files.
const devOnDemandUrl: unknown =
  typeof import.meta !== 'undefined' && import.meta?.env?.DEV ? import.meta?.env?.VITE_ON_DEMAND_URL : undefined;
export const ON_DEMAND_URL_OVERRIDE: string | undefined =
  typeof devOnDemandUrl === 'string' && devOnDemandUrl ? devOnDemandUrl : undefined;
export function getAgencyCatalogUrl(mode: AtlasMode = ATLAS_MODE): string {
  return dataPath(`catalog-${mode}.json`);
}

// Beta-only features that used to read FEATURES.beta ("any non-public build") because they had no flag
// of their own. Each has its own name now so it can graduate alone; until one is changed on purpose,
// every one of them is exactly BETA_BUILD, so what each build shows has not changed.
// CIV-98: on a slow connection the map loads fewer networks and offers to turn on Data saver for good, in the analytics
// prompt's place (Ryan, 2026-11-20: "The same lace the analytics one goes right"). Beta, preview and dev; off on public.
export const SLOW_CONNECTION_PROMPT_ENABLED = BETA_BUILD;
// The map-context readout and the match percentage in the map's status badge.
export const MAP_CONTEXT_ENABLED = BETA_BUILD;
export const MATCH_PERCENTAGE_ENABLED = BETA_BUILD;
// The "Outdated" choice in the agency list filter.
export const OUTDATED_FILTER_ENABLED = BETA_BUILD;
// Entries marked beta-only in "What's new".
export const WHATS_NEW_BETA_ITEMS_ENABLED = BETA_BUILD;
// "Includes variants ..." under a route's title.
export const ROUTE_VARIANTS_ENABLED = BETA_BUILD;
// Trip running times on the route card's frequency chart.
export const RUNNING_TIMES_ENABLED = BETA_BUILD;
// The expand control on the route card's frequency chart.
export const SPARKLINE_EXPAND_ENABLED = BETA_BUILD;
// The "For Transit Planners" page (CIV-1320): its route, prerendered page and link preview (no footer link, CIV-4352). Local only
// (Ryan, 2026-11-15, CIV-1704: "then make the for planners page local only"): on the Vite dev server, as the connections
// bar is, never on beta or public builds.
export const PLANNERS_LINK_ENABLED = typeof import.meta !== 'undefined' && !!import.meta.env && !!import.meta.env.DEV;
// CIV-5376 (Ryan, 2026-12-13): the MCP page's "Tested with" mock, each planner AI app with its latest round's score. Local
// only until Ryan approves it: on the Vite dev server, never on beta or public builds.
export const MCP_TESTED_WITH_ENABLED = typeof import.meta !== 'undefined' && !!import.meta.env && !!import.meta.env.DEV;
// The "For Researchers" page (CIV-1709): its route, prerendered page and link preview (no footer link, CIV-4352). Local only, like the
// planners page, until History goes public: on the Vite dev server, never on beta or public builds.
export const RESEARCHERS_LINK_ENABLED = typeof import.meta !== 'undefined' && !!import.meta.env && !!import.meta.env.DEV;
// "Source" link to the agency's own website on the agency card (CIV-467; renamed in CIV-841).
// Off everywhere (CIV-940): it links to the agency's website, not its data feed.
export const DATA_SOURCE_LINK_ENABLED = false;
// The connections top bar (CIV-1353): pick a route's trip, a wait and a walk, and the map shows the connecting
// routes. Local only for now (Ryan, 2026-11-06: "can it be local only for now"): on the Vite dev server, as Live is,
// never on beta or public builds.
// Plain import.meta.env, as getAtlasMode reads it, so Vite and Vitest both resolve it; the guard covers tsx scripts.
export const CONNECTIONS_BAR_ENABLED = typeof import.meta !== 'undefined' && !!import.meta.env && !!import.meta.env.DEV;

// Atlas Studio, the agency tools section (CIV-1693; docs/product/decisions/2026-11.md, 2026-11-15, Ryan: "Yes local only"): its pages and the
// header's Studio link. Local only until the demo is ready: on the Vite dev server, never on beta or public builds.
export const STUDIO_ENABLED = typeof import.meta !== 'undefined' && !!import.meta.env && !!import.meta.env.DEV;

// Atlas Studio for AI assistants (CIV-3254; Ryan, 2026-11-28, picked 1: "keep the card the same visibility as the
// feature"): ONE switch for its feature page and its About page card, hidden together now (the dev server only, like For
// Planners) and public together the day the tool opens to the public. No second flag for either.
export const AI_ASSISTANT_ENABLED = typeof import.meta !== 'undefined' && !!import.meta.env && !!import.meta.env.DEV;

// The stop card's "Nearby routes" section: routes at other stops close by, with stop and distance (CIV-3338; Ryan,
// 2026-11-30: "I thnk keep but local only for now"). Local only: on the Vite dev server, never on beta or public builds.
export const NEARBY_ROUTES_ENABLED = typeof import.meta !== 'undefined' && !!import.meta.env && !!import.meta.env.DEV;
// CIV-4269 (Ryan, 2026-12-11, picked 1: "Draw these lines faded, with no frequency colour"): a line whose card row reads a
// number with start/stop words ("every 21 min until 12:10 AM") but that the map gives no colour value is drawn faded, in no
// frequency colour, with its own map key entry. On in every build since CIV-4910 (Ryan, 2026-12-17, picked 1, "1 I suppose": dim
// the dark map's streets and keep a plain line).
export const PART_PERIOD_LINES_ENABLED = true;
// CIV-1092 (Ryan, 2026-10-29, "1"; public, Ryan picked 1 on CIV-1092): a Settings switch "Combine shared stretches" that
// colours shared stretches by their combined service. On in every build; the switch itself starts off (src/apps/Interval.tsx).
// Its lines are the release's `<slug>-stretches.json`.
export const CORRIDORS_ENABLED = true;
// CIV-6334 (Ryan, 2026-12-16: "Should we track how many people use it", of "Go to my location"): count each press as allowed,
// refused or failed. On in every build since the privacy policy names the count (Ryan, 2026-12-20, picked 1: "1 and next").
export const LOCATE_COUNT_ENABLED = true;

/**
 * Single source of truth for feature exposure. Consumers should use this registry for navigation,
 * routes, data, and controls instead of checking environment flags independently.
 */
export const FEATURES = {
  beta: BETA_BUILD,
  preview: PREVIEW_BUILD,
  researchApps: RESEARCH_APPS_ENABLED,
  live: LIVE_ENABLED,
  // CIV-1872: one rule for the report pages and their routes. The dev server always has them (it used to register the
  // routes but show "Live is off" unless an env switch was also set).
  liveReports: LIVE_ENABLED || LIVE_REPORTS_ENABLED || STUDIO_ENABLED,
  history: HISTORY_ENABLED,
  historyDayPicker: HISTORY_DAY_PICKER_ENABLED,
  frequentService: RESEARCH_APPS_ENABLED,
  falloffStory: FALLOFF_STORY_ENABLED,
  shareUtm: SHARE_UTM_ENABLED,
  /** CIV-6334: count "Go to my location" presses (src/lib/locateCount.ts). */
  locateCount: LOCATE_COUNT_ENABLED,
  collapseModeTabs: COLLAPSE_MODE_TABS_ENABLED,
  onDemand: ON_DEMAND_ENABLED,
  cardClickToFlag: CARD_CLICK_TO_FLAG_ENABLED,
  unevenBanner: UNEVEN_BANNER_ENABLED,
  segmentColours: SEGMENT_COLOURS_ENABLED,
  trunkFilter: TRUNK_FILTER_ENABLED,
  contextLayer: CONTEXT_LAYER_ENABLED,
  slowConnectionPrompt: SLOW_CONNECTION_PROMPT_ENABLED,
  mapContext: MAP_CONTEXT_ENABLED,
  matchPercentage: MATCH_PERCENTAGE_ENABLED,
  outdatedFilter: OUTDATED_FILTER_ENABLED,
  whatsNewBetaItems: WHATS_NEW_BETA_ITEMS_ENABLED,
  routeVariants: ROUTE_VARIANTS_ENABLED,
  runningTimes: RUNNING_TIMES_ENABLED,
  sparklineExpand: SPARKLINE_EXPAND_ENABLED,
  plannersLink: PLANNERS_LINK_ENABLED,
  researchersLink: RESEARCHERS_LINK_ENABLED,
  dataSourceLink: DATA_SOURCE_LINK_ENABLED,
  connectionsBar: CONNECTIONS_BAR_ENABLED,
  studio: STUDIO_ENABLED,
  /** CIV-3254: the AI assistant feature page and its About card, one switch. */
  aiAssistant: AI_ASSISTANT_ENABLED,
  branchReadings: BRANCH_READINGS_ENABLED,
  /** CIV-3338: the stop card's "Nearby routes" section: the dev server only. */
  nearbyRoutes: NEARBY_ROUTES_ENABLED,
  /** CIV-4269: faded lines, in no frequency colour, for card rows that read a number with start/stop words: the dev server only. */
  partPeriodLines: PART_PERIOD_LINES_ENABLED,
  /** CIV-1092: the corridors prototype's "Combine shared stretches" switch: the dev server only. */
  corridors: CORRIDORS_ENABLED,
  /** CIV-1872: the /internal home page and the header's internal links: the dev server only. */
  internal: STUDIO_ENABLED,
} as const;

/** The flags the SEO title and description depend on, read the same way by the client hook and the prerender. */
export function seoFlags() {
  return {
    researchApps: FEATURES.researchApps,
    live: FEATURES.live,
    history: FEATURES.history,
    planners: FEATURES.plannersLink,
    researchers: FEATURES.researchersLink,
  };
}

export const FEATURE_ROUTES = {
  research: RESEARCH_PATH,
  /** CIV-1693: Atlas Studio, local only (FEATURES.studio). */
  studio: STUDIO_PATH,
  studioVehicles: STUDIO_VEHICLES_PATH,
  studioChanges: STUDIO_CHANGES_PATH,
  studioCoverage: STUDIO_COVERAGE_PATH,
  /** CIV-3254: the MCP page's old address, redirecting to mcpProduct (CIV-4543). */
  studioAi: STUDIO_AI_PATH,
  /** CIV-4301: Live's product page (FEATURES.live). */
  liveProduct: LIVE_PRODUCT_PATH,
  /** CIV-4301: Studio's product page (FEATURES.studio). */
  studioProduct: STUDIO_PRODUCT_PATH,
  /** CIV-4543: the hosted MCP's product page (FEATURES.aiAssistant). */
  mcpProduct: MCP_PRODUCT_PATH,
  internal: INTERNAL_PATH,
  /** CIV-1900: the MCP's internal docs page, local only like /internal. */
  mcpDocs: MCP_DOCS_PATH,
  /** CIV-4287: each AI app's steps for adding the MCP, local only like /internal. */
  mcpSetup: MCP_SETUP_PATH,
  /** CIV-4926: the MCP's Generate page (link-making), local only like the MCP page. */
  mcpGenerate: MCP_GENERATE_PATH,
  /** The MCP's Users and Analytics pages (Ryan: "Why not make a page for Users and Analytrics"), local only like the MCP page. */
  mcpUsers: MCP_USERS_PATH,
  mcpAnalytics: MCP_ANALYTICS_PATH,
  /** CIV-5772: every test question, local only like the MCP page. */
  mcpQuestions: MCP_QUESTIONS_PATH,
  /** CIV-5775: Testing and the earlier combined Analytics page, local only like the MCP page. */
  mcpTesting: MCP_TESTING_PATH,
  mcpAnalyticsCombined: MCP_ANALYTICS_COMBINED_PATH,
  /** CIV-4535: the MCP's tool list, local only like /internal. */
  mcpTools: MCP_TOOLS_PATH,
  /** CIV-2068: site visits from Google Analytics, local only like /internal. */
  analytics: ANALYTICS_PATH,
  /** CIV-5812: Build stats, local only like /internal. */
  buildStats: BUILD_STATS_PATH,
  /** CIV-5123: every study and dataset, local only like /internal. */
  internalResearch: INTERNAL_RESEARCH_PATH,
  nightService: researchPagePath('night'),
  freeChildFares: researchPagePath('free-child-fares'),
  /** CIV-101: beta-only, not listed on /research yet. */
  bustangConnections: researchPagePath('bustang-connections'),
  /** #1074: on the Frequent service story's switch, not listed on /research yet. */
  falloffStory: researchPagePath('weekday-to-sunday'),
  frequentService: {
    map: researchPagePath('frequent-service'),
    story: researchStoryPath('frequent-service'),
  },
} as const;

/** The one switch for every History v2 behaviour in the pipeline: ATLAS_HISTORY_V2=1, exactly (pipeline/historyV2Flag.ts reads the env). */
export function historyV2Enabled(envValue: string | undefined): boolean {
  return envValue === '1';
}

/**
 * CIV-1959 B1 (#1620, #1086): the pipeline switch for "a direction's headline comes from its trunk, never a branch or tail":
 * ATLAS_HEADLINE_FROM_TRUNK=1, exactly (pipeline/pieces.ts reads the env). Unset (every normal build, the weekly refresh and
 * rebuild-release) the published output is byte-identical to what it was before the switch existed.
 */
export function headlineFromTrunkEnabled(envValue: string | undefined): boolean {
  return envValue === '1';
}

/**
 * CIV-1959 B2 (#1620, #1086): the pipeline switch for "one reading per piece, with Arm A": ATLAS_PIECE_READING=1, exactly
 * (pipeline/pieces.ts reads the env). It publishes the piece reading as a parallel field (piecePeriodHeadways) for the map's
 * stretch colour and never changes a stop's own published value. Unset (every normal build, the weekly refresh and
 * rebuild-release) the published output is byte-identical to what it was before the switch existed.
 */
export function pieceReadingEnabled(envValue: string | undefined): boolean {
  return envValue === '1';
}

/**
 * CIV-1959 B3 (#1620, #1086): the pipeline switch for "each branch gets its own reading on the cards, and a piece with too few
 * trips is limited": ATLAS_BRANCH_READINGS=1, exactly (pipeline/pieces.ts reads the env). It publishes one new field
 * (pieceReadings) and changes nothing else. Unset (every normal build, the weekly refresh and rebuild-release) the published
 * output is byte-identical to what it was before the switch existed. The client switch is BRANCH_READINGS_ENABLED.
 */
export function branchReadingsEnabled(envValue: string | undefined): boolean {
  return envValue === '1';
}

/**
 * CIV-1959 B4 (#1620, #1086): the pipeline switch for "pieces come from which trips serve them, with no 5-stop / 1 km minimum":
 * ATLAS_PIECES_BY_TRIPS=1, exactly (pipeline/pieceParams.ts reads the env). A change in the trip set is a new piece, and a
 * one-stop branch is still a piece. Unset (every normal build, the weekly refresh and rebuild-release) the published output
 * is byte-identical to what it was before the switch existed.
 */
export function piecesByTripsEnabled(envValue: string | undefined): boolean {
  return envValue === '1';
}

/**
 * CIV-6370 phase 2: the storage switch ATLAS_AGENCY_REUSE=1, exactly (build-pmtiles reads the env; the publish job takes it
 * from the repo variable). On, a release uploads only the agencies whose files changed and names the release holding each
 * other one in its manifest's agencyReuse (pipeline/agencyReusePlan.ts). Off (unset), every agency file is uploaded as
 * before. Nothing anyone sees changes either way; a dry run measures the plan with it off.
 */
export function agencyReuseEnabled(envValue: string | undefined): boolean {
  return envValue === '1';
}

/**
 * CIV-4537 (Ryan, 2026-12-09, picked 1: "A trip that runs alone on its pattern but serves exactly the stops of the route's
 * regular pattern, in order, picking up and dropping off at each, counts as one more trip of that pattern."): such a trip folds
 * into that pattern and counts as one of its trips (Kingston 602's 6:50 AM). A fold never removes or moves a trip and never
 * opens a gap longer than the pattern already has (transit-phase1.ts); a trip that can't fold stays lone.
 */
export const FOLD_SAME_STOP_LONE_TRIPS = true;

/**
 * CIV-4853 and CIV-4817 (Ryan, 2026-12-10, OK'd word for word): "A "from" row shows only on a day where its start runs at
 * least 8 trips in the day's hours; otherwise its trips join the nearest start's row. Rows Ryan set by name are kept."
 * Every "from" row, new or existing, is held to OWN_ROW_MIN_DAY_TRIPS trips inside that day's hours on one calendar day;
 * directions named in convergingOriginRows or originOwnTripRows (RIPTA 20, SFMTA 38) keep the CIV-4511 rule.
 */
export const FROM_ROWS_PER_DAY_IN_WINDOW = true;
