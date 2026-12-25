import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPARED_HEADERS, HTTP_PATH, MISSING_ASSET, PREVIEW_BOT, differences, expected, expectationMisses, httpMiss, noindexMiss, probes, realAsset } from '../ops/site-compare';
import { SITE_LIVE_WORKER_ORIGIN, SITE_URL } from '../../shared/rules/paths';

// CIV-6008: the Cloudflare copy is checked against the live site at every address vercel.json names.
describe('the live-vs-Cloudflare site compare (CIV-6008)', () => {
  const list = probes();
  const paths = list.map(p => p.path);

  it('asks every fixed redirect and rewrite address, the patterns with a sample, the functions and a preview bot', () => {
    const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { redirects: { source: string }[] };
    for (const r of vercel.redirects.filter(x => !x.source.includes(':') && !x.source.includes('('))) expect(paths).toContain(r.source);
    expect(paths.some(p => /^\/agencies\/[a-z0-9-]+$/.test(p) && p !== '/agencies/sample')).toBe(true);
    expect(paths.some(p => /^\/apps\/live\/[a-z0-9-]+\/1\/$/.test(p))).toBe(true);
    expect(paths).toContain('/api/version');
    expect(list.find(p => p.userAgent === PREVIEW_BOT)?.path).toMatch(/^\/\?lat=/);
  });

  it("compares status, redirect target, content type and vercel.json's headers", () => {
    expect(COMPARED_HEADERS).toEqual(expect.arrayContaining(['location', 'content-type', 'cache-control', 'x-frame-options']));
    expect(COMPARED_HEADERS).not.toContain('x-robots-tag');
    const same = { status: 200, headers: { 'content-type': 'text/html' } };
    expect(differences(same, same)).toEqual([]);
    expect(differences({ status: 308, headers: { location: '/a' } }, { status: 307, headers: { location: '/b' } })).toEqual(['status 308 vs 307', 'location: /a vs /b']);
  });

  it('with the live site unreadable by scripts, checks each address against what vercel.json says, given the built files', () => {
    const files = new Set(['/about/index.html', '/app.html', '/robots.txt', '/assets/index-AbCdEf12.js']);
    const has = (p: string) => files.has(p);
    const redirect = list.find(p => /^\/docs\/?$/.test(p.path))!;
    expect(expected(redirect, has)).toMatchObject({ status: 301, headers: { location: '/about/docs' } });
    expect(expected({ path: '/about' }, has).status).toBe(200);
    expect(expected({ path: '/about/' }, has).status).toBe(200);
    expect(expected({ path: '/no/such/page' }, has).status).toBe(404);
    expect(expected({ path: '/' }, has).status).toBe(200);
    expect(expected({ path: '/api/version' }, has)).toMatchObject({ anyStatusBelow: 500 });
    expect(expected({ path: '/assets/index-AbCdEf12.js' }, has).headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const want = expected({ path: '/robots.txt' }, has);
    expect(expectationMisses(want, { status: 200, headers: { ...want.headers, 'content-type': 'text/plain' } })).toEqual([]);
    expect(expectationMisses(want, { status: 404, headers: {} })[0]).toBe('status 404, expected 200');
  });

  it('fails a copy that lets a browser keep an error, as beta did for a missing code file (CIV-7179)', () => {
    const none = () => false, YEAR = 'public, max-age=31536000, immutable';
    expect(paths).toContain(MISSING_ASSET);
    const want = expected({ path: MISSING_ASSET }, none);
    expect(expectationMisses(want, { status: 404, headers: { ...want.headers, 'cache-control': YEAR } })).toEqual([`cache-control: ${YEAR}, expected no-store`]);
    expect(expectationMisses(want, { status: 404, headers: want.headers })).toEqual([]);
    const fn = expected({ path: '/api/geo' }, none);
    expect(expectationMisses(fn, { status: 404, headers: { ...fn.headers, 'cache-control': YEAR } })).toHaveLength(1);
    expect(expectationMisses(fn, { status: 200, headers: fn.headers })).toEqual([]);
    expect(realAsset(['about', 'index-AbCdEf12.css', 'index-AbCdEf12.js'])).toEqual([{ path: '/assets/index-AbCdEf12.js' }]);
  });

  it('fails noindex on the public address, and any other copy without it (CIV-7304)', () => {
    expect(noindexMiss(SITE_URL, null)).toBeNull();
    expect(noindexMiss(SITE_URL, 'noindex, nofollow')).toMatch(/expected \(none\)/);
    expect(noindexMiss(SITE_LIVE_WORKER_ORIGIN, 'noindex, nofollow')).toBeNull();
    expect(noindexMiss(SITE_LIVE_WORKER_ORIGIN, null)).toMatch(/\(none\), expected noindex, nofollow/);
  });

  it('fails a copy that answers http without sending it to https, as beta did (CIV-7223)', () => {
    const at = 'https://copy.example';
    expect(httpMiss(at, { status: 200, location: null })).toMatch(/no redirect/);
    expect(httpMiss(at, { status: 308, location: `${at}/about` })).not.toBeNull();
    expect(httpMiss(at, { status: 301, location: `${at}${HTTP_PATH}` })).not.toBeNull();
    expect(httpMiss(at, { status: 308, location: `${at}${HTTP_PATH}` })).toBeNull();
    expect(COMPARED_HEADERS).toContain('strict-transport-security');
    expect(expected({ path: '/no/such/page' }, () => false).headers['strict-transport-security']).toBeTruthy();
  });
});
