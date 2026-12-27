import { describe, expect, it } from 'vitest';
import worker from './index';
import { APEX_SITE_URL, SITE_LIVE_WORKER_ORIGIN, SITE_TEST_DATA_PATH, SITE_TEST_ORIGIN, SITE_URL } from '../../../shared/rules/paths';

// CIV-6012: the same Worker serves the live site as atlas-site-live (wrangler.live.jsonc, SITE_ROLE "live"). Only the
// public address goes without noindex; its workers.dev address stays out of search, and the bare address 308s to www.
// CIV-7304: the stand-in files send noindex, as Cloudflare's do when the build holds this folder's _headers file.
const FILES: Record<string, string> = { '/app.html': 'app', '/agencies/ttc/index.html': 'ttc', '/404.html': 'missing', '/robots.txt': 'User-agent: *' };
const FROM_FILE = { headers: { 'X-Robots-Tag': 'noindex, nofollow' } };
const assets = { fetch: async (r: Request) => { const p = new URL(r.url).pathname; return p in FILES ? new Response(FILES[p], FROM_FILE) : new Response('no', { status: 404 }); } };
const envFor = (role?: string) => ({ ASSETS: assets, ATLAS_DATA: { get: async () => null }, ...(role ? { SITE_ROLE: role } : {}) }) as unknown as Parameters<typeof worker.fetch>[1];
const ask = (origin: string, path: string, role?: string) => worker.fetch(new Request(`${origin}${path}`), envFor(role));

describe('the live site Worker (CIV-6012)', () => {
  it('answers the public address without noindex', async () => {
    const res = await ask(SITE_URL, '/agencies/ttc', 'live');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ttc');
    expect(res.headers.get('X-Robots-Tag')).toBeNull();
  });

  it("never passes on a file's own noindex on the public address: home page, agency page, robots.txt, missing page (CIV-7304)", async () => {
    for (const path of ['/', '/agencies/ttc', '/robots.txt', '/no/such/page']) {
      expect((await ask(SITE_URL, path, 'live')).headers.get('X-Robots-Tag'), path).toBeNull();
      for (const origin of [SITE_LIVE_WORKER_ORIGIN, SITE_TEST_ORIGIN]) expect((await ask(origin, path, 'live')).headers.get('X-Robots-Tag'), origin + path).toBe('noindex, nofollow');
    }
  });

  it('keeps its own workers.dev address out of search', async () => {
    const res = await ask(SITE_LIVE_WORKER_ORIGIN, '/agencies/ttc', 'live');
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });

  it("doesn't answer the test copies' path to the data bucket on the public address, and never asks the bucket", async () => {
    const asked: string[] = [];
    const bucket = { get: async (key: string) => { asked.push(key); return null; } };
    const get = (origin: string) => worker.fetch(new Request(`${origin}${SITE_TEST_DATA_PATH}/atlas/release.json`), { ...envFor('live'), ATLAS_DATA: bucket } as unknown as Parameters<typeof worker.fetch>[1]);
    const res = await get(SITE_URL);
    expect([res.status, await res.text(), asked]).toEqual([404, 'missing', []]);
    await get(SITE_LIVE_WORKER_ORIGIN);
    expect(asked).toEqual(['atlas/release.json']);
  });

  it('sends the bare address to the same path and query on www with a 308', async () => {
    const res = await ask(APEX_SITE_URL, '/agencies/ttc?day=Sunday', 'live');
    expect(res.status).toBe(308);
    expect(res.headers.get('Location')).toBe(`${SITE_URL}/agencies/ttc?day=Sunday`);
  });

  it('leaves the test and beta copies as they were: noindex everywhere, no bare-address redirect', async () => {
    expect((await ask(SITE_TEST_ORIGIN, '/agencies/ttc')).headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect((await ask(SITE_URL, '/agencies/ttc')).headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect((await ask(APEX_SITE_URL, '/agencies/ttc')).status).toBe(200);
  });
});
