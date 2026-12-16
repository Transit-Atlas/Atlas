import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TRAFFIC_GROUPS, trafficGroupOfLinkKind, trafficGroupOfVisit } from '../../../shared/trafficGroup';
import { MCP_LINK_KIND_KEPT } from '../../../shared/mcpLinks';

/**
 * CIV-5774 (Ryan, 2026-12-14: "we need to split up not only the MCP but all the analytics page(s) into internal and external
 * somehow"): External and Internal are never added into one figure, and only shared/trafficGroup decides what is Internal
 * (Atlas-Internal docs/product/ANALYTICS_PAGES.md).
 */
const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');
const walk = (dir: string): string[] => readdirSync(join(ROOT, dir)).flatMap(n => {
  const p = join(dir, n);
  if (statSync(join(ROOT, p)).isDirectory()) return n === '__tests__' || n === 'node_modules' ? [] : walk(p);
  return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
});
const SOURCES = [...walk('src'), ...walk('shared'), ...walk('workers'), ...walk('local-api')];

describe('External and Internal apart (CIV-5774)', () => {
  // CIV-6072 (Ryan, of site usage's Internal tab: "it never showed anything in the first place"): site usage is External only,
  // with one line that Atlas's own visits aren't counted; the MCP splits into two pages (CIV-5775).
  it('site usage has no Internal tab, and says whose visits it leaves out', () => {
    const page = read('src/pages/AnalyticsPage.tsx');
    expect(page).not.toMatch(/TrafficGroup|internalNone|<Tabs/);
    expect(page.match(/C\.ownVisits/g)).toHaveLength(1);
  });
  it('only shared/trafficGroup sorts traffic into Internal and External', () => {
    const own = ['shared/trafficGroup.ts', 'shared/mcpInclude.ts'];
    for (const f of SOURCES.filter(f => !own.includes(f))) expect(read(f), f).not.toMatch(/\?\s*'internal'\s*:\s*'external'/);
  });
  it('the rule reads the Internal link kind, the local log and dev traffic', () => {
    expect(TRAFFIC_GROUPS).toEqual(['external', 'internal']);
    expect(trafficGroupOfLinkKind(MCP_LINK_KIND_KEPT)).toBe('internal');
    expect(trafficGroupOfLinkKind(null)).toBe('external');
    expect(trafficGroupOfVisit({ local: true, marked: false })).toBe('internal');
    expect(trafficGroupOfVisit({ local: false, marked: true })).toBe('internal');
    expect(trafficGroupOfVisit({ local: false, marked: false })).toBe('external');
  });
});
