/**
 * #2274 (CIV-4435): rank_agencies failed 12 times on the hosted MCP on 2026-11-22 with "Too many subrequests": every
 * agency shown read its own file, and a limit of 100 read past the Worker's cap. RANK_AGENCIES_MAX (20) fixed it, and
 * since CIV-3165 the files come through the R2 binding. This counts the files one cold call reads at its heaviest
 * (every agency, every parent agency, limit 100), so a change that reads per agency again fails here, not on the server.
 * CIV-4940 (#1522): it went over again on 2026-12-09 as parent agencies gained feeds, each read its own route-names file;
 * a day's route names now come in one file for every agency, so the reads no longer grow with the agencies.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as data from '../../mcp/atlasData';
import { handlers } from '../../mcp/tools';
import { PARENT_AGENCIES } from '../../shared/parentAgencyList';
import { splitPaths, splitStore } from '../../shared/mcpSplitStore';
import { PERIOD_KEYS } from '../../shared/rules/periods';
import { RANK_AGENCIES_MAX } from '../../shared/rules/limits';
import type { RankAgency } from '../../shared/mcpStore';

/** Files one rank call may read: the Workers free plan's 50 fetches a call, the tightest cap (R2 binding calls, which the hosted MCP uses since CIV-3165, allow 1,000). 42 on 2026-12-07; each new feed of a parent agency adds one. */
const READ_BUDGET = 50;

// The parent agencies' real feeds, as config names them: each one's labels file is read to count the parent's routes once.
const members = readdirSync('config/agencies').filter(f => f.endsWith('.json')).flatMap(f => {
  const c = JSON.parse(readFileSync(`config/agencies/${f}`, 'utf8')) as { slug?: string; parentAgency?: string };
  const parent = PARENT_AGENCIES.find(p => p.slug === c.parentAgency);
  return parent ? [{ slug: c.slug ?? f.replace(/\.json$/, ''), partOf: parent.name }] : [];
});
const solo = Array.from({ length: 150 }, (_, i) => ({ slug: `solo-${i}`, partOf: null as string | null }));
const agencies: RankAgency[] = [...members, ...solo].map(a => ({ ...a, name: a.slug, region: 'Ontario', country: 'Canada', railRoutes: 0, weekdayRoutes: 3, kind: 'bus' }));
const route = (slug: string, i: number) => [`${i + 1}`, `${slug} ${i + 1}`];
const files: Record<string, unknown> = {
  [splitPaths.manifest]: { releaseId: 'r', builtAt: '2026-12-07', agencies: agencies.map(a => a.slug) },
  [splitPaths.catalog]: agencies.map(a => ({ slug: a.slug, name: a.name, region: 'Ontario', cities: [], lastFeedExpiry: '20991231' })),
  [splitPaths.meta]: Object.fromEntries(agencies.map(a => [a.slug, { shortName: null, parentAgency: a.partOf }])),
  [splitPaths.rankAgencies]: agencies,
  [splitPaths.rankWaits('Weekday')]: Object.fromEntries(agencies.map(a => [a.slug, [0, 1, 2].map(() => PERIOD_KEYS.map(() => 5))])),
  ...Object.fromEntries(agencies.map(a => [splitPaths.rankLabels(a.slug), { Weekday: [0, 1, 2].map(i => route(a.slug, i)) }])),
};
const dayFile = { [splitPaths.rankLabelsDay('Weekday')]: Object.fromEntries(agencies.map(a => [a.slug, [0, 1, 2].map(i => route(a.slug, i))])) };
const rank = async (have: Record<string, unknown>) => {
  const read = new Set<string>();
  data.useStore(splitStore(async path => { read.add(path); return (have[path] ?? null) as never; }));
  const out = await handlers.rank_agencies({ period: 'midday', every: 10, limit: 100 }) as { ranking: Array<{ routes: string[] }> };
  return { out, read };
};

describe('rank_agencies reads a bounded number of files (#2274)', () => {
  it(`reads at most ${READ_BUDGET} files for a limit-100 ranking of every agency, cold`, async () => {
    expect(members.length, 'config names parent agencies\' feeds').toBeGreaterThan(0);
    const { out, read } = await rank({ ...files, ...dayFile });
    expect(out.ranking).toHaveLength(RANK_AGENCIES_MAX);
    expect(read.size, [...read].join('\n')).toBeLessThanOrEqual(READ_BUDGET);
  });
  it('CIV-4940: reads no agency\'s own route-names file when the day\'s file is there, so the count stays fixed as agencies are added', async () => {
    const { out, read } = await rank({ ...files, ...dayFile });
    expect([...read].filter(p => p.startsWith('rank/labels/'))).toEqual([]);
    expect(read.size, [...read].join('\n')).toBeLessThanOrEqual(12);
    expect(out.ranking[0].routes.length).toBeGreaterThan(0);
  });
  it('CIV-4940: a release built before the day\'s file still ranks, from each agency\'s own file', async () => {
    const before = await rank(files);
    const after = await rank({ ...files, ...dayFile });
    expect(before.out.ranking).toEqual(after.out.ranking);
  });
});
