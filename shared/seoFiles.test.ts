import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AGENCY_ROUTE_SOURCES, AREA_ROUTE_SOURCES, LIVE_ROUTE_SOURCES, REGION_ROUTE_SOURCES, SEO_ROUTES, SITE_URL, buildSitemapXml, knownRouteSources, sitemapRoutes } from './seo';
import { liveReportPaths } from './liveReportPaths';
import { AGENCY_PATH_PREFIX, CORRIDORS_APP_PATH, DOCS_OLD_PATH, DOCS_PATH, FARES_APP_PATH, HOME_PATH, INTERNAL_PATH, NIGHT_APP_PATH, OLD_AGENCY_PATH_PREFIX, STUDIO_PATH, STUDIO_SCHEDULE_TYPO_PATH, STUDIO_SCHEDULES_PATH } from './rules/paths';

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
  rewrites: { source: string; destination: string }[];
  redirects: { source: string; destination: string; permanent?: boolean; statusCode?: number }[];
};

describe('old addresses still land, permanently (CIV-4895)', () => {
  const permanentTo = (source: string) => {
    const r = vercel.redirects.find(x => x.source === source);
    return r && (r.permanent === true || r.statusCode === 301 || r.statusCode === 308) ? r.destination : undefined;
  };
  it('sends /agency/<slug> to /agencies/<slug>, with or without the slash', () => {
    for (const source of [`${OLD_AGENCY_PATH_PREFIX}:slug`, `${OLD_AGENCY_PATH_PREFIX}:slug/`]) expect(permanentTo(source), source).toBe(`${AGENCY_PATH_PREFIX}:slug`);
    expect(AGENCY_PATH_PREFIX).toBe('/agencies/');
  });
  it('sends every retired page to a live one on the server', () => {
    for (const [old, now] of [[CORRIDORS_APP_PATH, HOME_PATH], [FARES_APP_PATH, HOME_PATH], [STUDIO_SCHEDULE_TYPO_PATH, STUDIO_SCHEDULES_PATH], [DOCS_OLD_PATH, DOCS_PATH], [NIGHT_APP_PATH, HOME_PATH]] as const) {
      for (const source of [old, `${old}/`]) expect(permanentTo(source), source).toBe(now);
    }
  });
  it('points no redirect at an old agency address, so none takes two hops', () => {
    expect(vercel.redirects.filter(r => r.destination.startsWith(OLD_AGENCY_PATH_PREFIX))).toEqual([]);
  });
});

describe('sitemap.xml', () => {
  it('is not stale: matches what the generator writes (run `npm run build:sitemap`)', () => {
    expect(readFileSync('public/sitemap.xml', 'utf8')).toBe(buildSitemapXml());
  });

  it('lists only public, indexable, canonical pages', () => {
    const xml = readFileSync('public/sitemap.xml', 'utf8');
    for (const r of SEO_ROUTES) {
      const listed = xml.includes(`<loc>${SITE_URL}${r.path}</loc>`) || (r.path === '/' && xml.includes(`<loc>${SITE_URL}/</loc>`));
      expect(listed, r.path).toBe(r.indexable && !r.canonicalPath);
    }
    expect(sitemapRoutes().every(r => !r.gate)).toBe(true);
  });
});

describe('robots.txt', () => {
  it('allows crawling and points at the sitemap', () => {
    const robots = readFileSync('public/robots.txt', 'utf8');
    expect(robots).toMatch(/^User-agent: \*$/m);
    expect(robots).toMatch(/^Allow: \/$/m);
    expect(robots).not.toMatch(/^Disallow: \/\s*$/m);
    expect(robots).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
    // CIV-4895: internal pages stay out of search, besides their code switches.
    for (const path of [INTERNAL_PATH, STUDIO_PATH]) expect(robots).toMatch(new RegExp(`^Disallow: ${path}$`, 'm'));
  });
});

describe('vercel.json routing', () => {
  const sources = vercel.rewrites.map(r => r.source);

  it('sends every known app route to the app, and nothing broader', () => {
    for (const route of knownRouteSources()) expect(sources, route).toContain(route);
    // No catch-all: an unknown path must fall through to a real 404.
    for (const s of sources) {
      const patterned = s.includes('(') || s.includes('*') || s.includes(':');
      expect(patterned, `${s} is a pattern`).toBe(s.startsWith('/beta-data/') || AGENCY_ROUTE_SOURCES.includes(s) || LIVE_ROUTE_SOURCES.includes(s) || AREA_ROUTE_SOURCES.includes(s) || REGION_ROUTE_SOURCES.includes(s));
    }
  });

  it('serves each agency page from its own prerendered file, so public builds (no files) return 404', () => {
    for (const source of AGENCY_ROUTE_SOURCES) {
      expect(vercel.rewrites.find(r => r.source === source)?.destination).toBe('/agencies/:slug/index.html');
    }
    for (const source of AREA_ROUTE_SOURCES) {
      expect(vercel.rewrites.find(r => r.source === source)?.destination).toBe('/area/:slug/index.html');
    }
    for (const source of REGION_ROUTE_SOURCES) {
      expect(vercel.rewrites.find(r => r.source === source)?.destination).toBe('/region/:slug/index.html');
    }
  });

  it('sends each published Live report page to its own prerendered file through one pattern, so other /apps/live paths stay 404', () => {
    for (const source of LIVE_ROUTE_SOURCES) {
      expect(vercel.rewrites.find(r => r.source === source)?.destination, source).toBe(`${source.replace(/\/$/, '')}/index.html`);
    }
    // Every published page matches one of the patterns (one or two parts after /apps/live/).
    for (const path of liveReportPaths()) expect(path, path).toMatch(/^\/apps\/live\/[^/]+(\/[^/]+)?\/?$/);
    // No hand-written Live entries remain beside the patterns.
    expect(vercel.rewrites.filter(r => r.source.startsWith('/apps/live/') && r.source !== '/apps/live/' && !LIVE_ROUTE_SOURCES.includes(r.source))).toEqual([]);
  });

  it('serves the agency index from its own prerendered file', () => {
    for (const source of ['/agencies', '/agencies/']) {
      expect(vercel.rewrites.find(r => r.source === source)?.destination).toBe('/agencies/index.html');
    }
  });

  it('serves the prerendered pages from their own file', () => {
    for (const path of ['/about', '/about/docs', '/planners', '/researchers', '/privacy', '/terms']) {
      expect(vercel.rewrites.find(r => r.source === path)?.destination).toBe(`${path}/index.html`);
    }
  });

  it('serves each research page from its own file, which every build writes (CIV-1167 link previews)', () => {
    for (const r of SEO_ROUTES.filter(r => r.path === '/research' || r.path.startsWith('/research/'))) {
      for (const source of [r.path, `${r.path}/`]) expect(vercel.rewrites.find(x => x.source === source)?.destination, source).toBe(`${r.path}/index.html`);
    }
  });

  it('has a 404 page and keeps robots.txt and sitemap.xml out of the rewrites', () => {
    expect(existsSync('public/404.html')).toBe(true);
    expect(sources).not.toContain('/robots.txt');
    expect(sources).not.toContain('/sitemap.xml');
  });
});

describe('#1521 SEO fixes', () => {
  const full = JSON.parse(readFileSync('vercel.json', 'utf8')) as { redirects: Array<{ source: string; destination: string; statusCode?: number }>; rewrites: Array<{ source: string }>; headers: Array<{ has?: Array<{ value: string }>; headers: Array<{ key: string; value: string }> }> };
  // CIV-5332 (#1665): the research stories are local-only, so deployed sites send /apps/night home, as the other retired apps.
  it('/docs and /apps/night are server 301s, not the app with a 200', () => {
    for (const [from, to] of [['/docs', '/about/docs'], ['/apps/night', '/']]) {
      for (const source of [from, `${from}/`]) {
        expect(full.redirects.find(r => r.source === source), source).toMatchObject({ destination: to, statusCode: 301 });
        expect(full.rewrites.some(r => r.source === source), source).toBe(false);
      }
    }
  });
  it('the preview site gets the noindex header', () => {
    const noindex = full.headers.find(h => h.headers.some(x => x.key === 'X-Robots-Tag'))!;
    expect(new RegExp(`^${noindex.has![0].value}$`).test('preview.transitatlas.fyi')).toBe(true);
    expect(new RegExp(`^${noindex.has![0].value}$`).test('www.transitatlas.fyi')).toBe(false);
  });
  it("each build's canonicals use its own site's address, never a vercel.app one", async () => {
    const { buildOrigin } = await import('./seo');
    expect(buildOrigin('public', 'atlas-abc.vercel.app')).toBe(SITE_URL);
    expect(buildOrigin('preview', 'atlas-abc.vercel.app')).toBe('https://preview.transitatlas.fyi');
    expect(buildOrigin('beta', 'atlas-abc.vercel.app')).toBe('https://beta.transitatlas.fyi');
  });
  it('the sitemap gives a lastmod from the page\'s own dateModified', async () => {
    const { jsonLdDateModified } = await import('./seo');
    const ld = { '@graph': [{ '@type': 'BreadcrumbList' }, { '@type': 'Dataset', dateModified: '2026-11-09' }] };
    expect(jsonLdDateModified(ld)).toBe('2026-11-09');
    expect(buildSitemapXml([{ loc: `${SITE_URL}/agencies/ttc`, lastmod: '2026-11-09' }])).toContain(`<loc>${SITE_URL}/agencies/ttc</loc>\n    <lastmod>2026-11-09</lastmod>`);
    expect(buildSitemapXml([`${SITE_URL}/agencies/x`])).not.toContain('<lastmod>');
  });
});
