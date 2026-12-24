/**
 * #2333 (CIV-4556): rank_agencies shows RANK_AGENCIES_MAX agencies at most (#2274), so each one says its own place and how
 * many share it, and an agency asked about (similar_to) that falls past the cap still gets its place.
 */
import { describe, expect, it } from 'vitest';
import * as data from '../../mcp/atlasData';
import { handlers } from '../../mcp/tools';
import { MCP_ANSWER_NOTES } from '../../mcp/answerNotes';
import { splitPaths, splitStore } from '../../shared/mcpSplitStore';
import { PERIOD_KEYS } from '../../shared/rules/periods';
import { RANK_AGENCIES_MAX } from '../../shared/rules/limits';
import type { RankAgency } from '../../shared/mcpStore';

// 30 agencies of 10 routes, three at each count of routes every 5 min (10 down to 1): a00-a02 meet with 10, a27-a29 with 1.
const slugs = Array.from({ length: 30 }, (_, i) => `a${String(i).padStart(2, '0')}`);
const meeting = (i: number) => 10 - Math.floor(i / 3);
const agencies: RankAgency[] = slugs.map(slug => ({ slug, name: slug, partOf: null, region: 'Ontario', country: 'Canada', railRoutes: 0, weekdayRoutes: 10, kind: 'bus' }));
const files: Record<string, unknown> = {
  [splitPaths.manifest]: { releaseId: 'r', builtAt: '2026-12-08', agencies: slugs },
  [splitPaths.catalog]: agencies.map(a => ({ slug: a.slug, name: a.name, region: 'Ontario', cities: [], lastFeedExpiry: '20991231' })),
  [splitPaths.meta]: Object.fromEntries(slugs.map(s => [s, { shortName: null, parentAgency: null }])),
  [splitPaths.rankAgencies]: agencies,
  [splitPaths.rankWaits('Weekday')]: Object.fromEntries(slugs.map((s, i) => [s, Array.from({ length: 10 }, (_, r) => PERIOD_KEYS.map(() => (r < meeting(i) ? 5 : 60)))])),
  ...Object.fromEntries(slugs.map(s => [splitPaths.rankLabels(s), { Weekday: Array.from({ length: 10 }, (_, r) => [`${r + 1}`, `${s} ${r + 1}`]) }])),
};

type Out = { ranking: Array<{ agency: string; rank: number; tiedWith: number }>; askedAgency?: { agency: string; rank: number; tiedWith: number; routesMeeting: number }; shownLimit?: string };

describe('rank_agencies says each agency\'s place (#2333)', () => {
  data.useStore(splitStore(async path => (files[path] ?? null) as never));

  it('gives every agency shown its rank, ties sharing it', async () => {
    const out = await handlers.rank_agencies({ period: 'midday', every: 10, limit: RANK_AGENCIES_MAX }) as Out;
    expect(out.ranking).toHaveLength(RANK_AGENCIES_MAX);
    expect(out.ranking.slice(0, 4).map(r => [r.agency, r.rank, r.tiedWith])).toEqual([['a00', 1, 2], ['a01', 1, 2], ['a02', 1, 2], ['a03', 4, 2]]);
  });

  it('gives an agency asked about its own place when it falls past the cap', async () => {
    const out = await handlers.rank_agencies({ period: 'midday', every: 10, similar_to: 'a28', limit: 100 }) as Out;
    expect(out.ranking.some(r => r.agency === 'a28')).toBe(false);
    expect(out.askedAgency).toMatchObject({ agency: 'a28', rank: 28, tiedWith: 2, routesMeeting: 1 });
    expect(out.shownLimit).toContain('of the 30 compared');
  });

  // CIV-5063: a limit over the rows' cap was cut with the note after every row, so answers said nothing; it now names the
  // number asked and comes before the ranking. Since CIV-6602 the rest follow as places (the last three tie at 28).
  it('says a limit over the cap is continued past the rows, before the rows', async () => {
    const out = await handlers.rank_agencies({ period: 'midday', every: 10, limit: 100 }) as Out & Record<string, unknown>;
    expect(out.ranking).toHaveLength(RANK_AGENCIES_MAX);
    expect(out.shownLimit).toBe(MCP_ANSWER_NOTES.rankPlacesPast(100, RANK_AGENCIES_MAX, 30 - RANK_AGENCIES_MAX, 30, 28));
    expect(Object.keys(out).indexOf('shownLimit')).toBeLessThan(Object.keys(out).indexOf('ranking'));
  });

  it('adds no separate place when the asked agency is already shown', async () => {
    const out = await handlers.rank_agencies({ period: 'midday', every: 10, similar_to: 'a04' }) as Out;
    expect(out.askedAgency).toBeUndefined();
    expect(out.ranking.find(r => r.agency === 'a04')).toMatchObject({ rank: 4, tiedWith: 2 });
  });
});
