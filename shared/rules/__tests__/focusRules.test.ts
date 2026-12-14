import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIVE_ARCHIVE_SHARDS } from '../../liveArchiveFeeds';
import { FOCUS_AGENCY_SLUGS, FOCUS_AREAS, LIVE_ONLY_FOCUS_AREAS, PRODUCT_FOCUS, STUDIO_DEFAULT_AGENCY, isFocusAgency } from '../focus';
import { atlasInternalForTests, atlasInternalPath } from '../../../scripts/lib/atlasInternal';

describe('the focus list (CIV-1866)', () => {
  it('names real agencies once each', () => {
    for (const slug of FOCUS_AGENCY_SLUGS) expect(existsSync(`config/agencies/${slug}.json`), slug).toBe(true);
    expect(new Set(FOCUS_AGENCY_SLUGS).size).toBe(FOCUS_AGENCY_SLUGS.length);
    expect(isFocusAgency('ttc')).toBe(true);
    expect(isFocusAgency('bustang')).toBe(false);
  });

  it("lists the Greater Golden Horseshoe's own agencies, all in Ontario (#1742: GoDurham, North Carolina, stood in for Durham Region Transit)", () => {
    const ggh = FOCUS_AREAS.find(a => a.slug === 'greater-golden-horseshoe')!;
    for (const slug of ggh.agencies) {
      const region = (JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8')) as { region?: string }).region;
      expect(region, slug).toBe('Ontario');
    }
    expect(ggh.agencies).toContain('drt');
  });

  it('holds every product list inside the focus areas', () => {
    // CIV-3173: Live may also hold the Live-only cities; every other product stays inside the focus areas.
    // CIV-5654: Live may hold a focus agency or a Live-only one (the check lived in focus.ts; only this test read it).
    const liveOnly = new Set(LIVE_ONLY_FOCUS_AREAS.flatMap(a => a.agencies));
    const isLiveFocusAgency = (slug: string) => isFocusAgency(slug) || liveOnly.has(slug);
    for (const [product, slugs] of Object.entries(PRODUCT_FOCUS)) {
      for (const slug of slugs) expect(product === 'live' ? isLiveFocusAgency(slug) : isFocusAgency(slug), `${product}: ${slug}`).toBe(true);
    }
    for (const a of LIVE_ONLY_FOCUS_AREAS) for (const slug of a.agencies) {
      expect(existsSync(`config/agencies/${slug}.json`), slug).toBe(true);
      expect(isFocusAgency(slug), slug).toBe(false);
      expect([...PRODUCT_FOCUS.studio, ...PRODUCT_FOCUS.vehiclesNeeded], slug).not.toContain(slug);
    }
  });

  it('records only what Live is meant to record, and opens Studio on a Studio agency', () => {
    const recorded = new Set<string>(LIVE_ARCHIVE_SHARDS.flatMap(s => [...s.positionSlugs, ...s.tripSlugs, ...('v2Slugs' in s ? s.v2Slugs : [])]));
    for (const slug of PRODUCT_FOCUS.live) expect(recorded.has(slug), slug).toBe(true);
    expect(PRODUCT_FOCUS.studio).toContain(STUDIO_DEFAULT_AGENCY);
  });

  // CIV-4572: the strategy page lives in Atlas-Internal.
  it.runIf(atlasInternalForTests('the focus list matches the strategy page'))('matches the strategy page, which names every focus area', () => {
    const strategy = readFileSync(atlasInternalPath('docs/product/STRATEGY.md'), 'utf8');
    for (const area of [...FOCUS_AREAS, ...LIVE_ONLY_FOCUS_AREAS]) expect(strategy, area.name).toContain(area.name.replace(/ \(.*\)$/, ''));
    expect(strategy).toContain('shared/rules/focus.ts');
  });
});
