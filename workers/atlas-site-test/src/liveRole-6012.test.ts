import { describe, expect, it } from 'vitest';
import worker from './index';
import { APEX_SITE_URL, SITE_LIVE_WORKER_ORIGIN, SITE_TEST_ORIGIN, SITE_URL } from '../../../shared/rules/paths';

// CIV-6012: the same Worker serves the live site as atlas-site-live (wrangler.live.jsonc, SITE_ROLE "live"). Only the
// public address goes without noindex; its workers.dev address stays out of search, and the bare address 308s to www.
const FILES: Record<string, string> = { '/app.html': 'app', '/agencies/ttc/index.html': 'ttc', '/404.html': 'missing' };
const assets = { fetch: async (r: Request) => { const p = new URL(r.url).pathname; return p in FILES ? new Response(FILES[p]) : new Response('no', { status: 404 }); } };
const envFor = (role?: string) => ({ ASSETS: assets, ATLAS_DATA: { get: async () => null }, ...(role ? { SITE_ROLE: role } : {}) }) as unknown as Parameters<typeof worker.fetch>[1];
const ask = (origin: string, path: string, role?: string) => worker.fetch(new Request(`${origin}${path}`), envFor(role));

describe('the live site Worker (CIV-6012)', () => {
  it('answers the public address without noindex', async () => {
    const res = await ask(SITE_URL, '/agencies/ttc', 'live');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ttc');
    expect(res.headers.get('X-Robots-Tag')).toBeNull();
  });

  it('keeps its own workers.dev address out of search', async () => {
    const res = await ask(SITE_LIVE_WORKER_ORIGIN, '/agencies/ttc', 'live');
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });

  it('sends the bare address to the same path and query on www with a 308', async () => {
    const res = await ask(APEX_SITE_URL, '/agencies/ttc?day=Sunday', 'live');
    expect(res.status).toBe(308);
    expect(res.headers.get('Location')).toBe(`${SITE_URL}/agencies/ttc?day=Sunday`);
  });

  it('sends http:// on both live addresses straight to https on www, path and query kept', async () => {
    for (const origin of [SITE_URL, APEX_SITE_URL]) {
      const res = await ask(origin.replace('https:', 'http:'), '/agencies/ttc?day=Sunday', 'live');
      expect(res.status).toBe(308);
      expect(res.headers.get('Location')).toBe(`${SITE_URL}/agencies/ttc?day=Sunday`);
    }
  });

  it('leaves the test and beta copies as they were: noindex everywhere, no bare-address redirect', async () => {
    expect((await ask(SITE_TEST_ORIGIN, '/agencies/ttc')).headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect((await ask(SITE_URL, '/agencies/ttc')).headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect((await ask(APEX_SITE_URL, '/agencies/ttc')).status).toBe(200);
  });
});
