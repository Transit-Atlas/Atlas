import { readFileSync } from 'node:fs';
import * as PAGE_PATHS from './pagePaths';
import { FEATURE_ROUTES } from './rules/flags';
import { describe, expect, it } from 'vitest';
import {
  SEO_ROUTES,
  SITE_URL,
  UNREACHABLE_APP_PATHS,
  applySeoToHtml,
  injectRootHtml,
  normalizePath,
  prerenderRoutes,
  researchPreviewRoutes,
  routeExistsInBuild,
  shellRoutes,
  resolveSeo,
  type SeoContext,
} from './seo';

const PUBLIC: SeoContext = { mode: 'public', flags: {} };
const BETA: SeoContext = {
  mode: 'beta',
  flags: { researchApps: true, live: false, history: true },
};

describe('route metadata table', () => {
  it('has a unique path, a title and a description for every route', () => {
    const paths = SEO_ROUTES.map(r => r.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const r of SEO_ROUTES) {
      expect(r.path.startsWith('/')).toBe(true);
      expect(r.title.length).toBeGreaterThan(10);
      expect(r.title.length).toBeLessThanOrEqual(65);
      // A search snippet's minimum is for pages search engines index; a page kept out of search (What's New, CIV-1814
      // item 12: Ryan's "What's changed in Atlas.") only needs a link preview.
      if (r.indexable !== false) expect(r.description.length).toBeGreaterThan(40);
      else expect(r.description.length).toBeGreaterThan(10);
      expect(r.description.length).toBeLessThanOrEqual(200);
    }
  });

  it('gives every route its own title unless it is an alias of another', () => {
    const titles = SEO_ROUTES.filter(r => !r.canonicalPath).map(r => r.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('never makes a gated (beta-only) route indexable', () => {
    for (const r of SEO_ROUTES.filter(r => r.gate)) expect(r.indexable).toBe(false);
  });

  it('matches the paths the router serves in main.tsx and App.tsx', () => {
    const main = readFileSync('src/main.tsx', 'utf8');
    // CIV-4094: App.tsx's route table moved to src/appView/appRoutes.ts.
    const app = ['src/App.tsx', 'src/appView/appRoutes.ts'].map(f => readFileSync(f, 'utf8')).join('\n');
    // CIV-1615: the fixed pages' routes read their pagePaths.ts constant (path={DOCS_PATH}, [LIVE_PATH]:).
    const constant = (name: string) => (PAGE_PATHS as Record<string, unknown>)[name] as string | undefined;
    const constantPaths = (text: string, re: RegExp) => [...text.matchAll(re)].map(m => constant(m[1])).filter((p): p is string => typeof p === 'string' && p.startsWith('/')); // pagePaths.ts also holds the map's agency card parameter (CIV-1783)
    const routePaths = [...main.matchAll(/<Route path="(\/[^"*]*)"/g)].map(m => m[1])
      .concat(constantPaths(main, /<Route path={([A-Z_]+)}/g))
      .filter(p => !p.startsWith('/dev/') && p !== '/apps/night' && p !== '/docs' && p !== '/agencies' && p !== '/agency/:slug' && p !== '/area/:slug' && p !== '/region/:slug' && p !== '/apps/live/:agency/:route' && p !== '/apps/live/:agency' && p !== '/apps/live/:agency/tool' && p !== PAGE_PATHS.STUDIO_COVERAGE_OLD_PATH); // /apps/night, /docs and the Status page's old address only redirect; the agency index is prerendered per build; the Live route and agency dashboards are local-only
    const appPaths = [...app.matchAll(/'(\/apps\/[a-z]+)':/g)].map(m => m[1]).concat(constantPaths(app, /^\s*\[([A-Z_]+)\]:/gm));
    // CIV-4895: the research pages' routes are FEATURE_ROUTES values built from paths.ts, read as values, not as text.
    const routeValues = (o: unknown): string[] => (typeof o === 'string' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(routeValues) : []);
    const research = routeValues(FEATURE_ROUTES).filter(p => p.startsWith(`${PAGE_PATHS.RESEARCH_PATH}/`)).concat(PAGE_PATHS.RESEARCH_PATH);
    const known = new Set([...SEO_ROUTES.map(r => r.path), ...UNREACHABLE_APP_PATHS]);
    for (const p of [...routePaths, ...appPaths, ...research, '/']) expect(known.has(p), p).toBe(true);
    const served = new Set([...routePaths, ...appPaths, ...research, '/']);
    for (const r of SEO_ROUTES) expect(served.has(r.path), `${r.path} is in the table but not in the router`).toBe(true);
  });
});

describe('resolveSeo', () => {
  it('returns each public route its own title, description and self-referencing canonical', () => {
    for (const path of ['/', '/about', '/about/docs', '/privacy', '/terms']) {
      const seo = resolveSeo(path, PUBLIC);
      expect(seo.noindex).toBe(false);
      expect(seo.canonicalUrl).toBe(path === '/' ? `${SITE_URL}/` : `${SITE_URL}${path}`);
    }
    expect(resolveSeo('/about', PUBLIC).title).toBe('About Atlas: Frequency Maps for Planners | Atlas');
  });

  it('ignores a trailing slash', () => {
    expect(normalizePath('/about/')).toBe('/about');
    expect(resolveSeo('/about/', PUBLIC).canonicalUrl).toBe(`${SITE_URL}/about`);
  });

  it('points the /apps/frequency alias at the home page', () => {
    expect(resolveSeo('/apps/frequency', PUBLIC).canonicalUrl).toBe(`${SITE_URL}/`);
  });

  it('marks beta-only routes noindex in a beta build', () => {
    for (const path of ['/research/night', '/apps/history', '/research', '/changelog']) {
      const seo = resolveSeo(path, BETA);
      expect(seo.noindex).toBe(true);
      expect(seo.matchedPath).toBe(path);
      expect(seo.title.startsWith('[Beta] ')).toBe(true);
    }
  });

  it('marks every route in a staging build noindex, even the public ones', () => {
    expect(resolveSeo('/about', BETA).noindex).toBe(true);
    expect(resolveSeo('/about', { mode: 'preview', flags: {} }).title.startsWith('[Preview] ')).toBe(true);
  });

  it('treats a route missing from the build as the map, indexable only as the home page', () => {
    for (const path of ['/research', '/research/night', '/apps/live', '/nope']) {
      const seo = resolveSeo(path, PUBLIC);
      expect(seo.matchedPath).toBe('/');
      expect(seo.canonicalUrl).toBe(`${SITE_URL}/`);
    }
  });

  it('serves /changelog in a public build, not indexed', () => {
    const seo = resolveSeo('/changelog', PUBLIC);
    expect(seo.matchedPath).toBe('/changelog');
    expect(seo.noindex).toBe(true);
  });

  it('uses the staging origin for canonical when given one', () => {
    expect(resolveSeo('/about', { ...BETA, origin: 'https://beta.example.test/' }).canonicalUrl)
      .toBe('https://beta.example.test/about');
  });
});

describe('head tag rewriting', () => {
  const html = readFileSync('index.html', 'utf8');

  it('replaces the page head tags with the route ones and keeps the rest', () => {
    const out = applySeoToHtml(html, resolveSeo('/about', PUBLIC));
    expect(out).toContain('<title>About Atlas: Frequency Maps for Planners | Atlas</title>');
    expect(out).toContain(`<link rel="canonical" href="${SITE_URL}/about" />`);
    expect(out).toContain(`<meta property="og:url" content="${SITE_URL}/about" />`);
    expect(out.match(/<title>/g)).toHaveLength(1);
    expect(out.match(/rel="canonical"/g)).toHaveLength(1);
    expect(out.match(/name="description"/g)).toHaveLength(1);
    expect(out).not.toContain('name="robots"');
    expect(out).toContain('og:image');
    expect(out).toContain('<div id="root"></div>');
  });

  it('adds noindex for staging builds', () => {
    expect(applySeoToHtml(html, resolveSeo('/research/night', BETA))).toContain('<meta name="robots" content="noindex" />');
  });

  it('gives a research page its own share image, in place of the site one (CIV-1167)', () => {
    const out = applySeoToHtml(html, resolveSeo('/research/night', BETA));
    expect(out).toContain('<title>[Beta] Overnight Service | Atlas</title>');
    expect(out).toContain('<meta property="og:title" content="[Beta] Overnight Service | Atlas" />');
    expect(out).toContain('<meta property="og:description" content="Find routes with consistent scheduled service from 2–5 AM." />');
    expect(out).toContain(`<meta property="og:image" content="${SITE_URL}/assets/research/share/night.png" />`);
    expect(out).toContain(`<meta name="twitter:image" content="${SITE_URL}/assets/research/share/night.png" />`);
    expect(out).toContain('<meta property="og:image:type" content="image/png" />');
    expect(out).not.toContain('share/toronto.jpg');
    expect(out.match(/property="og:image"/g)).toHaveLength(1);
    expect(out.match(/property="og:image:width"/g)).toHaveLength(1);
    expect(out.match(/name="twitter:image"/g)).toHaveLength(1);
  });

  it('gives the Frequent service story its own picture (CIV-1167, pick B4)', () => {
    const out = applySeoToHtml(html, resolveSeo('/research/frequent-service/story', BETA));
    expect(out).toContain(`<meta property="og:image" content="${SITE_URL}/assets/research/share/frequent-light.png" />`);
    expect(out).not.toContain('share/toronto.jpg');
  });

  it('keeps the site image on a research page with no pick yet, and on the map a public build shows there', () => {
    for (const out of [applySeoToHtml(html, resolveSeo('/research/frequent-service', BETA)), applySeoToHtml(html, resolveSeo('/research/night', PUBLIC))]) {
      expect(out).toContain('share/toronto.jpg');
      expect(out.match(/property="og:image"/g)).toHaveLength(1);
    }
    expect(applySeoToHtml(html, resolveSeo('/research/night', PUBLIC))).toContain('<title>Atlas: Scheduled Frequency Map</title>');
  });

  it('writes a link-preview file for every research page the prerender does not cover, where the build has it', () => {
    const research = SEO_ROUTES.map(r => r.path).filter(p => p === '/research' || p.startsWith('/research/'));
    const covered = [...prerenderRoutes(BETA.flags), ...researchPreviewRoutes(BETA.flags)].map(r => r.path);
    for (const path of research) expect(covered, path).toContain(path);
    expect(researchPreviewRoutes(BETA.flags).every(r => !prerenderRoutes(BETA.flags).includes(r))).toBe(true);
    expect(researchPreviewRoutes(BETA.flags).map(r => r.path)).toEqual(['/research/night', '/research/bustang-connections', '/research/weekday-to-sunday', '/research/frequent-service', '/research/frequent-service/story']);
  });

  it('#1521: a page that is off in a build gets no file, so its address is a real 404, never the map with a 200', () => {
    for (const flags of [BETA.flags, PUBLIC.flags]) {
      for (const r of SEO_ROUTES.filter(x => x.gate && !routeExistsInBuild(x, flags))) {
        expect([...prerenderRoutes(flags), ...shellRoutes(flags)].map(x => x.path), r.path).not.toContain(r.path);
      }
    }
    // The public site has none of the research pages, History or Live.
    expect(shellRoutes(PUBLIC.flags).map(r => r.path).filter(p => p.startsWith('/research') || p === '/apps/history' || p === '/apps/live')).toEqual([]);
    // Each page that is on gets its own file with its own tags; the map's aliases stay on app.html.
    expect(shellRoutes(BETA.flags).map(r => r.path)).toContain('/apps/history');
    expect(shellRoutes(BETA.flags).map(r => r.path)).not.toContain('/apps/compare');
  });

  it('every share image is a file under public/', () => {
    for (const r of SEO_ROUTES) if (r.shareImage) expect(readFileSync(`public${r.shareImage.path}`).length, r.path).toBeGreaterThan(1000);
  });

  it('fills the root and refuses a page without an empty root', () => {
    expect(injectRootHtml(html, '<p>hi</p>')).toContain('<div id="root"><p>hi</p></div>');
    expect(() => injectRootHtml('<html></html>', 'x')).toThrow();
  });

  it('prerenders only pages that exist in the build', () => {
    expect(prerenderRoutes({}).map(r => r.path)).toEqual(['/about', '/about/docs', '/privacy', '/terms']);
    // CIV-1704: the For Transit Planners page is local only, so no deployed build writes it.
    expect(prerenderRoutes({ planners: true }).map(r => r.path)).toContain('/planners');
    // CIV-1709: the For Researchers page is local only too.
    expect(prerenderRoutes({ researchers: true }).map(r => r.path)).toContain('/researchers');
    expect(prerenderRoutes({ planners: true }).map(r => r.path)).not.toContain('/researchers');
    expect(prerenderRoutes({ researchApps: true }).map(r => r.path)).toContain('/research');
  });
});

describe('index.html defaults', () => {
  it('match the home route, so a visitor without JavaScript sees the same tags', () => {
    const html = readFileSync('index.html', 'utf8');
    const home = resolveSeo('/', PUBLIC);
    expect(html).toContain(`<title>${home.title}</title>`);
    expect(html).toContain(`<link rel="canonical" href="${home.canonicalUrl}" />`);
    expect(html.replace(/\s+/g, ' ')).toContain(`name="description" content="${home.description}"`);
  });

  it('carries WebSite and Organization structured data with the real site address', () => {
    const html = readFileSync('index.html', 'utf8');
    const json = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
    const types = json['@graph'].map((n: { '@type': string }) => n['@type']);
    expect(types).toEqual(['WebSite', 'Organization']);
    for (const n of json['@graph']) expect(n.url).toBe(`${SITE_URL}/`);
  });
});
