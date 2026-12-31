/**
 * Post-build step: writes dist/<route>/index.html for the static pages, with the page's real
 * text inside #root and its own title, canonical and robots tags. The app still mounts over it.
 * Run after `vite build` and `vite build --ssr src/prerender.tsx --outDir .prerender`.
 */
import '../shared/count-reads.mjs';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { applySeoToHtml, buildOrigin, buildSitemapXml, injectRootHtml, jsonLdDateModified, type SitemapEntry, prerenderRoutes, resolveSeo, shellRoutes } from '../shared/seo';
import { AGENCY_DATA_SCRIPT_ID, agencyPageData, agencyPageJsonLd, areaPageStatus, resolveAgencySeo } from '../shared/agencyPages';
import { parentAgencyPageData, parentHome, parentMembers, parentsWithMembers } from '../shared/parentAgencies';
import { AGENCY_INDEX_DATA_SCRIPT_ID, AGENCY_INDEX_PATH, buildAgencyIndexData, resolveAgencyIndexSeo } from '../shared/agencyIndex';
import { AREA_DATA_SCRIPT_ID, areaPageJsonLd, buildAreaPageData, resolveAreaSeo } from '../shared/areaPages';
import { areaPagePath, type AreaConfig } from '../shared/areas';
import { areaShareImageSeo } from '../shared/sharePreview';
import { REGION_DATA_SCRIPT_ID, buildRegionPageData, regionPageJsonLd, regionPages, resolveRegionSeo } from '../shared/regionPages';
import { regionPagePath, LIVE_PATH } from '../shared/pagePaths';
import { AGENCY_PAGE_DATA, agencyPageSummaries } from '../shared/agencyPagesData';
import { withMayHaveNewerFile } from './build/mayHaveNewerFile';
import { liveReportPaths } from '../shared/liveReportPaths';
import { liveLinkPreview } from '../shared/liveLinkPreview';
import { DEFAULT_R2_PUBLIC_URL } from '../shared/config';

const dist = resolve('dist');
const mod = await import(pathToFileURL(resolve('.prerender/prerender.js')).href);
const shell = readFileSync(join(dist, 'index.html'), 'utf8');
// Staging builds are never canonical to production; describe the host they are served from.
const origin = buildOrigin(mod.BUILD_MODE, process.env.VERCEL_URL);

/** A <script> tag carrying JSON, with "<" escaped so the data can never close the tag. */
const jsonScript = (attrs: string, data: unknown) => `<script ${attrs}>${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;

/** Write one prerendered page: the shell with its SEO tags, its HTML in #root, its JSON-LD in the head and its data before </body>. */
function writePage(path: string, seo: Parameters<typeof applySeoToHtml>[1], rootHtml: string, data: { id: string; value: unknown }, jsonLd?: object) {
  let html = injectRootHtml(applySeoToHtml(shell, seo), rootHtml);
  if (jsonLd) html = html.replace('</head>', () => `  ${jsonScript('type="application/ld+json"', jsonLd)}\n</head>`);
  html = html.replace('</body>', () => `${jsonScript(`type="application/json" id="${data.id}"`, data.value)}\n</body>`);
  const file = join(dist, path, 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

for (const route of prerenderRoutes(mod.BUILD_FLAGS)) {
  if (!mod.PRERENDER_PATHS.includes(route.path)) throw new Error(`${route.path} is in the route table but has no prerender page`);
  const seo = resolveSeo(route.path, { mode: mod.BUILD_MODE, flags: mod.BUILD_FLAGS, origin });
  const html = injectRootHtml(applySeoToHtml(shell, seo), mod.renderPage(route.path));
  const file = join(dist, route.path, 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  console.log(`Prerendered ${route.path}`);
}

// App pages without prerendered text (CIV-1167, #1521): the shell with the page's own title, description, robots and share
// image, so a pasted link previews that page and a crawler never reads the map's tags there. The app mounts over it.
// Only pages this build has get a file; vercel.json serves each from its own file, so a page that is off is a real 404.
for (const route of shellRoutes(mod.BUILD_FLAGS)) {
  const seo = resolveSeo(route.path, { mode: mod.BUILD_MODE, flags: mod.BUILD_FLAGS, origin });
  const file = join(dist, route.path, 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, applySeoToHtml(shell, seo));
  console.log(`Link preview ${route.path}`);
}

// Agency pages, in every build. They read the committed summary file, never R2, so an
// unreachable R2 cannot fail the build. An empty or missing summary skips them, loudly.
const agencies = withMayHaveNewerFile(agencyPageSummaries());
if (agencies.length === 0) {
  console.warn('\n!!! AGENCY PAGES SKIPPED: shared/data/agency-pages.json has no agencies. Run scripts/build/build-agency-page-summaries.ts. !!!\n');
} else {
  const urls: Array<string | SitemapEntry> = [];
  // Metro areas (config/areas): pages only for areas flagged page: true. An agency links to its area.
  const areas = readdirSync('config/areas').filter(f => f.endsWith('.json') && !f.startsWith('_'))
    .map(f => JSON.parse(readFileSync(join('config/areas', f), 'utf8')) as AreaConfig).filter(a => a.page);
  const areaOf = new Map<string, { slug: string; name: string; bbox: AreaConfig['bbox'] }>();
  for (const area of areas) for (const slug of area.agencies) areaOf.set(slug, { slug: area.slug, name: area.name, bbox: area.bbox });
  const bySlug = new Map(agencies.map(x => [x.slug, x]));
  const areaMembers = new Map<string, typeof agencies>();
  for (const area of areas) {
    const members = area.agencies.map(s => bySlug.get(s)).filter((x): x is (typeof agencies)[number] => !!x);
    for (const m of members) areaMembers.set(m.slug, members);
  }
  // #1291: no two agency pages share a search title; the build fails if a new agency would.
  const titlePaths = new Map<string, string>();
  const claimTitle = (title: string, path: string) => {
    const other = titlePaths.get(title);
    if (other) throw new Error(`Agency pages ${other} and ${path} share the title "${title}" (#1291): give one a name qualifier in its config.`);
    titlePaths.set(title, path);
  };
  for (const a of agencies) {
    const data = agencyPageData(a, agencies, AGENCY_PAGE_DATA.generatedAt, areaOf.get(a.slug), areaMembers.get(a.slug));
    const seo = { ...resolveAgencySeo(a, { mode: mod.BUILD_MODE, origin, intro: data.intro, description: data.description, path: data.path, pageTitle: data.pageTitle }), ...areaShareImageSeo(areaOf.get(a.slug)?.slug) };
    const ld = agencyPageJsonLd(a, seo.canonicalUrl, origin, data.area, data.intro, data.regionPage);
    writePage(data.path, seo, mod.renderAgencyPage(data), { id: AGENCY_DATA_SCRIPT_ID, value: data }, ld);
    claimTitle(seo.title, data.path);
    urls.push({ loc: seo.canonicalUrl, lastmod: jsonLdDateModified(ld) });
  }
  // CIV-1277: one page per parent agency, adding up its members, at its own slug.
  for (const parent of parentsWithMembers(agencies)) {
    const home = parentHome(parent, parentMembers(parent, agencies))!;
    const data = parentAgencyPageData(parent, agencies, AGENCY_PAGE_DATA.generatedAt, areaOf.get(home.slug), areaMembers.get(home.slug))!;
    const seo = { ...resolveAgencySeo(data.agency, { mode: mod.BUILD_MODE, origin, intro: data.intro, description: data.description, path: data.path, pageTitle: data.pageTitle }), ...areaShareImageSeo(areaOf.get(home.slug)?.slug) };
    const ld = agencyPageJsonLd(data.agency, seo.canonicalUrl, origin, data.area, data.intro, data.regionPage);
    writePage(data.path, seo, mod.renderAgencyPage(data), { id: AGENCY_DATA_SCRIPT_ID, value: data }, ld);
    claimTitle(seo.title, data.path);
    urls.push({ loc: seo.canonicalUrl, lastmod: jsonLdDateModified(ld) });
  }
  // An area needs two agencies for a page (areaPageStatus); vercel.json redirects a one-agency area to that agency.
  const { pages: areaPages } = areaPageStatus(agencies, areas);
  for (const area of areas) {
    if (!areaPages.has(area.slug)) continue;
    const data = buildAreaPageData(area, bySlug, AGENCY_PAGE_DATA.generatedAt);
    // CIV-1175: area pages show their city's map picture, and agency pages (above) their area's.
    const seo = { ...resolveAreaSeo(data, { mode: mod.BUILD_MODE, origin }), ...areaShareImageSeo(area.slug) };
    const ld = areaPageJsonLd(data, seo.canonicalUrl, origin);
    writePage(areaPagePath(area.slug), seo, mod.renderAreaPage(data), { id: AREA_DATA_SCRIPT_ID, value: data }, ld);
    urls.push({ loc: seo.canonicalUrl, lastmod: jsonLdDateModified(ld) });
  }
  // State and province pages (CIV-976): one per place with a listed agency, the same as the agency intros' place links.
  const regions = regionPages(agencies);
  for (const region of regions) {
    const data = buildRegionPageData(region, agencies, AGENCY_PAGE_DATA.generatedAt);
    const seo = resolveRegionSeo(data, { mode: mod.BUILD_MODE, origin });
    const ld = regionPageJsonLd(data, seo.canonicalUrl, origin);
    writePage(regionPagePath(region.name), seo, mod.renderRegionPage(data), { id: REGION_DATA_SCRIPT_ID, value: data }, ld);
    urls.push({ loc: seo.canonicalUrl, lastmod: jsonLdDateModified(ld) });
  }
  // The index of every agency and area page, built from the same data (so new agencies and areas appear on their own).
  {
    const data = buildAgencyIndexData(agencies, areas, AGENCY_PAGE_DATA.generatedAt);
    const seo = resolveAgencyIndexSeo(data, { mode: mod.BUILD_MODE, origin });
    writePage(AGENCY_INDEX_PATH, seo, mod.renderAgencyIndex(data), { id: AGENCY_INDEX_DATA_SCRIPT_ID, value: data });
    urls.push(seo.canonicalUrl);
  }
  // The committed public/sitemap.xml stays public-only; this build's copy also lists agency and area pages.
  writeFileSync(join(dist, 'sitemap.xml'), buildSitemapXml(urls));
  console.log(`Prerendered ${agencies.length} agency pages, ${parentsWithMembers(agencies).length} parent agency pages, ${areaPages.size} area pages and ${regions.length} state and province pages (data release ${AGENCY_PAGE_DATA.releaseId}); sitemap.xml updated`);
}

// Live report pages (builds with the Live reports switch on): one static page per published report, so a pasted
// link shows the route and its late share. Crawlers do not run JS; the app mounts over the page as usual. The figures
// come from the published agency summary on R2; if it cannot be read, the pages get the title alone.
// CIV-4014: PRERENDER_SKIP_LIVE_SUMMARY=1 (CI's beta-flag check build, which never ships) skips that read: Cloudflare's
// Bot Fight Mode challenges GitHub runners on the data bucket, so the read only ever failed there.
if (mod.BUILD_LIVE_REPORTS) {
  const skipSummary = process.env.PRERENDER_SKIP_LIVE_SUMMARY === '1';
  const paths = liveReportPaths().filter(p => !p.endsWith('/'));
  const agencies = [...new Set(paths.map(p => p.split('/')[3]))];
  for (const agency of agencies) {
    const summary = skipSummary ? null : await fetch(`${DEFAULT_R2_PUBLIC_URL}/atlas/live/${agency}/agency.json`, { signal: AbortSignal.timeout(15000) })
      .then(r => (r.ok ? r.json() : null)).then(d => d?.summary ?? null).catch(() => null);
    if (!summary && !skipSummary) console.warn(`!!! Live link previews for ${agency}: no published summary; pages get the title only.`);
    // CIV-6170: a shell for every route the published summary ranks or holds, not only the checked streetcars'.
    const extra = summary?.routes ? [...summary.routes.map((r: { route: string }) => r.route), ...(summary.held ?? []).map((h: { route: string }) => h.route)] : [];
    for (const path of [...new Set([...paths.filter(p => p.split('/')[3] === agency), ...extra.map(r => `${LIVE_PATH}/${agency}/${r}`)])]) {
      const route = path.split('/')[4] ?? null;
      const preview = liveLinkPreview(mod.liveAgencyShortName(agencyPageSummaries().find(a => a.slug === agency), agency), route, summary);
      const seo = { title: preview.title, description: preview.description, canonicalUrl: `${origin}${path}`, noindex: true, matchedPath: path };
      const file = join(dist, path, 'index.html');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, applySeoToHtml(shell, seo));
    }
  }
  console.log(`Prerendered ${paths.length} Live report link previews`);
}

// #1522: the home page's text in its own served HTML (written last, so every page above copied the empty shell). On Vercel
// this file becomes app.html (scripts/vercel-root-shell.mjs), which "/" and the map's other addresses serve.
writeFileSync(join(dist, 'index.html'), injectRootHtml(applySeoToHtml(shell, resolveSeo('/', { mode: mod.BUILD_MODE, flags: mod.BUILD_FLAGS, origin })), mod.renderHome()));
console.log('Prerendered / (home page text)');
