/**
 * Every path and address Atlas uses, in one place (rules audit 4.1, move 6): the site's page paths, its own origins
 * (public, beta, preview), the data bucket's origins and the release keys inside it. Imports only the small table of
 * moved agency pages, so any bundle can link to the pages without their data.
 */
import agencyPageRenames from '../data/agency-page-renames.json' with { type: 'json' };

/** CIV-1277: agency slug → its page's slug, for members whose parent's page took their slug ("exo" → "exo-trains"). */
const PAGE_RENAMES = agencyPageRenames as Readonly<Record<string, string>>;

/** CIV-5210, CIV-5630: the hidden-routes list's key in the data bucket; the pipeline writes it, the filter panel reads it. */
export const HIDDEN_ROUTES_KEY = 'atlas/hidden-routes.json';

/** CIV-4895 (Ryan picked 1, 2026-12-09): agency pages live under /agencies/, with the index at /agencies. */
export const AGENCY_PATH_PREFIX = '/agencies/';
/** CIV-4895: agency pages' old prefix. vercel.json sends /agency/<slug> to /agencies/<slug> permanently; the app does too. */
export const OLD_AGENCY_PATH_PREFIX = '/agency/';
/** An agency's page, by its data slug: the one mapping every agency page link goes through. */
export function agencyPagePath(slug: string): string {
  return `${AGENCY_PATH_PREFIX}${encodeURIComponent(Object.prototype.hasOwnProperty.call(PAGE_RENAMES, slug) ? PAGE_RENAMES[slug] : slug)}`;
}
/** A parent agency's page (CIV-1277), by its own slug, never mapped: /agencies/exo is exo's parent page. */
export function parentAgencyPagePath(slug: string): string {
  return `${AGENCY_PATH_PREFIX}${encodeURIComponent(slug)}`;
}

export const AREA_PATH_PREFIX = '/area/';
export function areaPagePath(slug: string): string {
  return `${AREA_PATH_PREFIX}${encodeURIComponent(slug)}`;
}

export const REGION_PATH_PREFIX = '/region/';
/** A state's or province's page (CIV-976): "/region/colorado", "/region/british-columbia". */
export function regionPagePath(region: string): string {
  return `${REGION_PATH_PREFIX}${regionSlug(region)}`;
}
/** The one slug rule, for regions, areas (shared/areas areaSlug) and export file names: accents dropped, lower case, dashes. */
export function regionSlug(region: string): string {
  return region.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export const AGENCY_INDEX_PATH = '/agencies';

/** The id of a country's or a state's or province's heading in the /agencies list (a country with no regions keeps its own). */
export function agencyIndexHeadingId(country: string, region?: string): string {
  return !region || region === country ? `index-${country}` : `index-${regionSlug(country)}-${regionSlug(region)}`;
}

/** #1521: a link to a country's, or a state's or province's, heading in the /agencies list (there are no country pages). */
export function agencyIndexHeadingHref(country: string, region?: string): string {
  return `${AGENCY_INDEX_PATH}#${encodeURIComponent(agencyIndexHeadingId(country, region))}`;
}

/** The fixed pages' paths: each page's route, prerender, SEO entry and every link to it read these (no path typed by hand). */
/** The map, Atlas's home page. */
export const HOME_PATH = '/';
export const ABOUT_PATH = '/about';
export const DOCS_PATH = '/about/docs';
/** The For Transit Planners page (CIV-1320). */
export const PLANNERS_PATH = '/planners';
/** The For Researchers page (CIV-1709; docs/product/decisions/2026-11.md, 2026-11-16: audience pages get their own top-level address). */
export const RESEARCHERS_PATH = '/researchers';
export const TERMS_PATH = '/terms';
export const PRIVACY_PATH = '/privacy';
export const CHANGELOG_PATH = '/changelog';
/** The map apps' own addresses (CIV-1925): the frequency map, History and Compare (a view on the frequency map, split in two). */
export const FREQUENCY_PATH = '/apps/frequency';
export const HISTORY_PATH = '/apps/history';
export const COMPARE_PATH = '/apps/compare';
export const LIVE_PATH = '/apps/live';
/** CIV-2008: History and the Live map open on an agency from its slug (the map's own ?operator= address). */
export const historyAgencyPath = (slug: string) => `${HISTORY_PATH}?${AGENCY_CARD_PARAM}=${encodeURIComponent(slug)}`;
export const liveMapAgencyPath = (slug: string) => `${LIVE_PATH}?${AGENCY_CARD_PARAM}=${encodeURIComponent(slug)}`;
export const RESEARCH_PATH = '/research';
/** A research page by its slug ("/research/night"), and a research map's story page ("/research/frequent-service/story"). */
export const researchPagePath = (slug: string) => `${RESEARCH_PATH}/${slug}`;
export const researchStoryPath = (slug: string) => `${researchPagePath(slug)}/story`;
/** Retired apps: their old addresses redirect to the map (CIV-1925). */
export const CORRIDORS_APP_PATH = '/apps/corridors';
export const FARES_APP_PATH = '/apps/fares';
/** The Night map's old app address; it opens the Night story's page. */
export const NIGHT_APP_PATH = '/apps/night';
/** The docs' old address; it opens DOCS_PATH. */
export const DOCS_OLD_PATH = '/docs';
/** Atlas Studio (CIV-1693), local only: the section opens its first page, the buses-needed calculator. */
export const STUDIO_PATH = '/studio';
export const STUDIO_VEHICLES_PATH = '/studio/vehicles';
/** CIV-1715: Studio's before/after schedule comparison, now the Schedules page (CIV-1922); the old address redirects there. */
export const STUDIO_CHANGES_PATH = '/studio/changes';
export const STUDIO_SCHEDULES_PATH = '/studio/schedules';
/** CIV-4612: the singular address, a likely typo, opens the Schedules page too. */
export const STUDIO_SCHEDULE_TYPO_PATH = '/studio/schedule';
/** CIV-1871: what each agency has across the products (the Features page, CIV-5787; was Status). Local only. */
export const STUDIO_COVERAGE_PATH = '/studio/features';
/** CIV-4187: the page's first address; it redirects to STUDIO_COVERAGE_PATH so old links work. */
export const STUDIO_COVERAGE_OLD_PATH = '/studio/coverage';
/** CIV-5787: the page's address while it was named Status; it redirects to STUDIO_COVERAGE_PATH. */
export const STUDIO_STATUS_OLD_PATH = '/studio/status';
/** CIV-3254: the hosted MCP's old page address; CIV-4543: it redirects to MCP_PRODUCT_PATH so old links work. */
export const STUDIO_AI_PATH = '/studio/ai';
/** CIV-4301: Live's product page, shown where Live shows (FEATURES.live). */
export const LIVE_PRODUCT_PATH = '/products/live';
/** CIV-4301: Studio's product page, shown where Studio shows (FEATURES.studio). */
export const STUDIO_PRODUCT_PATH = '/products/studio';
/** CIV-4543: the hosted MCP's product page (Ryan: "Why not /products/mcp"), hidden until the tool opens to the public (FEATURES.aiAssistant). */
export const MCP_PRODUCT_PATH = '/products/mcp';

/** CIV-1872: the local-only home page listing every local-only page. No header link opens it (CIV-6890). Dev server only. */
export const INTERNAL_PATH = '/internal';
/** CIV-1900: the Atlas Studio MCP's internal docs page (dev server only). */
export const MCP_DOCS_PATH = '/internal/mcp';
/** CIV-4287: the help page with each AI app's steps for adding the MCP, local only like the MCP page. */
export const MCP_SETUP_PATH = '/internal/mcp/setup';
/** CIV-4926 (Ryan picked 2: "feel like 2 would be mcuh less ugly and clunky etc"): the MCP's Generate page, where links are made. Local only. */
export const MCP_GENERATE_PATH = '/internal/mcp/generate';
/** Ryan: "Why not make a page for Users and Analytrics": the MCP's Users and Analytics pages, local only like the MCP page. */
export const MCP_USERS_PATH = '/internal/mcp/users';
export const MCP_ANALYTICS_PATH = '/internal/mcp/analytics';
/** CIV-5772 (Ryan: "the questions go on forever this is why i asked if we should have a separate questions page"): every test question, on its own page. */
export const MCP_QUESTIONS_PATH = '/internal/mcp/questions';
/** CIV-5775: Testing (our own use). */
export const MCP_TESTING_PATH = '/internal/mcp/testing';
/** CIV-4535: the MCP's full tool list, grouped, local only like the MCP page. */
export const MCP_TOOLS_PATH = '/internal/mcp/tools';
/** CIV-2068: site visits from Google Analytics (dev server only). */
export const ANALYTICS_PATH = '/internal/analytics';
/** CIV-5812: AI tokens used to build Atlas, from the chats' logs on this Mac (dev server only). */
export const BUILD_STATS_PATH = '/internal/build-stats';
/** CIV-5123: every study and dataset, from the Atlas-Internal and Atlas-Editorial indexes (dev server only). */
export const INTERNAL_RESEARCH_PATH = '/internal/research';
/** CIV-6110: the deleted feature inventory page's addresses (Roadmap, and Features before it); both redirect to /internal. */
export const INTERNAL_FEATURES_PATH = '/internal/features';
export const INTERNAL_ROADMAP_PATH = '/internal/roadmap';

/** The map's address parameter that opens an agency card (`/?operator=<slug>`); shareUrlState.ts re-exports it (CIV-1783). */
export const AGENCY_CARD_PARAM = 'operator';

/** The public site, the beta site (beta-only agencies and services) and the preview site (agencies' own previews). */
export const SITE_URL = 'https://www.transitatlas.fyi';
export const BETA_SITE_URL = 'https://beta.transitatlas.fyi';
export const PREVIEW_SITE_URL = 'https://preview.transitatlas.fyi';
/** CIV-4279: the bare address (no www), used in text that names Atlas, such as a User-Agent. */
export const APEX_SITE_URL = 'https://transitatlas.fyi';
/** The hosted MCP's own address (workers/atlas-mcp custom domain). shared/mcpTesters.ts re-exports it as MCP_PILOT_ORIGIN. */
export const MCP_ORIGIN = 'https://mcp.transitatlas.fyi';
/** CIV-4245: the hosted MCP's first address (workers.dev). Links made before the move to MCP_ORIGIN still work on it. */
export const MCP_WORKERS_DEV_ORIGIN = 'https://atlas-studio-mcp.rhanna-334.workers.dev';
/** The read-only live-vehicles Worker's address (workers.dev). shared/liveCloud.ts re-exports it as LIVE_CLOUD_ORIGIN. */
export const LIVE_READ_ORIGIN = 'https://atlas-live-read.rhanna-334.workers.dev';
/** CIV-6007: the test copy of the site on Cloudflare (workers/atlas-site-test), and where it passes the map data through. */
export const SITE_TEST_ORIGIN = 'https://atlas-site-test.rhanna-334.workers.dev';
export const SITE_TEST_DATA_PATH = '/atlas-data';
/** CIV-6012: the live site's Worker (workers/atlas-site-test, wrangler.live.jsonc) at its own workers.dev address. */
export const SITE_LIVE_WORKER_ORIGIN = 'https://atlas-site-live.rhanna-334.workers.dev';
/** CIV-6012: the beta site's Worker (wrangler.beta.jsonc) at its own workers.dev address. */
export const SITE_BETA_WORKER_ORIGIN = 'https://atlas-site-beta.rhanna-334.workers.dev';

/** The public data bucket's origin, and the beta bucket's (the defaults when no env setting names another). */
export const DEFAULT_R2_PUBLIC_URL = 'https://data.transitatlas.fyi';
export const DEFAULT_BETA_R2_PUBLIC_URL = 'https://pub-5f1c48f86b024c42a8d174a4a5dd69ca.r2.dev';
/** The beta bucket's name: the staging bucket the beta site and the on-demand beta release read (CIV-4640). */
export const BETA_R2_BUCKET = 'atlas-staging';

/** The data release pointer the app reads, and the data version the browsers' caches follow (keys in the bucket). */
export const RELEASE_POINTER_KEY = 'atlas/release.json';
/** CIV-1092: an agency's shared-stretch lines are published as `atlas/<slug>-stretches.json` (pipeline/combinedStretches.ts). Never the retired '-corridors' key: that file has another format. */
export const STRETCHES_SUFFIX = '-stretches';
export const agencyStretchesKey = (slug: string) => `atlas/${slug}${STRETCHES_SUFFIX}.json`;
/** CIV-1092: the dev server's local copy of the stretch lines (scripts/corridors/build-local-stretches.ts), read only when the published file is missing. */
export const localCorridorsFile = (slug: string) => `${slug}-corridors.json`;
export const localCorridorsPath = (slug: string) => `/data/${localCorridorsFile(slug)}`;
export const DATA_VERSION_KEY = 'atlas/data-version.json';
/** CIV-5026: a data release's folder in the bucket (`atlas/releases/<releaseId>`), and its agency and MCP files' folders. */
export function releasePrefixOf(manifest: { releaseId: string }): string {
  return `atlas/releases/${manifest.releaseId}`;
}
export const releaseAgenciesPrefix = (releaseId: string): string => `${releasePrefixOf({ releaseId })}/agencies`;
export const releaseMcpPrefix = (releaseId: string): string => `${releasePrefixOf({ releaseId })}/mcp`;

/** The site's server endpoints (Vercel functions in api/ and the local API dev server) and its static data folder. */
export const API_PATH = '/api';
export const apiPath = (name: string) => `${API_PATH}/${name}`;
export const DATA_PATH = '/data';
export const dataPath = (file: string) => `${DATA_PATH}/${file}`;

/** The cloud Live reader's paths (workers/atlas-live-read), under its own origin (LIVE_READ_ORIGIN). */
export const LIVE_READ_PATH = '/live';
export const liveReadPath = (what: string) => `${LIVE_READ_PATH}/${what}`;
/** Each Worker's health check, read by the deploy workflow's smoke checks (live reader and hosted MCP). */
export const WORKER_HEALTH_PATH = '/health';

/** The hosted MCP's paths (workers/atlas-mcp): a tester's link, the request-more-use page and the admin endpoints. */
export const MCP_ENDPOINT_PATH = '/mcp';
/** Where every tester link's path starts. */
export const MCP_TESTER_PATH_PREFIX = '/t/';
export const mcpTesterPath = (token: string) => `${MCP_TESTER_PATH_PREFIX}${token}${MCP_ENDPOINT_PATH}`;
/** A tester link's path, capturing its token; `tokenPattern` narrows what a token may be (any segment by default). */
export const mcpTesterPathPattern = (tokenPattern = '[^/]+') => new RegExp(`^/t/(${tokenPattern})${MCP_ENDPOINT_PATH}/?$`);
/** A tester link's path with its token hidden, for logs. */
export const hideMcpTesterToken = (path: string) => path.replace(/^\/t\/[^/]+/, '/t/…');
export const mcpMorePath = (ref: string) => `/more/${ref}`;
export const MCP_MORE_PATH_PATTERN = /^\/more\/([^/]+)\/?$/;
export const MCP_ADMIN_PATH = '/admin';
export const mcpAdminPath = (what: string) => `${MCP_ADMIN_PATH}/${what}`;
