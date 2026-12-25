import { describe, expect, it } from 'vitest';
import worker from './index';
import { HSTS, REDIRECT_CACHE, httpsAddress, withCharset } from './vercelDefaults';
import { APEX_SITE_URL, BETA_SITE_URL, SITE_TEST_DATA_PATH, SITE_URL } from '../../../shared/rules/paths';

// CIV-7223: beta answered plain http with the page itself, where www sends it to https with a 308.
const FILES: Record<string, [string, string]> = { '/app.html': ['app', 'text/html'], '/about/index.html': ['about', 'text/html'], '/favicon.svg': ['svg', 'image/svg+xml'], '/404.html': ['missing', 'text/html'] };
const assets = { fetch: async (r: Request) => { const f = FILES[new URL(r.url).pathname]; return f ? new Response(f[0], { headers: { 'Content-Type': f[1] } }) : new Response('no', { status: 404 }); } };
const env = (role?: string) => ({ ASSETS: assets, ATLAS_DATA: { get: async () => null }, ...(role ? { SITE_ROLE: role } : {}) }) as unknown as Parameters<typeof worker.fetch>[1];
const ask = (address: string, role?: string, init?: RequestInit) => worker.fetch(new Request(address, init), env(role));
const http = (origin: string) => origin.replace(/^https:/, 'http:');

describe('the site Worker over http (CIV-7223)', () => {
  it('sends every http address to the same one on https with a 308, path and query kept', async () => {
    for (const [origin, role] of [[BETA_SITE_URL], [SITE_URL, 'live'], [APEX_SITE_URL, 'live']] as const) {
      for (const path of ['/', '/about?atlas_internal=1&a=%2F', '/area/austin?x=1', '/no/such/page', '/api/version', `${SITE_TEST_DATA_PATH}/atlas/a.json`]) {
        const res = await ask(`${http(origin)}${path}`, role);
        expect([res.status, res.headers.get('Location')]).toEqual([308, `${origin}${path}`]);
      }
    }
    expect((await ask(`${http(SITE_URL)}/api/version`, 'live', { method: 'POST' })).status).toBe(308);
  });

  it('answers https itself, so it never loops, and leaves this machine on http', async () => {
    expect((await ask(`${SITE_URL}/about`, 'live')).status).toBe(200);
    expect(httpsAddress(new URL('http://localhost:8787/about'))).toBeNull();
    expect(httpsAddress(new URL('http://127.0.0.1:8787/about'))).toBeNull();
  });

  it('tells the browser to stay on https on every https answer, as www does', async () => {
    for (const path of ['/', '/about', '/area/austin', '/no/such/page']) expect((await ask(`${SITE_URL}${path}`, 'live')).headers.get('Strict-Transport-Security')).toBe(HSTS);
    expect((await ask(`${APEX_SITE_URL}/about`, 'live')).headers.get('Strict-Transport-Security')).toBe(HSTS);
  });

  it('has a browser ask again for every redirect, so none is kept after it changes', async () => {
    for (const address of [`${SITE_URL}/area/austin`, `${APEX_SITE_URL}/about`, `${http(SITE_URL)}/about`]) expect((await ask(address, 'live')).headers.get('Cache-Control')).toBe(REDIRECT_CACHE);
  });

  it("gives files Vercel's charset and lets any site read them, a missing page included", async () => {
    for (const path of ['/about', '/no/such/page']) {
      const res = await ask(`${SITE_URL}${path}`, 'live');
      expect([res.headers.get('Content-Type'), res.headers.get('Access-Control-Allow-Origin')]).toEqual(['text/html; charset=utf-8', '*']);
    }
    expect((await ask(`${SITE_URL}/favicon.svg`, 'live')).headers.get('Content-Type')).toBe('image/svg+xml');
    expect(withCharset('text/html; charset=utf-8')).toBe('text/html; charset=utf-8');
    expect(withCharset('application/json')).toBe('application/json; charset=utf-8');
  });
});
