/**
 * CIV-6602 (Atlas-Internal#1776): a top 30 was put together from country rankings, because one answer held 20 agencies at
 * most; it gave three of the four agencies tied at rank 28 and said no tie was cut. One call now gives every place asked
 * for, and the last one's tie whole.
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { TOOLS } from './toolDefs';
import { splitPaths, splitStore } from '../shared/mcpSplitStore';
import { PERIOD_KEYS } from '../shared/rules/periods';
import { RANK_AGENCIES_MAX, RANK_PLACES_MAX } from '../shared/rules/limits';
import type { RankAgency } from '../shared/mcpStore';

// Routes meeting the bar: 27 agencies with 60, 59 … 34, then four with 10 (rank 28), then 120 with none.
const counts = [...Array.from({ length: 27 }, (_, i) => 60 - i), 10, 10, 10, 10, ...Array.from({ length: 120 }, () => 0)];
const slug = (i: number) => `a${String(i + 1).padStart(3, '0')}`;
const slugs = counts.map((_, i) => slug(i));
const agencies: RankAgency[] = slugs.map((s, i) => ({ slug: s, name: s, partOf: null, region: 'Ontario', country: 'Canada', railRoutes: 0, weekdayRoutes: counts[i] + 1, kind: 'bus' }));
const waits = (n: number) => [...Array.from({ length: n }, () => 5), 60];
const files: Record<string, unknown> = {
  [splitPaths.manifest]: { releaseId: 'r', builtAt: '2026-12-21', agencies: slugs },
  [splitPaths.catalog]: agencies.map(a => ({ slug: a.slug, name: a.name, region: 'Ontario', cities: [], lastFeedExpiry: '20991231' })),
  [splitPaths.meta]: Object.fromEntries(slugs.map(s => [s, { shortName: null, parentAgency: null }])),
  [splitPaths.rankAgencies]: agencies,
  [splitPaths.rankWaits('Weekday')]: Object.fromEntries(slugs.map((s, i) => [s, waits(counts[i]).map(w => PERIOD_KEYS.map(() => w))])),
  ...Object.fromEntries(slugs.map((s, i) => [splitPaths.rankLabels(s), { Weekday: waits(counts[i]).map((_, r) => [`${r + 1}`, `${s} ${r + 1}`]) }])),
};
type Place = { rank: number; tiedWith: number; agency: string; routesMeeting: number; routesRunningInPeriod: number };
type Out = { ranking: Place[]; rankingContinued?: Place[]; shownLimit?: string; tiedAtCutoffAgencies?: string[] };

describe('a ranking of more agencies than its rows (CIV-6602)', () => {
  let read: string[] = [];
  data.useStore(splitStore(async path => { read.push(path); return (files[path] ?? null) as never; }));
  const rank = async (args: Record<string, unknown>) => { read = []; return await handlers.rank_agencies({ period: 'midday', every: 10, ...args }) as Out; };

  it('a top 30 gives every place in one answer, all four tied at rank 28 included', async () => {
    const out = await rank({ limit: 30 });
    expect(out.ranking).toHaveLength(RANK_AGENCIES_MAX);
    const all = [...out.ranking, ...out.rankingContinued!];
    expect(all.map(r => r.agency)).toEqual(slugs.slice(0, 31));
    expect(all.filter(r => r.rank === 28).map(r => [r.agency, r.tiedWith, r.routesMeeting, r.routesRunningInPeriod])).toEqual(slugs.slice(27, 31).map(s => [s, 3, 10, 11]));
    expect(out.tiedAtCutoffAgencies).toBeUndefined();
    expect(out.shownLimit).toContain('Give all 31, in one list. The last place given is 28, and every agency tied at it is listed.');
    // The hosted plan's read limit is why the rows stop at 20: the places past them read no route-name file.
    expect(read.filter(p => slugs.some(s => p === splitPaths.rankLabels(s))).length).toBeLessThanOrEqual(RANK_AGENCIES_MAX);
  });

  it('a tie too long to list stops at the number asked for and names the rest', async () => {
    const out = await rank({ limit: 30, order: 'fewest' });
    expect(out.ranking.length + out.rankingContinued!.length).toBe(30);
    expect(out.tiedAtCutoffAgencies).toHaveLength(90);
    expect(out.shownLimit).not.toContain('every agency tied at it is listed');
  });

  it(`gives ${RANK_PLACES_MAX} places at most, and the usual rows alone at 20 or fewer`, async () => {
    const most = await rank({ limit: 500 });
    expect(most.ranking.length + most.rankingContinued!.length).toBe(RANK_PLACES_MAX);
    const usual = await rank({ limit: RANK_AGENCIES_MAX });
    expect(usual.rankingContinued).toBeUndefined();
    expect(usual.shownLimit).toBeUndefined();
  });

  it('the tool says to ask for the whole number in one call', () => {
    const limit = (TOOLS.find(t => t.name === 'rank_agencies')!.inputSchema.properties as unknown as Record<string, { description: string }>).limit.description;
    expect(limit).toContain('a top 30: limit 30');
  });
});
