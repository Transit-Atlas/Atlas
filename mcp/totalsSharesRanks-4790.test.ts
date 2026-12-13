/**
 * CIV-4790 (Ryan's pick, 2026-12-09), CIV-4770: the server does the sums and shares. buses_needed gives the agency total (the
 * one Studio's Fleet page reads), rank_agencies and compare_agencies give a share with its base named and the agency's own
 * place, and list_agencies gives agency and route totals by country or region.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as data from './atlasData';
import { handlers } from './tools';
import { agencyFleet } from '../shared/studioVehicles';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitPaths, splitStore } from '../shared/mcpSplitStore';
import coverage from '../shared/data/atlas-coverage.json';
import { coverageTotals } from '../shared/agencyIndex';
import { PERIOD_KEYS } from '../shared/rules/periods';
import type { RankAgency } from '../shared/mcpStore';

// 12 agencies: Ontario a00-a07 (10 routes each, a-th meets every 10 with 10-i routes, 2 not running at midday), Alberta b0-b2, US u0-u1.
const spec = [
  ...Array.from({ length: 8 }, (_, i) => ({ slug: `a0${i}`, region: 'Ontario', country: 'Canada', routes: 10, meet: 10 - i, running: i === 0 ? 8 : 10 })),
  ...Array.from({ length: 3 }, (_, i) => ({ slug: `b0${i}`, region: 'Alberta', country: 'Canada', routes: 4, meet: 1, running: 4 })),
  ...Array.from({ length: 2 }, (_, i) => ({ slug: `u0${i}`, region: 'Ohio', country: 'United States', routes: 6, meet: 6, running: 6 })),
];
const slugs = spec.map(s => s.slug);
const agencies: RankAgency[] = spec.map(s => ({ slug: s.slug, name: s.slug.toUpperCase(), partOf: null, region: s.region, country: s.country, railRoutes: 0, weekdayRoutes: s.routes, kind: 'bus' }));
const midday = PERIOD_KEYS.indexOf('midday');
const files: Record<string, unknown> = {
  [splitPaths.manifest]: { releaseId: 'r', builtAt: '2026-12-09', agencies: slugs },
  [splitPaths.catalog]: agencies.map(a => ({ slug: a.slug, name: a.name, region: a.region, cities: [], lastFeedExpiry: '20991231' })),
  [splitPaths.meta]: Object.fromEntries(slugs.map(s => [s, { shortName: null, parentAgency: null }])),
  [splitPaths.rankAgencies]: agencies,
  [splitPaths.rankWaits('Weekday')]: Object.fromEntries(spec.map(s => [s.slug, Array.from({ length: s.routes }, (_, r) => PERIOD_KEYS.map((_, k) => (k !== midday ? 5 : r >= s.running ? null : r < s.meet ? 5 : 60)))])),
  ...Object.fromEntries(slugs.map(s => [splitPaths.rankLabels(s), { Weekday: Array.from({ length: 10 }, (_, r) => [`${r + 1}`, `${s} ${r + 1}`]) }])),
};

const useSplit = () => data.useStore(splitStore(async path => (files[path] ?? null) as never));

describe('rank_agencies shares and places (CIV-4790)', () => {
  beforeEach(useSplit);

  it('names the base of every share', async () => {
    const out = await handlers.rank_agencies({ period: 'midday', every: 10, country: 'Canada', region: 'Ontario' }) as { ranking: Array<{ agency: string; routesMeeting: number; routesRunningInPeriod: number; share: { percent: number; of: string } }> };
    // a00: 10 routes, 8 running at midday, 8 meeting.
    const a00 = out.ranking.find(r => r.agency === 'A00')!;
    expect(a00).toMatchObject({ routesMeeting: 8, routesRunningInPeriod: 8, share: { percent: 100 } });
    expect(a00.share.of).toMatch(/^8 of the 8 routes running on weekdays in the Midday/);
    expect(out.ranking.find(r => r.agency === 'A03')).toMatchObject({ routesMeeting: 7, routesRunningInPeriod: 10, share: { percent: 70 } });
  });

  it('ranks by share on request, and gives the asked agency its place even when past the rows shown', async () => {
    const byCount = await handlers.rank_agencies({ period: 'midday', every: 10, region: 'Ontario', agency: 'A07', limit: 3 }) as { ranking: Array<{ agency: string }>; askedAgency: Record<string, unknown> };
    expect(byCount.ranking.map(r => r.agency)).toEqual(['A01', 'A00', 'A02']);
    // Counts: a01 9, a00 and a02 8, a03 7 ... a07 3.
    expect(byCount.askedAgency).toMatchObject({ agency: 'A07', ofAgencies: 8, routesMeeting: 3, routesRunningInPeriod: 10, share: { percent: 30 } });
    const byShare = await handlers.rank_agencies({ period: 'midday', every: 10, region: 'Ontario', rank_by: 'share', limit: 3 }) as { ranking: Array<{ agency: string; rank: number }>; rankedBy: string };
    expect(byShare.ranking[0]).toMatchObject({ agency: 'A00', rank: 1 });
    expect(byShare.rankedBy).toMatch(/share/);
  });

  it('says so when the asked agency is outside the filters', async () => {
    const out = await handlers.rank_agencies({ period: 'midday', every: 10, region: 'Ontario', agency: 'U00' }) as { askedAgency: { inRanking: boolean; whyNot: string } };
    expect(out.askedAgency).toMatchObject({ inRanking: false });
    expect(out.askedAgency.whyNot).toContain('outside the country, region, kind or size');
  });
});

describe('compare_agencies share and place (CIV-4790)', () => {
  it('gives each agency a share with its base, from the counts beside it, and its place among all agencies ranked', async () => {
    const fx = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
    const features = fx.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
    data.useStore(memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never } }));
    const out = await handlers.compare_agencies({ agencies: ['Fixture Transit'], period: 'AM peak', every: 30 }) as { agencies: Array<{ routesMeeting: number; routesRunningInPeriod: number; share: { percent: number | null; of: string }; place?: { byRoutesMeeting: { rank: number; ofAgencies: number } } }>; shareNote: string };
    const row = out.agencies[0];
    expect(row.routesRunningInPeriod).toBeGreaterThan(0);
    expect(row.share.of).toMatch(new RegExp(`^${row.routesMeeting} of the ${row.routesRunningInPeriod} routes running on weekdays in the AM peak`));
    expect(row.share.percent).toBe(Math.round((row.routesMeeting / row.routesRunningInPeriod) * 100));
    expect(out.shareNote).toContain('never of the whole network');
    if (row.place) expect(row.place.byRoutesMeeting).toMatchObject({ rank: 1, ofAgencies: 1 });
  });
});

describe('list_agencies totals (CIV-4770)', () => {
  beforeEach(useSplit);
  const site = coverage.public;
  it("gives the site's own totals, by country, and what this server answers for apart from them", async () => {
    const out = await handlers.list_agencies({}) as { totals: { agencies: number; routes: number; byCountry: Array<{ name: string; agencies: number; routes: number }>; answeredHere: { agencies: number; routes: number }; notAnsweredHere: { agencies: number; routes: number }; routeMeans: string } };
    // The Agencies page's count and the agency pages' route counts (shared/data/atlas-coverage.json), never this server's own sum.
    expect(out.totals).toMatchObject({ agencies: site.agencies, routes: site.routes });
    expect(out.totals.byCountry).toEqual(site.byCountry.map(c => ({ name: c.country, agencies: c.agencies, routes: c.routes })));
    expect(out.totals.answeredHere).toEqual({ agencies: 13, routes: 104 });
    expect(out.totals.notAnsweredHere).toEqual({ agencies: site.agencies - 13, routes: site.routes - 104 });
    expect(out.totals.routeMeans).toContain('weekday');
  });
  it('totals a country by region and a region alone, from the same file', async () => {
    const ca = site.byCountry.find(c => c.country === 'Canada')!;
    const out = await handlers.list_agencies({ country: 'Canada' }) as { totals: { agencies: number; routes: number; byRegion: Array<{ name: string; agencies: number; routes: number }> } };
    expect(out.totals).toMatchObject({ agencies: ca.agencies, routes: ca.routes });
    expect(out.totals.byRegion.find(r => r.name === 'Ontario')).toMatchObject({ agencies: site.byRegion.find(r => r.region === 'Ontario')!.agencies });
    const on = await handlers.list_agencies({ region: 'Ontario' }) as { totals: { agencies: number; routes: number; byRegion?: unknown } };
    expect(on.totals).toMatchObject({ agencies: site.byRegion.find(r => r.region === 'Ontario')!.agencies, routes: site.byRegion.find(r => r.region === 'Ontario')!.routes });
    expect(on.totals.byRegion).toBeUndefined();
  });
  it('is what coverageTotals gives for the site\'s agency summaries', () => {
    const rows = [
      { slug: 'x', region: 'Ontario', country: 'Canada', routeCount: 5, routes: [] }, { slug: 'y', region: 'Ontario', country: 'Canada', routeCount: 7, routes: [] }, { slug: 'z', region: 'Ohio', country: 'United States', routeCount: 3, routes: [] },
    ];
    expect(coverageTotals(rows as never)).toMatchObject({ routes: 15, byCountry: [{ country: 'Canada', agencies: 2, routes: 12 }, { country: 'United States', agencies: 1, routes: 3 }] });
  });
});

describe('buses_needed agency total (CIV-4790)', () => {
  const group = (routes: string[], scheduled: number, atTarget: Record<number, number>) => ({ routes, scheduled, implied: scheduled, runningMin: 60, layoverMin: 10, atTarget });
  const groups = [group(['1'], 9, { 10: 7, 15: 5 }), group(['2', '3'], 4, { 10: 3, 15: 2 }), group(['4'], 2, { 10: 2 })];
  const vehicles = { feed: 'f.zip', referenceDate: '2026-11-17', periods: { midday: groups } };
  const setup = () => data.useStore(memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: [] as never }, vehicles: { fixture: vehicles as never } }));

  it('equals what Studio\'s Fleet page adds up, never a hand sum', async () => {
    setup();
    const out = await handlers.buses_needed({ agency: 'Fixture Transit', period: 'midday' }) as { agencyTotal: { scheduledNow: number; neededAt: Record<string, number>; groups: number; routes: number; formedBy: string; noTotalFor?: string[] } };
    const fleet = agencyFleet(vehicles as never, 'midday')!;
    expect(out.agencyTotal.scheduledNow).toBe(fleet.scheduled);
    expect(out.agencyTotal).toMatchObject({ scheduledNow: 15, groups: 3, routes: 4 });
    expect(out.agencyTotal.neededAt['every 10 min']).toBe(12);
    // The 15-minute figure is missing from one group, so there is no total for it, and the answer says so.
    expect(out.agencyTotal.neededAt['every 15 min']).toBeUndefined();
    expect(out.agencyTotal.noTotalFor).toContain('every 15 min');
    expect(out.agencyTotal.formedBy).toContain('3 groups');
  });

  it('keeps the single target asked for, and a route answer carries the total too', async () => {
    setup();
    const one = await handlers.buses_needed({ agency: 'Fixture Transit', period: 'midday', every: 10 }) as { agencyTotal: { neededAt: Record<string, number> } };
    expect(Object.keys(one.agencyTotal.neededAt)).toEqual(['every 10 min']);
    const route = await handlers.buses_needed({ agency: 'Fixture Transit', route: '1', period: 'midday' }) as { groups: unknown[]; agencyTotal: { scheduledNow: number } };
    expect(route.groups).toHaveLength(1);
    expect(route.agencyTotal.scheduledNow).toBe(15);
  });
});
