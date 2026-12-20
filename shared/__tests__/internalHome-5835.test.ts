import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BUILD_STATS_COPY } from '../buildStats';
import { describe, expect, it } from 'vitest';
import { INTERNAL_GROUPS, INTERNAL_HEADER_LINKS, internalLinkHasArrow } from '../internalPages';
import { FOOTER_HEADINGS, INTERNAL_HEADINGS, PAGE_NAMES } from '../pageNames';
import { INTERNAL_FEATURES_PATH, INTERNAL_ROADMAP_PATH, STUDIO_PATH } from '../rules/paths';
import { FEATURE_ROUTES } from '../rules/flags';
import { MCP_DOCS } from '../mcpDocsCopy';
import { ANALYTICS_COPY } from '../analyticsReport';
import { INTERNAL_RESEARCH_COPY } from '../internalResearch';

describe('internal home and header (CIV-5835, CIV-5785, CIV-6110)', () => {
  it('puts Studio alone in Products at the top, the internal pages in Tools, then Stats and Diagnostics', () => {
    expect(INTERNAL_GROUPS.map(g => g.heading)).toEqual([FOOTER_HEADINGS.product, 'Tools', 'Stats', 'Diagnostics']);
    expect(INTERNAL_GROUPS[0].pages.map(p => p.path)).toEqual([STUDIO_PATH]);
    expect(INTERNAL_GROUPS[1].pages.map(p => p.title)).toEqual([PAGE_NAMES.studioCoverage, MCP_DOCS.title, INTERNAL_RESEARCH_COPY.title]);
    expect(INTERNAL_GROUPS.flatMap(g => g.pages.map(p => p.path))).not.toContain(INTERNAL_ROADMAP_PATH);
    expect(INTERNAL_HEADINGS).not.toHaveProperty('planning');
  });

  it('draws the arrow exactly on links that leave the internal area, and on More', () => {
    const arrows = Object.fromEntries(INTERNAL_HEADER_LINKS.map(l => [l.label, internalLinkHasArrow(l)]));
    expect(arrows).toEqual({ [PAGE_NAMES.studio]: true, Live: true, [MCP_DOCS.title]: false, [PAGE_NAMES.studioCoverage]: false, More: true });
    expect(INTERNAL_HEADER_LINKS.filter(l => l.leaves).map(l => l.label)).toEqual([PAGE_NAMES.studio, 'Live']);
    expect(INTERNAL_GROUPS.flatMap(g => g.pages).filter(p => p.leaves).map(p => p.path)).toEqual([STUDIO_PATH]);
  });

  // CIV-6110: the deleted page's two addresses redirect to the internal home, and it has no name or route of its own.
  it('redirects both old addresses to /internal, with no Roadmap name or route left', () => {
    expect(FEATURE_ROUTES).not.toHaveProperty('internalRoadmap');
    expect(FEATURE_ROUTES).not.toHaveProperty('internalFeatures');
    expect(PAGE_NAMES).not.toHaveProperty('roadmap');
    const main = readFileSync(resolve(__dirname, '../../src/main.tsx'), 'utf8');
    expect(main).toMatch(/path=\{INTERNAL_ROADMAP_PATH\} element=\{<Navigate to=\{FEATURE_ROUTES\.internal\} replace \/>\}/);
    expect(main).toMatch(/path=\{INTERNAL_FEATURES_PATH\} element=\{<Navigate to=\{FEATURE_ROUTES\.internal\} replace \/>\}/);
    expect(INTERNAL_FEATURES_PATH).not.toBe(INTERNAL_ROADMAP_PATH);
  });

  it('never names a page "Features" for the deleted page again', () => {
    for (const file of ['../internalPages.ts', '../featureInventory.ts']) {
      expect(readFileSync(resolve(__dirname, file), 'utf8')).not.toMatch(/title: 'Features'|: 'Features',|InternalFeaturesPage/);
    }
    // CIV-5787: "Features" names Studio's page of what each agency has, never the deleted page.
    expect(readFileSync(resolve(__dirname, '../pageNames.ts'), 'utf8')).toMatch(/\n  studioCoverage: 'Features',/);
  });

  // CIV-5973 (Ryan, 2026-12-15, picked 1 twice: "1 and next"): Analytics and Build stats in their own Stats section.
  it('puts Analytics and Build stats alone in a Stats section right after Tools, with headings from the shared names', () => {
    const headings = INTERNAL_GROUPS.map(g => g.heading);
    expect(headings.indexOf(INTERNAL_HEADINGS.stats)).toBe(headings.indexOf(INTERNAL_HEADINGS.tools) + 1);
    const stats = INTERNAL_GROUPS.find(g => g.heading === INTERNAL_HEADINGS.stats)!;
    expect(stats.pages.map(p => p.title)).toEqual([ANALYTICS_COPY.title, BUILD_STATS_COPY.title]);
    const elsewhere = INTERNAL_GROUPS.filter(g => g !== stats).flatMap(g => g.pages.map(p => p.title));
    expect(elsewhere).not.toContain(ANALYTICS_COPY.title);
    expect(elsewhere).not.toContain(BUILD_STATS_COPY.title);
    // No hand-typed section heading in the groups: each comes from INTERNAL_HEADINGS or FOOTER_HEADINGS.
    expect(readFileSync(resolve(__dirname, '../internalPages.ts'), 'utf8')).not.toMatch(/heading: '/);
  });
});
