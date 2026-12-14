/**
 * Atlas-Internal#1555: rank_agencies names at most RANK_ROUTES_SHOWN routes per row (full lists ran a PM-peak every-30
 * ranking to 102,000 characters), while routesMeeting stays the whole count and routesListed says how to get the rest.
 */
import { describe, expect, it } from 'vitest';
import * as data from '../../mcp/atlasData';
import { handlers } from '../../mcp/tools';
import { splitPaths, splitStore } from '../../shared/mcpSplitStore';
import { PERIOD_KEYS } from '../../shared/rules/periods';
import { RANK_ROUTES_SHOWN } from '../../shared/rules/limits';
import type { RankAgency } from '../../shared/mcpStore';

// big runs RANK_ROUTES_SHOWN + 5 routes every 5 min; small runs 3.
const counts: Record<string, number> = { big: RANK_ROUTES_SHOWN + 5, small: 3 };
const slugs = Object.keys(counts);
const agencies: RankAgency[] = slugs.map(slug => ({ slug, name: slug, partOf: null, region: 'Ontario', country: 'Canada', railRoutes: 0, weekdayRoutes: counts[slug], kind: 'bus' }));
const files: Record<string, unknown> = {
  [splitPaths.manifest]: { releaseId: 'r', builtAt: '2026-12-11', agencies: slugs },
  [splitPaths.catalog]: agencies.map(a => ({ slug: a.slug, name: a.name, region: 'Ontario', cities: [], lastFeedExpiry: '20991231' })),
  [splitPaths.meta]: Object.fromEntries(slugs.map(s => [s, { shortName: null, parentAgency: null }])),
  [splitPaths.rankAgencies]: agencies,
  [splitPaths.rankWaits('Weekday')]: Object.fromEntries(slugs.map(s => [s, Array.from({ length: counts[s] }, () => PERIOD_KEYS.map(() => 5))])),
  ...Object.fromEntries(slugs.map(s => [splitPaths.rankLabels(s), { Weekday: Array.from({ length: counts[s] }, (_, r) => [`${r + 1}`, `${s} ${r + 1}`]) }])),
};

type Row = { agency: string; routesMeeting: number; routes: string[]; routesListedNote?: string };

describe('rank_agencies caps each row\'s route list (#1555)', () => {
  data.useStore(splitStore(async path => (files[path] ?? null) as never));

  it('names RANK_ROUTES_SHOWN routes and keeps the whole count', async () => {
    const { ranking } = await handlers.rank_agencies({ period: 'midday', every: 10 }) as { ranking: Row[] };
    const big = ranking.find(r => r.agency === 'big')!;
    expect(big.routesMeeting).toBe(RANK_ROUTES_SHOWN + 5);
    expect(big.routes).toHaveLength(RANK_ROUTES_SHOWN);
    expect(big.routesListedNote).toContain(`${RANK_ROUTES_SHOWN} of the ${RANK_ROUTES_SHOWN + 5}`);
    expect(big.routesListedNote).toContain('routes_at_frequency');
  });

  it('lists a short row whole, with no note', async () => {
    const { ranking } = await handlers.rank_agencies({ period: 'midday', every: 10 }) as { ranking: Row[] };
    const small = ranking.find(r => r.agency === 'small')!;
    expect(small.routes).toHaveLength(3);
    expect(small.routesListedNote).toBeUndefined();
  });
});
