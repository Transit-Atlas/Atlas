/**
 * CIV-5241: "similar size" counts an agency's weekday routes without the occasional ones, so a suburban network is not
 * sized by its school runs (York Region Transit read as 122 routes). An agency whose every route is occasional keeps them
 * all, and a parent's route counts where any of its feeds runs it regularly.
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { rankEntries } from './rankCounts';
import { handlers } from './tools';
import { isOccasionalRoute } from '../shared/irregularRoutes';
import { splitPaths, splitStore } from '../shared/mcpSplitStore';
import { PERIOD_KEYS } from '../shared/rules/periods';
import type { RankAgency } from '../shared/mcpStore';

// [weekday routes, how many of them, from the last, are occasional]
const plan: Record<string, [number, number]> = { suburb: [12, 8], small: [2, 0], city: [12, 0], schools: [6, 3], coaches: [4, 4], bustang: [11, 8] };
const slugs = Object.keys(plan);
const agencies: RankAgency[] = slugs.map(slug => {
  const [n, off] = plan[slug];
  return { slug, name: slug, partOf: null, region: 'Ontario', country: 'Canada', railRoutes: 0, weekdayRoutes: n, kind: 'bus', ...(off ? { occasional: Array.from({ length: off }, (_, i) => n - off + i) } : {}) };
});
const labels = (s: string) => Array.from({ length: plan[s][0] }, (_, r) => [`${r + 1}`, `${s} ${r + 1}`]);
const files = (list: RankAgency[]): Record<string, unknown> => ({
  [splitPaths.manifest]: { releaseId: 'r', builtAt: '2026-12-11', agencies: slugs },
  [splitPaths.catalog]: list.map(a => ({ slug: a.slug, name: a.name, region: 'Ontario', cities: [], lastFeedExpiry: '20991231' })),
  [splitPaths.meta]: Object.fromEntries(slugs.map(s => [s, { shortName: null, parentAgency: null }])),
  [splitPaths.rankAgencies]: list,
  [splitPaths.rankWaits('Weekday')]: Object.fromEntries(slugs.map(s => [s, labels(s).map(() => PERIOD_KEYS.map(() => 10))])),
  ...Object.fromEntries(slugs.map(s => [splitPaths.rankLabels(s), { Weekday: labels(s) }])),
});
type Out = { peersOf: string; sizeRange: string; ranking: Array<{ agency: string; weekdayRoutes: number }> };
const similar = async (list: RankAgency[], to: string) => {
  const made = files(list);
  data.useStore(splitStore(async path => (made[path] ?? null) as never));
  return await handlers.rank_agencies({ period: 'midday', every: 15, similar_to: to }) as Out;
};

describe('similar size without occasional routes (CIV-5241)', () => {
  it('sizes the agency and its peers by their regular routes, and says so', async () => {
    const out = await similar(agencies, 'suburb');
    expect(out.peersOf).toBe('suburb: 4 weekday routes, leaving out 8 occasional, buses only');
    expect(out.sizeRange).toBe('2–8 weekday routes, leaving out occasional ones');
    // city (12) is no longer a peer; coaches, all occasional, keeps its 4. Each row still gives the agency's own full count.
    expect(out.ranking.map(r => [r.agency, r.weekdayRoutes]).sort()).toEqual([['coaches', 4], ['schools', 6], ['small', 2], ['suburb', 12]]);
    // A row over the size range says how many of its routes are the occasional ones left out of it.
    expect(out.ranking.find(r => r.agency === 'suburb')).toMatchObject({ weekdayRoutes: 12, ofThoseOccasional: 8 });
  });

  it('sizes an agency by all its routes, and says so, where none is regular or it is named for it', async () => {
    expect((await similar(agencies, 'coaches')).peersOf).toBe('coaches: 4 weekday routes, counting all of them (4 occasional), buses only');
    const named = await similar(agencies, 'bustang');
    expect(named.peersOf).toBe('bustang: 11 weekday routes, counting all of them (8 occasional), buses only');
    expect(named.sizeRange).toBe("6–22 weekday routes, leaving out other agencies' occasional ones");
    expect(named.ranking.map(r => r.agency).sort()).toEqual(['bustang', 'city']);
  });

  it('a named agency listed as its own parent keeps every route too (Bustang read as 3)', async () => {
    const out = await similar(agencies.map(a => (a.slug === 'bustang' ? { ...a, partOf: 'Bustang' } : a)), 'Bustang');
    expect(out.peersOf).toBe('Bustang: 11 weekday routes, counting all of them (8 occasional), buses only');
  });

  it('reads files built before it as it did: every route counts', async () => {
    const out = await similar(agencies.map(({ occasional: _, ...a }) => a), 'suburb');
    expect(out.peersOf).toBe('suburb: 12 weekday routes, buses only');
    expect(out.ranking.map(r => r.agency).sort()).toEqual(['bustang', 'city', 'schools', 'suburb']);
  });

  it('counts a parent agency\'s route once, regular where any feed runs it regularly', async () => {
    const made = { ...files(agencies), [splitPaths.rankLabels('small')]: { Weekday: [['1', 'A'], ['2', 'B']] }, [splitPaths.rankLabels('schools')]: { Weekday: [['1', 'A'], ['3', 'C'], ['4', 'D']] } };
    data.useStore(splitStore(async path => (made[path] ?? null) as never));
    const base = { region: 'New York', country: 'United States', partOf: 'MTA New York', railRoutes: 0, kind: 'bus' as const };
    const [entry] = await rankEntries([{ ...base, slug: 'small', name: 'small', weekdayRoutes: 2, occasional: [1] }, { ...base, slug: 'schools', name: 'schools', weekdayRoutes: 3, occasional: [0, 2] }], false);
    expect([entry.weekdayRoutes, entry.size]).toEqual([4, 2]);
  });

  it('is occasional only when the map setting hides every row', () => {
    const regular = { serviceClass: 'regular' }, school = { serviceClass: 'irregular' };
    expect([isOccasionalRoute([school, school]), isOccasionalRoute([school, regular]), isOccasionalRoute([])]).toEqual([true, false, false]);
  });
});
