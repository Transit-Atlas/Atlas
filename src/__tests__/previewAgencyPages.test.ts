import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-3867 (Ryan picked 1, 2026-12-02): agency pages stay reachable on the preview site, which is the beta build on the
// preview host (siteModeOnHost). Nothing may make /agencies/<slug> depend on the build mode or the host.
const root = resolve(import.meta.dirname, '../..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

describe('agency pages on the preview site (CIV-3867)', () => {
  it('the app always registers the agency route, behind no switch', () => {
    const line = read('src/main.tsx').split('\n').find(l => l.includes('`${AGENCY_PATH_PREFIX}:slug`'));
    expect(line).toBeDefined();
    expect(line!.trim()).toMatch(/^<Route path=/);
  });

  it('every host serves the prerendered agency page', () => {
    const vercel = JSON.parse(read('vercel.json')) as { rewrites: { source: string; destination: string; has?: unknown }[] };
    const agency = vercel.rewrites.filter(r => r.source.startsWith('/agencies/:slug'));
    expect(agency.map(r => r.source).sort()).toEqual(['/agencies/:slug', '/agencies/:slug/']);
    expect(agency.every(r => r.has == null)).toBe(true);
  });

  it('the build prerenders agency pages in every mode', () => {
    const prerender = read('scripts/prerender-routes.ts');
    expect(prerender).toContain('agencyPageSummaries()');
    expect(prerender).not.toMatch(/BUILD_MODE\s*(===|!==)\s*'(preview|beta|public)'/);
  });
});
