import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPARED_HEADERS, PREVIEW_BOT, differences, probes } from '../ops/site-compare';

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

  it("compares status, redirect target, content type and vercel.json's headers, not the test copy's noindex", () => {
    expect(COMPARED_HEADERS).toEqual(expect.arrayContaining(['location', 'content-type', 'cache-control', 'x-frame-options']));
    expect(COMPARED_HEADERS).not.toContain('x-robots-tag');
    const same = { status: 200, headers: { 'content-type': 'text/html' } };
    expect(differences(same, same)).toEqual([]);
    expect(differences({ status: 308, headers: { location: '/a' } }, { status: 307, headers: { location: '/b' } })).toEqual(['status 308 vs 307', 'location: /a vs /b']);
  });
});
