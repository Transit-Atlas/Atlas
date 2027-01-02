import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { readRange } from './index';
import { BETA_SITE_URL, RELEASE_POINTER_KEY, SITE_TEST_DATA_PATH, SITE_TEST_ORIGIN, SITE_URL } from '../../../shared/rules/paths';
import { ROUTE_ARTIFACT_SCHEMA_VERSION, TILE_RULES_VERSION } from '../../../shared/artifactSchema';

// CIV-6007: the test copy of the site passes the map data through, read only.
const FILE = '0123456789';
const asked: string[] = [];
const bucket = {
  get: async (key: string, options?: { range?: { offset?: number; length?: number; suffix?: number } }) => {
    asked.push(key);
    if (key !== 'atlas/a b.pmtiles') return null;
    const r = options?.range;
    if (r?.offset !== undefined && r.offset >= FILE.length) throw new Error('range');
    const start = r?.suffix !== undefined ? FILE.length - r.suffix : r?.offset ?? 0;
    const body = FILE.slice(start, r?.length === undefined ? undefined : start + r.length);
    return { body, size: FILE.length, httpEtag: '"e1"', writeHttpMetadata: (h: Headers) => h.set('Content-Type', 'application/octet-stream') };
  },
};
// The built files the tests serve (Vercel's layout: the app shell at /app.html, no file at "/").
const FILES: Record<string, string> = {
  '/app.html': 'app', '/about/index.html': 'about', '/agencies/ttc/index.html': 'ttc', '/404.html': 'missing',
  '/assets/index-AbCdEf12.js': 'js', '/robots.txt': 'robots',
};
const served: string[] = [];
const assets = { fetch: async (r: Request) => { const p = new URL(r.url).pathname; served.push(p); if (!(p in FILES)) return new Response('no', { status: 404 }); return r.method === 'GET' || r.method === 'HEAD' ? new Response(FILES[p]) : new Response(null, { status: 405 }); } };
const env = { ASSETS: assets, ATLAS_DATA: bucket } as unknown as Parameters<typeof worker.fetch>[1];
const ask = (path: string, init?: RequestInit) => worker.fetch(new Request(`${SITE_TEST_ORIGIN}${path}`, init), env);
const FILE_PATH = `${SITE_TEST_DATA_PATH}/atlas/a%20b.pmtiles`;

describe('the Cloudflare test copy (CIV-6007)', () => {
  it('passes a whole data file through, kept out of search engines', async () => {
    const res = await ask(FILE_PATH);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(FILE);
    expect(res.headers.get('ETag')).toBe('"e1"');
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });

  it('answers the part-file requests map tiles are read with', async () => {
    for (const [range, body, contentRange] of [
      ['bytes=2-4', '234', 'bytes 2-4/10'], ['bytes=7-', '789', 'bytes 7-9/10'], ['bytes=-2', '89', 'bytes 8-9/10'], ['bytes=8-50', '89', 'bytes 8-9/10'],
    ]) {
      const res = await ask(FILE_PATH, { headers: { Range: range } });
      expect([res.status, await res.text(), res.headers.get('Content-Range')]).toEqual([206, body, contentRange]);
    }
    expect((await ask(FILE_PATH, { headers: { Range: 'bytes=99-' } })).status).toBe(416);
    expect(readRange('bytes=5-2')).toBeNull();
    expect(readRange(null)).toBeNull();
  });

  it('answers 404 for a missing file and refuses writes', async () => {
    expect((await ask(`${SITE_TEST_DATA_PATH}/atlas/none.json`)).status).toBe(404);
    asked.length = 0;
    expect((await ask(FILE_PATH, { method: 'PUT', body: 'x' })).status).toBe(405);
    expect(asked).toEqual([]);
  });

});

describe('every other address is answered as Vercel answers it, from vercel.json (CIV-6008)', () => {
  const BOT = { 'User-Agent': 'Mozilla/5.0 (compatible; Twitterbot/1.0)' };

  it('serves pages through the rewrites, with and without the trailing slash, and the app at "/"', async () => {
    for (const [path, body] of [['/about', 'about'], ['/about/', 'about'], ['/agencies/ttc', 'ttc'], ['/agencies/ttc/', 'ttc'], ['/', 'app'], ['/index.html', 'app'], ['/apps/frequency', 'app'], ['/robots.txt', 'robots']]) {
      const res = await ask(path);
      expect([path, res.status, await res.text()]).toEqual([path, 200, body]);
    }
  });

  it('redirects with Vercel\'s statuses and keeps the query', async () => {
    const res = await ask('/area/austin?x=1');
    expect([res.status, res.headers.get('Location')]).toEqual([308, '/agencies/capmetro?x=1']);
    const docs = await ask('/docs/');
    expect([docs.status, docs.headers.get('Location')]).toEqual([301, '/about/docs']);
  });

  it('gives link-preview bots on a shared place the preview page, and everyone else the app', async () => {
    const bot = await ask('/?lat=43.65&lng=-79.38&z=11', { headers: BOT });
    expect([bot.status, bot.headers.get('Content-Type')]).toEqual([200, 'text/html; charset=utf-8']);
    expect(await bot.text()).toMatch(/og:image/);
    expect(await (await ask('/', { headers: BOT })).text()).toBe('app');
    expect(await (await ask('/?lat=43.65&lng=-79.38')).text()).toBe('app');
  });

  it('answers the functions: the build version, and the location from Cloudflare\'s request data', async () => {
    const version = await ask('/api/version');
    expect(version.headers.get('Content-Type')).toBe('application/json');
    const req = new Request(`${SITE_TEST_ORIGIN}/api/geo`);
    Object.defineProperty(req, 'cf', { value: { latitude: '43.65', longitude: '-79.38', city: 'Toronto', country: 'CA' } });
    const geo = await worker.fetch(req, env);
    expect([geo.status, await geo.json()]).toEqual([200, { latitude: 43.65, longitude: -79.38, city: 'Toronto', approximate: true }]);
    const region = await ask('/api/privacy-region', { headers: { 'cf-ipcountry': 'DE' } });
    expect(region.status).toBe(200);
  });

  it('answers a post to an address the site does not have with the 404 page, and one to a real file with 405 (CIV-7616)', async () => {
    for (const path of ['/_vercel/insights/view', '/no/such/page', '/api/none']) {
      const res = await ask(path, { method: 'POST', body: '{"o":"x"}', headers: { 'Content-Type': 'application/json' } });
      expect([path, res.status, await res.text()]).toEqual([path, 404, 'missing']);
    }
    expect((await ask('/robots.txt', { method: 'POST', body: 'x' })).status).toBe(405);
  });

  it("adds vercel.json's headers, the year-long cache only on hashed files, and 404s with the 404 page", async () => {
    const js = await ask('/assets/index-AbCdEf12.js');
    expect(js.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(js.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect((await ask('/about')).headers.get('Cache-Control') ?? '').not.toMatch(/immutable/);
    const missing = await ask('/no/such/page');
    expect([missing.status, await missing.text()]).toEqual([404, 'missing']);
    expect(missing.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });

  it("forwards a short link for now, not for good, with the map's settings and the visitor's own; an unknown name gets the 404 page (CIV-8249)", async () => {
    const opens = '/?agencies=cta&h=10&p=midday&day=Weekday&lat=41.87&lon=-87.70&z=10.2';
    for (const [asks, goes] of [['/go/chicago', opens], ['/go/chicago/', opens], ['/go/chicago?atlas_internal=1', `${opens}&atlas_internal=1`], ['/go/chicago/?atlas_internal=1', `${opens}&atlas_internal=1`]]) {
      const res = await ask(asks);
      expect([asks, res.status, new URL(res.headers.get('Location')!, SITE_TEST_ORIGIN).href]).toEqual([asks, 307, `${SITE_TEST_ORIGIN}${goes}`]);
    }
    for (const path of ['/go/nowhere', '/go/', '/go', '/go/chicago/x']) {
      const res = await ask(path);
      expect([path, res.status, await res.text()]).toEqual([path, 404, 'missing']);
    }
  });

  it('never lets an error be kept, on the test copy, beta or the live copy: a missing code file, a page, a function or a bad method (CIV-7179)', async () => {
    const live = { ...env, SITE_ROLE: 'live' };
    for (const [origin, on] of [[SITE_TEST_ORIGIN, env], [BETA_SITE_URL, env], [SITE_URL, live], [SITE_TEST_ORIGIN, live]] as const) {
      for (const [path, status] of [['/assets/index-ZZZZ0000.js', 404], ['/assets/index-ZZZZ0000.css', 404], ['/assets/index-AbCdEf12.js.map', 404], ['/no/such/page', 404], ['/api/none', 404]] as const) {
        const res = await worker.fetch(new Request(`${origin}${path}`), on);
        expect([origin, path, res.status, res.headers.get('Cache-Control')]).toEqual([origin, path, status, 'no-store']);
      }
      const real = await worker.fetch(new Request(`${origin}/assets/index-AbCdEf12.js`), on);
      expect([real.status, real.headers.get('Cache-Control')]).toEqual([200, 'public, max-age=31536000, immutable']);
    }
    const broken = { ...env, ASSETS: { fetch: async () => new Response('down', { status: 503, headers: { 'Cache-Control': 'public, max-age=60' } }) } } as unknown as typeof env;
    const down = await worker.fetch(new Request(`${SITE_TEST_ORIGIN}/assets/index-AbCdEf12.js`), broken);
    expect([down.status, down.headers.get('Cache-Control')]).toEqual([503, 'no-store']);
  });
});

describe('the shared spot\'s picture (CIV-7253)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const RELEASE = {
    releaseId: 'release-a', pmtilesKey: 'atlas/releases/release-a/atlas.pmtiles', overviewPmtilesKey: 'atlas/releases/release-a/atlas-overview.pmtiles',
    agencyPrefix: 'atlas/releases/release-a/agencies', routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION, tileRulesVersion: TILE_RULES_VERSION,
  };
  it('reads the release and its map tiles from the bucket, never at the public address a bot check could answer', async () => {
    const outside = vi.fn();
    vi.stubGlobal('fetch', outside);
    vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const read: [string, unknown][] = [];
    const pointer = JSON.stringify(RELEASE);
    const data = { get: async (key: string, options?: { range?: unknown }) => {
      read.push([key, options?.range]);
      return { body: key === RELEASE_POINTER_KEY ? pointer : 'not an archive', size: 99, httpEtag: '"e"', writeHttpMetadata: () => {} };
    } };
    const res = await worker.fetch(new Request(`${SITE_TEST_ORIGIN}/api/share-image?lat=43.650&lon=-79.380`), { ...env, ATLAS_DATA: data } as never);
    expect(read[0]).toEqual([RELEASE_POINTER_KEY, undefined]);
    expect(read[1]![0]).toBe(RELEASE.pmtilesKey);
    expect(read[1]![1]).toMatchObject({ offset: 0 });
    expect(outside).not.toHaveBeenCalled();
    expect(res.status).toBe(302); // No real archive here, so the city's picture.
  });
});
