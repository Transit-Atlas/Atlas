/**
 * CIV-4971 (Transit-Atlas/Atlas-Internal#1532): "which Ontario agencies have the fewest routes every 30 min at weekday midday"
 * had only the descending list. order fewest reads the same counts the other way up; an agency with no route running then
 * (Ontario Northland, 0 of 0) is named apart, never ranked fewest.
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { splitPaths, splitStore } from '../shared/mcpSplitStore';
import { PERIOD_KEYS } from '../shared/rules/periods';
import type { RankAgency } from '../shared/mcpStore';

// Routes meeting every 10 at midday: big 3, mid 1, zeroA and zeroB 0 (they run, every 60), idle none running at all.
const plan: Record<string, Array<number | null>> = { big: [5, 5, 5, 60], mid: [5, 60], zeroA: [60, 60], zeroB: [60], idle: [null, null] };
const slugs = Object.keys(plan);
const agencies: RankAgency[] = slugs.map(slug => ({ slug, name: slug, partOf: null, region: 'Ontario', country: 'Canada', railRoutes: 0, weekdayRoutes: plan[slug].length, kind: 'bus' }));
const files: Record<string, unknown> = {
  [splitPaths.manifest]: { releaseId: 'r', builtAt: '2026-12-11', agencies: slugs },
  [splitPaths.catalog]: agencies.map(a => ({ slug: a.slug, name: a.name, region: 'Ontario', cities: [], lastFeedExpiry: '20991231' })),
  [splitPaths.meta]: Object.fromEntries(slugs.map(s => [s, { shortName: null, parentAgency: null }])),
  [splitPaths.rankAgencies]: agencies,
  [splitPaths.rankWaits('Weekday')]: Object.fromEntries(slugs.map(s => [s, plan[s].map(w => PERIOD_KEYS.map(() => w))])),
  ...Object.fromEntries(slugs.map(s => [splitPaths.rankLabels(s), { Weekday: plan[s].map((_, r) => [`${r + 1}`, `${s} ${r + 1}`]) }])),
};

type Out = { ranking: Array<{ agency: string; rank: number; tiedWith: number; routesMeeting: number }>; agenciesCompared: number; order?: string; noFigureInPeriod?: string[]; askedAgency?: { inRanking?: boolean; whyNot?: string } };

describe('rank_agencies order fewest (CIV-4971)', () => {
  data.useStore(splitStore(async path => (files[path] ?? null) as never));

  it('lists the fewest first from the same counts, ties sharing rank 1, and names the agency with no service apart', async () => {
    const out = await handlers.rank_agencies({ period: 'midday', every: 10, order: 'fewest' }) as Out;
    expect(out.ranking.map(r => [r.agency, r.rank, r.tiedWith, r.routesMeeting])).toEqual([['zeroA', 1, 1, 0], ['zeroB', 1, 1, 0], ['mid', 3, 0, 1], ['big', 4, 0, 3]]);
    expect(out.agenciesCompared).toBe(4);
    expect(out.noFigureInPeriod).toEqual(['idle']);
    expect(out.order).toContain('fewest first');
  });

  it('says why an agency asked about with no service then is not ranked', async () => {
    const out = await handlers.rank_agencies({ period: 'midday', every: 10, order: 'fewest', agency: 'idle' }) as Out;
    expect(out.askedAgency).toMatchObject({ inRanking: false });
    expect(out.askedAgency?.whyNot).toContain('none of its routes has a frequency figure');
  });

  it('leaves the default order as it was: the most first, every agency ranked', async () => {
    const out = await handlers.rank_agencies({ period: 'midday', every: 10 }) as Out;
    expect(out.ranking.map(r => r.agency)).toEqual(['big', 'mid', 'idle', 'zeroA', 'zeroB']);
    expect(out.noFigureInPeriod).toBeUndefined();
    expect(out.order).toBeUndefined();
  });
});
