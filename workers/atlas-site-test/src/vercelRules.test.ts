import { describe, expect, it } from 'vitest';
import { fillDestination, headersFor, matchRule, redirectFor, rewriteFor, sourcePattern, type VercelConfig } from './vercelRules';
import vercelJson from '../../../vercel.json';

// CIV-6008: Vercel's path patterns and conditions, read as Vercel reads them.
const req = (path: string, headers: Record<string, string> = {}, host = 'www.transitatlas.fyi') => {
  const url = new URL(`https://${host}${path}`);
  return { request: new Request(url, { headers }), url };
};

describe("vercel.json's rules (CIV-6008)", () => {
  it('reads named, any-depth, regex and unnamed parts', () => {
    expect(sourcePattern('/agencies/:slug').re.test('/agencies/ttc')).toBe(true);
    expect(sourcePattern('/agencies/:slug').re.test('/agencies/ttc/x')).toBe(false);
    const any = req('/beta-data/a/b.json');
    expect(matchRule({ source: '/beta-data/:path*' }, any.request, any.url)).toEqual({ path: 'a/b.json' });
    const file = req('/assets/index-AbCdEf12.js');
    expect(matchRule({ source: '/assets/:file([^/]+-[A-Za-z0-9_-]{8}\\.[A-Za-z0-9]+)' }, file.request, file.url)).toEqual({ file: 'index-AbCdEf12.js' });
    expect(matchRule({ source: '/(.*)' }, file.request, file.url)).toEqual({ 1: 'assets/index-AbCdEf12.js' });
  });

  it('checks header, query and host conditions; (?i) is case-insensitive', () => {
    const rule = { source: '/', has: [{ type: 'header' as const, key: 'user-agent', value: '(?i).*twitterbot.*' }, { type: 'query' as const, key: 'lat' }] };
    expect(matchRule(rule, req('/?lat=1', { 'User-Agent': 'TwitterBot' }).request, req('/?lat=1').url)).toEqual({});
    const noLat = req('/', { 'User-Agent': 'TwitterBot' });
    expect(matchRule(rule, noLat.request, noLat.url)).toBeNull();
    const beta = req('/x', {}, 'beta.transitatlas.fyi');
    expect(headersFor(vercelJson as VercelConfig, beta.request, beta.url).map(([k]) => k)).toContain('X-Robots-Tag');
    const www = req('/x');
    expect(headersFor(vercelJson as VercelConfig, www.request, www.url).map(([k]) => k)).not.toContain('X-Robots-Tag');
  });

  it('fills destinations and keeps the query, the destination winning', () => {
    const { url } = req('/agencies/ttc?a=1&mode=x');
    expect(fillDestination('/agencies/:slug/index.html', { slug: 'ttc' }, url)).toBe('/agencies/ttc/index.html?a=1&mode=x');
    expect(fillDestination('/api/geo.ts?mode=privacy-region', {}, url)).toBe('/api/geo.ts?mode=privacy-region&a=1');
    expect(fillDestination('https://pub.example/:path*', { path: 'a/b' }, url)).toBe('https://pub.example/a/b?a=1&mode=x');
  });

  it('every redirect and rewrite source in vercel.json compiles, and each redirect answers its own path', () => {
    const config = vercelJson as VercelConfig;
    for (const r of [...config.redirects!, ...config.rewrites!, ...config.headers!]) expect(() => sourcePattern(r.source)).not.toThrow();
    for (const r of config.redirects!.filter(x => !x.source.includes(':') && !x.source.includes('('))) {
      const { request, url } = req(r.source);
      expect(redirectFor(config, request, url)?.location, r.source).toBe(r.destination);
    }
    const root = req('/');
    expect(rewriteFor(config, root.request, root.url)).toBe('/app.html');
  });
});
