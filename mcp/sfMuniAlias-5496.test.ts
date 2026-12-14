import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import type { AtlasStore } from '../shared/mcpStore';

// CIV-5496 (Atlas-Internal#1706): "SF Muni" matched no agency in compare_agencies and night_service, which all resolve
// names through findAgency. SFMTA's config names it, as its search aliases do on the site.
describe('"SF Muni" finds SFMTA (CIV-5496)', () => {
  const cfg = JSON.parse(readFileSync('config/agencies/sfmta.json', 'utf8')) as { searchAliases?: string[] };
  const catalog = [
    { slug: 'sfmta', name: 'San Francisco Municipal Transportation Agency (SFMTA - Muni)', cities: ['San Francisco'] },
    { slug: 'n-other', name: 'San Mateo County Transit (SamTrans)', cities: ['San Carlos'] },
  ];
  const store = {
    catalog: async () => catalog, available: async () => new Set(catalog.map(a => a.slug)),
    meta: async () => new Map([['sfmta', { shortName: 'SFMTA', parentAgency: null, searchAliases: cfg.searchAliases }], ['n-other', { shortName: '', parentAgency: null }]]),
    summaries: async () => [],
  } as unknown as AtlasStore;
  it('the config names it', () => {
    expect(cfg.searchAliases).toContain('SF Muni');
  });
  it('every agency lookup resolves it, and the names that already worked still do', async () => {
    data.useStore(store);
    for (const q of ['SF Muni', 'San Francisco Muni', 'SFMTA']) expect((await data.findAgency(q))?.slug, q).toBe('sfmta');
  });
});
