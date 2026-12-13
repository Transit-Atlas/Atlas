/**
 * CIV-5209: the backfills' and the refresh's copied headline loop is now weekdayHeadlines, and the backfills' copied
 * write is writeChangedSnapshots. These hold each against the loop it replaced, feature for feature.
 */
import { describe, expect, it } from 'vitest';
import { historyHeadlineWins, weekdayHeadlines } from '../historyHeadlinePick';
import { writeChangedSnapshots } from '../historyBackfillSnapshot';
import { backfillRouteKey, historyRouteKey } from '../historyRouteKey';
import type { HeadwayByPeriod } from '../../shared/config';

type F = { properties: Record<string, unknown> };

/** The refresh's and the MDB backfill's loop as it was. */
function periodsBefore(features: F[], keyOf: (p: Record<string, unknown>) => string | null | undefined) {
  const current: Record<string, { headway: number; tier: string | null; routeLongName?: string; headwayByPeriod?: HeadwayByPeriod }> = {};
  for (const f of features) {
    const p = f.properties;
    if (p.day !== 'Weekday' || p.directionId !== 0) continue;
    const sn = keyOf(p);
    if (!sn) continue;
    const h = p.headway != null ? Number(p.headway) : null;
    if (h == null) continue;
    const t = p.tier != null ? String(p.tier) : null;
    const ln = p.routeLongName ? String(p.routeLongName) : undefined;
    const byp = p.headwayByPeriod as HeadwayByPeriod | undefined;
    if (historyHeadlineWins({ headway: h, headwayByPeriod: byp }, current[sn])) {
      current[sn] = { headway: h, tier: t, routeLongName: ln ?? current[sn]?.routeLongName, headwayByPeriod: byp ?? undefined };
    }
  }
  return current;
}

/** The CDTA and GCRTA backfills' loop as it was. */
function smallestBefore(features: F[]) {
  const current: Record<string, { headway: number; tier: string | null; routeLongName?: string }> = {};
  for (const f of features) {
    const p = f.properties;
    if (p.day !== 'Weekday' || p.directionId !== 0) continue;
    const sn = backfillRouteKey(p);
    if (!sn) continue;
    const h = p.headway != null ? Number(p.headway) : null;
    if (h == null) continue;
    const t = p.tier != null ? String(p.tier) : null;
    const ln = p.routeLongName ? String(p.routeLongName) : undefined;
    if (!current[sn] || h < current[sn].headway) current[sn] = { headway: h, tier: t, routeLongName: ln ?? current[sn]?.routeLongName };
  }
  return current;
}

// Brampton 1's case (CIV-1081) and its neighbours: a short turn with the smallest headway and no period values, a
// later feature with none, a long name only on the loser, a null headway, a weekend feature and direction 1.
const byp = { amPeak: 10, midday: 15 } as unknown as HeadwayByPeriod;
const noByp = { amPeak: null } as unknown as HeadwayByPeriod;
const features: F[] = [
  { properties: { day: 'Weekday', directionId: 0, routeShortName: '1', routeId: 'r1', headway: 29, tier: 'frequent', routeLongName: 'Queen', headwayByPeriod: byp } },
  { properties: { day: 'Weekday', directionId: 0, routeShortName: '1', routeId: 'r1', headway: 27, tier: 'frequent', headwayByPeriod: noByp } },
  { properties: { day: 'Weekday', directionId: 0, routeShortName: '2', routeId: 'r2', headway: 40, tier: null, headwayByPeriod: null } },
  { properties: { day: 'Weekday', directionId: 0, routeShortName: '2', routeId: 'r2', headway: 35, tier: 'basic', routeLongName: 'Main' } },
  { properties: { day: 'Weekday', directionId: 0, routeShortName: '2', routeId: 'r2', headway: 20, tier: 'good' } },
  { properties: { day: 'Weekday', directionId: 0, routeShortName: '3', routeId: 'r3', headway: null } },
  { properties: { day: 'Saturday', directionId: 0, routeShortName: '4', routeId: 'r4', headway: 5 } },
  { properties: { day: 'Weekday', directionId: 1, routeShortName: '4', routeId: 'r4', headway: 5 } },
  { properties: { day: 'Weekday', directionId: 0, routeShortName: '5', routeId: 'r5', headway: '12', tier: 'good', headwayByPeriod: byp } },
];

describe('the shared headline loop picks as each copy did (CIV-5209)', () => {
  it('periods: the refresh and MDB backfill rule', () => {
    expect(weekdayHeadlines(features, p => historyRouteKey(p))).toStrictEqual(periodsBefore(features, p => historyRouteKey(p)));
    expect(weekdayHeadlines(features, backfillRouteKey)).toStrictEqual(periodsBefore(features, backfillRouteKey));
  });
  it('smallest: the CDTA and GCRTA backfill rule, with no period values', () => {
    expect(weekdayHeadlines(features, backfillRouteKey, 'smallest')).toStrictEqual(smallestBefore(features));
  });
});

describe('writeChangedSnapshots, dry (CIV-5209)', () => {
  it('writes a snapshot for each route whose headline moved, with the body given, and touches no bucket', async () => {
    const current = weekdayHeadlines(features, backfillRouteKey);
    const r = await writeChangedSnapshots('x', '2026-12-31', current, (route, prevHeadway, processedAt) => ({ headway: route.headway, prevHeadway, processedAt }), { dryRun: true, previous: { 1: { headway: 29 }, 2: { headway: 30 } } });
    expect(r.changed).toEqual(['2', '5']);
    expect(r.latest).toEqual({ 1: { headway: 29 }, 2: { headway: 20 }, 5: { headway: 12 } });
    expect(r.snapshots.map(s => [s.key, JSON.parse(s.body).prevHeadway])).toEqual([['history/x/2/2026-12-31.json', 30], ['history/x/5/2026-12-31.json', null]]);
  });
});
