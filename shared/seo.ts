/**
 * Search and sharing metadata for every route, in one place.
 *
 * The browser (runtime hook), the build-time prerender and the sitemap script all read this
 * table, so a route's title, description and canonical cannot drift between them. Keep this file
 * free of import.meta and DOM access so plain Node scripts can load it.
 */

import { LIVE_MAP_TITLE } from './liveWording';
import { ATLAS_MAP_CLAUSE, ATLAS_MAP_SUMMARY, FEATURE_NAMES, PAGE_NAMES, SITE_NAME, tabTitle } from './pageNames';
import { FEATURE_ROUTES } from './config';
import { titleCase } from './titleCase';
import { FREQUENT_SERVICE_TITLE } from './frequentService';
import { siteModeLabel } from './siteMode';
import { ABOUT_PATH, CHANGELOG_PATH, COMPARE_PATH, DOCS_PATH, FREQUENCY_PATH, HISTORY_PATH, LIVE_PATH, PLANNERS_PATH, PRIVACY_PATH, RESEARCH_PATH, RESEARCHERS_PATH, TERMS_PATH } from './pagePaths';
import { FALLOFF_STORY, FREE_CHILD_FARES_STORY, FREQUENT_SERVICE_STORY, OVERNIGHT_STORY } from './researchStories';

// The site's origins are in shared/rules/paths.ts (rules audit, move 6).
import { BETA_SITE_URL, PREVIEW_SITE_URL, SITE_URL, AGENCY_PATH_PREFIX, AREA_PATH_PREFIX, REGION_PATH_PREFIX, FARES_APP_PATH, HOME_PATH } from './rules/paths';
export { BETA_SITE_URL, PREVIEW_SITE_URL, SITE_URL };
export { SITE_NAME } from './pageNames';
/** The home page's tab: the only one that leads with the brand (shared/pageNames.ts tabTitle). */
export const HOME_TITLE = `${SITE_NAME}: Scheduled Frequency Map`;

export type SeoGate = 'researchApps' | 'live' | 'history' | 'planners' | 'researchers';
export type SeoMode = 'public' | 'preview' | 'beta' | 'dev';

/**
 * #1521: the address a build's prerendered canonicals and links use: each site's own stable domain, never the
 * per-deployment vercel.app address. A dev build falls back to its deployment address, then the public site.
 */
export function buildOrigin(mode: SeoMode, vercelUrl?: string): string {
  if (mode === 'public') return SITE_URL;
  if (mode === 'preview') return PREVIEW_SITE_URL;
  if (mode === 'beta') return BETA_SITE_URL;
  return vercelUrl ? `https://${vercelUrl}` : SITE_URL;
}
export type SeoFlags = Partial<Record<SeoGate, boolean>>;

export interface SeoRoute {
  path: string;
  title: string;
  description: string;
  /** Only routes ready for the public site are indexable; every other route gets noindex. */
  indexable: boolean;
  /** Flag the route needs. Without it the route does not exist in the build and shows the map. */
  gate?: SeoGate;
  /** Another path that holds the real page; this route's canonical points there. */
  canonicalPath?: string;
  /** Static page whose text is rendered into HTML at build time, in builds where the route exists. */
  prerender?: boolean;
  /** Listed in sitemap.xml (public, canonical pages only). */
  includeInSitemap?: boolean;
  /**
   * The page's own link-preview image (1200×630 PNG or JPEG under public/), in place of the site's. Pages without one keep the
   * site image from index.html. Research pages get theirs as Ryan picks them (CIV-1167).
   */
  shareImage?: { path: string; alt: string };
}

/** Every research page gets its own static file at build time, so a shared link shows its own preview (CIV-1167). */
export const RESEARCH_PATH_PREFIX = RESEARCH_PATH;

/** CIV-4655 (Editorial, 2026-12-08, CIV-4304 rule): Atlas maps schedules, so the description says "scheduled to run", not "actually run". index.html carries the same words. */
export const HOME_DESCRIPTION =
  'See how often transit routes are scheduled to run. Atlas maps frequency by agency, day and time of day, from the schedules agencies publish.';

export const SEO_ROUTES: readonly SeoRoute[] = [
  {
    path: HOME_PATH,
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    indexable: true,
    includeInSitemap: true,
  },
  {
    path: FREQUENCY_PATH,
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    indexable: true,
    canonicalPath: HOME_PATH,
  },
  {
    path: ABOUT_PATH,
    title: tabTitle(PAGE_NAMES.aboutPage, 'Frequency Maps for Planners'),
    description: `${ATLAS_MAP_CLAUSE}, for planners and researchers.`,
    indexable: true,
    prerender: true,
    includeInSitemap: true,
  },
  {
    path: DOCS_PATH,
    title: tabTitle(PAGE_NAMES.docs, 'Data, Frequency and Methods'),
    description:
      'How Atlas turns published schedules into frequency maps: its data, how frequency is measured, how service is classified and how errors are corrected.',
    indexable: true,
    prerender: true,
    includeInSitemap: true,
  },
  {
    // CIV-1320: title and description are the page's own words. Local only (CIV-1704): not indexed or in the sitemap.
    path: PLANNERS_PATH,
    title: tabTitle(PAGE_NAMES.planners),
    description: 'Atlas shows how often transit is scheduled to run, across every agency in a region, on one map.',
    indexable: false,
    gate: 'planners',
    prerender: true,
  },
  {
    // CIV-1709: the hero's own words. Local only, like the planners page: not indexed or in the sitemap.
    path: RESEARCHERS_PATH,
    title: tabTitle(PAGE_NAMES.researchers),
    description: ATLAS_MAP_SUMMARY,
    indexable: false,
    gate: 'researchers',
    prerender: true,
  },
  {
    path: PRIVACY_PATH,
    title: tabTitle(PAGE_NAMES.privacy),
    description: 'What Atlas collects, how analytics and location are handled, and how to ask for your information to be removed.',
    indexable: true,
    prerender: true,
    includeInSitemap: true,
  },
  {
    path: TERMS_PATH,
    title: tabTitle(PAGE_NAMES.terms),
    description: 'The terms for using Atlas, including what its scheduled-service data can and cannot be relied on for.',
    indexable: true,
    prerender: true,
    includeInSitemap: true,
  },
  {
    path: HISTORY_PATH,
    // CIV-4690 (one name per page, Ryan 2026-11-15): the tab says History, as its button and tag do (FEATURE_NAMES).
    title: tabTitle(FEATURE_NAMES.history),
    description: 'See how scheduled transit service changed over time, using dated snapshots of agency schedules.',
    indexable: false,
    gate: 'history',
  },
  {
    // Compare's own address: the frequency map split in two, so it keeps the map's title and points at the map.
    path: COMPARE_PATH,
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    indexable: false,
    canonicalPath: HOME_PATH,
  },
  {
    path: LIVE_PATH,
    title: tabTitle(titleCase(LIVE_MAP_TITLE)),
    description: 'Compare live vehicle positions with scheduled service on the Atlas map.',
    indexable: false,
    gate: 'live',
  },
  {
    path: OVERNIGHT_STORY.path,
    title: OVERNIGHT_STORY.tabTitle,
    description: OVERNIGHT_STORY.description,
    indexable: false,
    gate: 'researchApps',
    // Ryan's pick 1 (CIV-1167), rendered from public/assets/research/share/night-light.svg.
    shareImage: { path: '/assets/research/share/night.png', alt: OVERNIGHT_STORY.shareImageAlt! },
  },
  {
    path: RESEARCH_PATH,
    title: tabTitle(PAGE_NAMES.research),
    description: 'Research tools that show the service patterns the everyday frequency map cannot show on its own.',
    indexable: false,
    gate: 'researchApps',
    prerender: true,
  },
  {
    path: FEATURE_ROUTES.bustangConnections,
    title: tabTitle('Bustang Connections'),
    description: 'How long until a local route’s next departure after each Bustang arrival.',
    indexable: false,
    gate: 'researchApps',
  },
  {
    path: FREE_CHILD_FARES_STORY.path,
    title: FREE_CHILD_FARES_STORY.tabTitle,
    description: FREE_CHILD_FARES_STORY.description,
    // Ryan's yes (CIV-1629 follow-up, 2026-11-15): its card picture, rendered from free-child-fares-light.svg with Inter.
    shareImage: { path: '/assets/research/share/free-child-fares.png', alt: FREE_CHILD_FARES_STORY.shareImageAlt! },
    indexable: false,
    gate: 'researchApps',
    prerender: true,
  },
  {
    path: FALLOFF_STORY.path,
    title: FALLOFF_STORY.tabTitle!,
    description: FALLOFF_STORY.description!,
    indexable: false,
    gate: 'researchApps',
  },
  {
    path: FEATURE_ROUTES.frequentService.map,
    // CIV-4778: the view's one name (FREQUENT_SERVICE_TITLE), as its key and the story's card say it.
    title: tabTitle(titleCase(FREQUENT_SERVICE_TITLE)),
    description: 'Routes that meet Atlas consistent-frequency thresholds, mapped across agencies.',
    indexable: false,
    gate: 'researchApps',
  },
  {
    path: FREQUENT_SERVICE_STORY.path,
    title: FREQUENT_SERVICE_STORY.tabTitle,
    description: FREQUENT_SERVICE_STORY.description,
    indexable: false,
    gate: 'researchApps',
    // Ryan's pick B4 (CIV-1167): bus 1303 at a real TTC shelter. Photo credits: public/assets/research/share/CREDITS.md.
    shareImage: { path: '/assets/research/share/frequent-light.png', alt: FREQUENT_SERVICE_STORY.shareImageAlt! },
  },
  {
    path: CHANGELOG_PATH,
    title: tabTitle(PAGE_NAMES.whatsNew),
    description: 'What’s changed in Atlas.',
    indexable: false,
  },
];

/** Routes the router knows but that are never reachable by URL (they redirect to the map). */
export const UNREACHABLE_APP_PATHS: readonly string[] = [FARES_APP_PATH];

/** The title's build tag: "[Preview] " on preview, otherwise the mode word in brackets ("[Beta] ", "[Internal] "), none on public. */
export function seoTitlePrefix(mode: SeoMode): string {
  if (mode === 'preview') return '[Preview] ';
  const word = siteModeLabel(mode);
  return word ? `[${word}] ` : '';
}

/** A built page's head: title (with the build tag), description, canonical URL, noindex and the path it matched. */
export interface PageSeo { title: string; description: string; canonicalUrl: string; noindex: boolean; matchedPath: string }

/**
 * CIV-3678: the one resolver for agency, agency index, area and region pages' heads. The page gives its own title,
 * description and path; the build tag, canonical origin and noindex are the same for every page.
 */
export function resolvePageSeo(ctx: { mode: SeoMode; origin?: string }, page: { title: string; description: string; path: string }): PageSeo {
  const origin = (ctx.origin ?? SITE_URL).replace(/\/$/, '');
  return {
    title: `${seoTitlePrefix(ctx.mode)}${page.title}`,
    description: page.description,
    canonicalUrl: `${origin}${page.path}`,
    noindex: ctx.mode !== 'public',
    matchedPath: page.path,
  };
}

export interface SeoContext {
  mode: SeoMode;
  flags: SeoFlags;
  /** Origin used for canonical and og:url. Defaults to the production site. */
  origin?: string;
}

export interface ResolvedSeo {
  title: string;
  description: string;
  canonicalUrl: string;
  noindex: boolean;
  /** The route that actually answered; '/' when the path is unknown or not in this build. */
  matchedPath: string;
  /** The route's own link-preview image, as an absolute URL; absent keeps the site image. */
  image?: { url: string; alt: string };
}

export function normalizePath(pathname: string): string {
  const withoutTrailing = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return withoutTrailing || HOME_PATH;
}

export function findSeoRoute(pathname: string): SeoRoute | undefined {
  const path = normalizePath(pathname);
  return SEO_ROUTES.find(r => r.path === path);
}

/** True when this build actually serves the route's own page (not the map fallback). */
export function routeExistsInBuild(route: SeoRoute, flags: SeoFlags): boolean {
  return !route.gate || flags[route.gate] === true;
}

export function resolveSeo(pathname: string, ctx: SeoContext): ResolvedSeo {
  const origin = (ctx.origin ?? SITE_URL).replace(/\/$/, '');
  const found = findSeoRoute(pathname);
  const route = found && routeExistsInBuild(found, ctx.flags) ? found : SEO_ROUTES[0];
  const publicBuild = ctx.mode === 'public';
  const prefix = seoTitlePrefix(ctx.mode);
  const canonicalPath = route.canonicalPath ?? route.path;
  return {
    title: `${prefix}${route.title}`,
    description: route.description,
    canonicalUrl: `${origin}${canonicalPath === HOME_PATH ? HOME_PATH : canonicalPath}`,
    // Beta, preview and dev builds are staging copies: never indexed, on any route.
    noindex: !publicBuild || !route.indexable,
    matchedPath: route.path,
    // Always the production host: a preview bot must be able to fetch it, and deployment URLs can be protected.
    ...(route.shareImage ? { image: { url: `${SITE_URL}${route.shareImage.path}`, alt: route.shareImage.alt } } : {}),
  };
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** og:image:type from the file name, so a JPEG is never announced as a PNG. */
export function imageMimeType(path: string): string {
  return /\.jpe?g$/i.test(path) ? 'image/jpeg' : /\.webp$/i.test(path) ? 'image/webp' : 'image/png';
}

/** The head tags a route owns, as HTML (used at build time). Mirrors applySeoToDocument. */
export function renderSeoTags(seo: ResolvedSeo): string {
  const t = escapeAttr(seo.title);
  const d = escapeAttr(seo.description);
  const u = escapeAttr(seo.canonicalUrl);
  const lines = [
    `<title>${escapeAttr(seo.title)}</title>`,
    `<meta name="description" content="${d}" />`,
    `<link rel="canonical" href="${u}" />`,
    `<meta property="og:title" content="${t}" />`,
    `<meta property="og:description" content="${d}" />`,
    `<meta property="og:url" content="${u}" />`,
    `<meta name="twitter:title" content="${t}" />`,
    `<meta name="twitter:description" content="${d}" />`,
  ];
  if (seo.image) {
    const img = escapeAttr(seo.image.url);
    lines.push(
      `<meta property="og:image" content="${img}" />`,
      '<meta property="og:image:width" content="1200" />',
      '<meta property="og:image:height" content="630" />',
      `<meta property="og:image:type" content="${imageMimeType(seo.image.url)}" />`,
      `<meta property="og:image:alt" content="${escapeAttr(seo.image.alt)}" />`,
      `<meta name="twitter:image" content="${img}" />`,
    );
  }
  if (seo.noindex) lines.push('<meta name="robots" content="noindex" />');
  return lines.map(l => `  ${l}`).join('\n');
}

const OWNED_TAG_PATTERNS: RegExp[] = [
  /[ \t]*<title>[\s\S]*?<\/title>[ \t]*\n?/i,
  /[ \t]*<meta\s+name="description"[\s\S]*?\/>[ \t]*\n?/i,
  /[ \t]*<link\s+rel="canonical"[\s\S]*?\/>[ \t]*\n?/i,
  /[ \t]*<meta\s+property="og:(?:title|description|url)"[\s\S]*?\/>[ \t]*\n?/gi,
  /[ \t]*<meta\s+name="twitter:(?:title|description)"[\s\S]*?\/>[ \t]*\n?/gi,
  /[ \t]*<meta\s+name="robots"[\s\S]*?\/>[ \t]*\n?/gi,
];

/** The site image's tags, swapped out only when a route has its own image. */
const IMAGE_TAG_PATTERNS: RegExp[] = [
  /[ \t]*<meta\s+property="og:image(?::[a-z]+)?"[\s\S]*?\/>[ \t]*\n?/gi,
  /[ \t]*<meta\s+name="twitter:image"[\s\S]*?\/>[ \t]*\n?/gi,
];

/** Swap a page's own head tags for a route's, leaving everything else in index.html alone. */
export function applySeoToHtml(html: string, seo: ResolvedSeo): string {
  let out = html;
  for (const pattern of seo.image ? [...OWNED_TAG_PATTERNS, ...IMAGE_TAG_PATTERNS] : OWNED_TAG_PATTERNS) out = out.replace(pattern, '');
  return out.replace('</head>', `${renderSeoTags(seo)}\n</head>`);
}

/** Put prerendered markup inside the app root. */
export function injectRootHtml(html: string, markup: string): string {
  if (!html.includes('<div id="root"></div>')) throw new Error('index.html has no empty #root to fill');
  return html.replace('<div id="root"></div>', () => `<div id="root">${markup}</div>`);
}

/** Research pages with no prerendered text in this build: each still gets its own file, for its link preview (CIV-1167). */
export function researchPreviewRoutes(flags: SeoFlags): SeoRoute[] {
  return shellRoutes(flags).filter(r => r.path === RESEARCH_PATH_PREFIX || r.path.startsWith(`${RESEARCH_PATH_PREFIX}/`));
}

/**
 * #1521: the app pages served from their own file (the app shell with the page's own title, description, robots and
 * canonical), so a crawler without JS reads that page's tags, never the map's. Only pages this build has: where a
 * page is off (History, Live and the research pages on the public site), no file is written and the address is a real
 * 404. The map's own addresses (/ and its aliases, which point their canonical at /) stay on app.html.
 */
export function shellRoutes(flags: SeoFlags): SeoRoute[] {
  const prerendered = new Set(prerenderRoutes(flags).map(r => r.path));
  return SEO_ROUTES.filter(r => r.path !== HOME_PATH && !r.canonicalPath && !prerendered.has(r.path) && routeExistsInBuild(r, flags));
}

/** Pages whose text is rendered into static HTML in this build. */
export function prerenderRoutes(flags: SeoFlags): SeoRoute[] {
  return SEO_ROUTES.filter(r => r.prerender && routeExistsInBuild(r, flags));
}

export function sitemapRoutes(): SeoRoute[] {
  return SEO_ROUTES.filter(r => r.indexable && r.includeInSitemap);
}

/** A sitemap URL, with its last change date (YYYY-MM-DD) where the page states one. */
export interface SitemapEntry { loc: string; lastmod?: string | null }

/** #1521: the date a page's JSON-LD says its data last changed (its Dataset's dateModified), for the sitemap. */
export function jsonLdDateModified(ld: object): string | null {
  for (const node of ((ld as { '@graph'?: Array<{ dateModified?: string }> })['@graph'] ?? [])) if (node?.dateModified) return node.dateModified;
  return null;
}

/** `extraUrls` are absolute URLs added by a build whose flags enable more pages (agency pages). */
export function buildSitemapXml(extraUrls: readonly (string | SitemapEntry)[] = []): string {
  const urls = [...sitemapRoutes().map(r => `${SITE_URL}${r.path === HOME_PATH ? HOME_PATH : r.path}`), ...extraUrls]
    .map(u => (typeof u === 'string' ? { loc: u } : u))
    // #1521: lastmod from the same date the page's own markup gives (dateModified), never a build date.
    .map(({ loc, lastmod }) => `  <url>\n    <loc>${loc}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}\n  </url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** Every path the router can answer, with and without a trailing slash, for vercel.json. */
/** Agency pages are prerendered per slug; vercel.json serves each from its own file (404 if absent). */
export const AGENCY_ROUTE_SOURCES: readonly string[] = [`${AGENCY_PATH_PREFIX}:slug`, `${AGENCY_PATH_PREFIX}:slug/`];
/** Same for metro area pages (/area/<slug>). */
export const AREA_ROUTE_SOURCES: readonly string[] = [`${AREA_PATH_PREFIX}:slug`, `${AREA_PATH_PREFIX}:slug/`];
/** Same for state and province pages (/region/<slug>, CIV-976). */
export const REGION_ROUTE_SOURCES: readonly string[] = [`${REGION_PATH_PREFIX}:slug`, `${REGION_PATH_PREFIX}:slug/`];
/**
 * CIV-4895 (Ryan picked 1, 2026-12-09: "Live becomes one pattern"): the published Live report pages, one pattern per
 * depth. Each goes to its own prerendered file, so a Live address with no published page still gets a real 404.
 */
export const LIVE_ROUTE_SOURCES: readonly string[] = [`${LIVE_PATH}/:agency`, `${LIVE_PATH}/:agency/`, `${LIVE_PATH}/:agency/:route`, `${LIVE_PATH}/:agency/:route/`];

export function knownRouteSources(): string[] {
  // The unreachable app paths (Fares) redirect on the server now (vercel.json, CIV-4895), so the app is never sent them.
  const paths = SEO_ROUTES.map(r => r.path).filter(p => p !== HOME_PATH);
  return [HOME_PATH, ...paths.flatMap(p => [p, `${p}/`])];
}
