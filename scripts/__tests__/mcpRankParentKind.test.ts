import { describe, expect, it } from 'vitest';
import * as data from '../../mcp/atlasData';
import { handlers } from '../../mcp/tools';
import { PARENT_AGENCIES } from '../../shared/parentAgencyList';
import type { AtlasStore } from '../../shared/mcpStore';

// #2237 (CIV-4375): exo ranked as "rail only" with 222 weekday routes: its train feed is rail, its sector feeds are
// buses, and a parent counted as rail when any feed was. A parent is rail only when every feed is, as one feed is (CIV-2025).
const exo = PARENT_AGENCIES.find(p => p.slug === 'exo')!;
const catalog = [
  { slug: 'exo', name: 'exo trains', region: 'Quebec', cities: ['Montreal'], lastFeedExpiry: '20991231' },
  { slug: 'exo-chambly', name: 'exo Chambly', region: 'Quebec', cities: ['Chambly'], lastFeedExpiry: '20991231' },
];
const row = (slug: string, kind: 'bus' | 'rail', railRoutes: number, weekdayRoutes: number) => ({ slug, name: slug, region: 'Quebec', country: 'Canada', partOf: exo.name, railRoutes, weekdayRoutes, kind });
const store = {
  catalog: async () => catalog, available: async () => new Set(catalog.map(a => a.slug)),
  meta: async () => new Map(catalog.map(a => [a.slug, { shortName: null, parentAgency: exo.name }])),
  index: async () => null, routeFeatures: async () => [], vehicles: async () => null,
  rankAgencies: async () => [row('exo', 'rail', 6, 6), row('exo-chambly', 'bus', 0, 20)],
  rankWaits: async () => ({ exo: [], 'exo-chambly': [] }),
  rankLabels: async () => ({}),
} as unknown as AtlasStore;

describe('a parent agency with rail and bus feeds (#2237)', () => {
  it('ranks as buses and some rail, and is left out of a rail-only ranking', async () => {
    data.useStore(store);
    const all = await handlers.rank_agencies({ region: 'Quebec', period: 'midday', every: 30 }) as { ranking: Array<{ agency: string; kind: string; weekdayRoutes: number }> };
    expect(all.ranking).toEqual([expect.objectContaining({ agency: exo.name, kind: 'buses and some rail' })]);
    const rail = await handlers.rank_agencies({ region: 'Quebec', period: 'midday', every: 30, kind: 'rail' }) as { agenciesCompared: number };
    expect(rail.agenciesCompared).toBe(0);
  });
});
