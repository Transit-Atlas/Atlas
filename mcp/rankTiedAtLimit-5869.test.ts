/**
 * CIV-5869: rank_agencies' limit cut a tie group silently: at limit 20 the last row shown was Brampton (rank 14,
 * tiedWith 2) alone, the other tied agencies unnamed; at limit 12 Calgary alone at its tie. The agencies past the
 * rows that share the cutoff rank are now named, with their count, instead of the last row reading as alone.
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { splitPaths, splitStore } from '../shared/mcpSplitStore';
import { PERIOD_KEYS } from '../shared/rules/periods';
import { MCP_ANSWER_NOTES } from './answerNotes';
import type { RankAgency } from '../shared/mcpStore';

// Routes meeting every 10 at midday: aHigh 5, bMid 3, cTie1/dTie2/eTie3 2 (one tie group, rank 3), fLow 1.
const plan: Record<string, Array<number | null>> = { aHigh: [5, 5, 5, 5, 5], bMid: [5, 5, 5, 60], cTie1: [5, 5, 60], dTie2: [5, 5, 60], eTie3: [5, 5, 60], fLow: [5, 60] };
const slugs = Object.keys(plan);
const agencies: RankAgency[] = slugs.map(slug => ({ slug, name: slug, partOf: null, region: 'Ontario', country: 'Canada', railRoutes: 0, weekdayRoutes: plan[slug].length, kind: 'bus' }));
const files: Record<string, unknown> = {
  [splitPaths.manifest]: { releaseId: 'r', builtAt: '2026-12-14', agencies: slugs },
  [splitPaths.catalog]: agencies.map(a => ({ slug: a.slug, name: a.name, region: 'Ontario', cities: [], lastFeedExpiry: '20991231' })),
  [splitPaths.meta]: Object.fromEntries(slugs.map(s => [s, { shortName: null, parentAgency: null }])),
  [splitPaths.rankAgencies]: agencies,
  [splitPaths.rankWaits('Weekday')]: Object.fromEntries(slugs.map(s => [s, plan[s].map(w => PERIOD_KEYS.map(() => w))])),
  ...Object.fromEntries(slugs.map(s => [splitPaths.rankLabels(s), { Weekday: plan[s].map((_, r) => [`${r + 1}`, `${s} ${r + 1}`]) }])),
};

type Out = { ranking: Array<{ agency: string; rank: number; tiedWith: number }>; tiedAtCutoffAgencies?: string[]; tiedAtCutoffNote?: string };

describe('rank_agencies names the tie group the limit cuts (CIV-5869)', () => {
  data.useStore(splitStore(async path => (files[path] ?? null) as never));

  it('limit 3 ends inside the rank-3 tie: the two agencies past the rows are named, with the count', async () => {
    const out = await handlers.rank_agencies({ period: 'midday', every: 10, limit: 3 }) as Out;
    expect(out.ranking.map(r => r.agency)).toEqual(['aHigh', 'bMid', 'cTie1']);
    expect(out.ranking[2]).toMatchObject({ rank: 3, tiedWith: 2 });
    expect(out.tiedAtCutoffAgencies).toEqual(['dTie2', 'eTie3']);
    expect(out.tiedAtCutoffNote).toBe(MCP_ANSWER_NOTES.rankTiedAtCutoff(3, 2, 3));
    expect(out.tiedAtCutoffNote).toMatch(/2 more agencies share that rank/);
  });

  it('limit 4 ends on the next tied agency: only the one past the rows is named', async () => {
    const out = await handlers.rank_agencies({ period: 'midday', every: 10, limit: 4 }) as Out;
    expect(out.tiedAtCutoffAgencies).toEqual(['eTie3']);
    expect(out.tiedAtCutoffNote).toMatch(/1 more agency shares that rank/);
  });

  it('limit 5 shows the whole tie group: nothing is disclosed', async () => {
    const out = await handlers.rank_agencies({ period: 'midday', every: 10, limit: 5 }) as Out;
    expect(out.ranking.map(r => r.agency)).toEqual(['aHigh', 'bMid', 'cTie1', 'dTie2', 'eTie3']);
    expect(out.tiedAtCutoffAgencies).toBeUndefined();
    expect(out.tiedAtCutoffNote).toBeUndefined();
  });

  it('no limit cut at all: nothing is disclosed', async () => {
    const out = await handlers.rank_agencies({ period: 'midday', every: 10 }) as Out;
    expect(out.tiedAtCutoffAgencies).toBeUndefined();
    expect(out.tiedAtCutoffNote).toBeUndefined();
  });
});
