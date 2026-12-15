import { describe, expect, it } from 'vitest';
import {
  backfillSupplementalIdPrefixes, backfillSupplementalPolicy, buildSidecar, buildV2Routes, buildV2RoutesMerged, historyV2Enabled,
  splitFeaturesBySource, BUS_ONLY_NOTE,
} from '../historyV2.js';
import { historyWeekendPeriodsFor } from '../historyV2Flag.js';
import { visibilityCheck } from '../historyV2Build.js';

const wk = (short: string, h: number, extra: Record<string, unknown> = {}) => ({
  properties: { day: 'Weekday', directionId: 0, routeShortName: short, routeAllDayHeadway: h, ...extra },
});
const RAIL = 'https://example.org/gtfs_rail.zip';

describe('supplemental routes in the v2 snapshot', () => {
  const main = [wk('7', 15), wk('9', 30)];
  const rail = [wk('801', 10), wk('802', 12)];
  const merged = [...main, ...rail];
  const sources = [{ url: null, count: main.length }, { url: RAIL, count: rail.length }];

  it('splits merged features back by feed and refuses a mismatched count', () => {
    const parts = splitFeaturesBySource(merged, sources);
    expect(parts.map(p => [p.url, p.features.length])).toEqual([[null, 2], [RAIL, 2]]);
    expect(() => splitFeaturesBySource(merged, [{ url: null, count: 1 }])).toThrow();
  });

  it('includes supplemental routes and records which came from the rail feed', () => {
    const r = buildV2RoutesMerged(splitFeaturesBySource(merged, sources));
    expect(Object.keys(r.routes).sort()).toEqual(['7', '801', '802', '9']);
    expect(r.supplementalRoutes).toEqual({ [RAIL]: ['801', '802'] });
    expect(r.report.routes).toBe(4);
    expect(r.collisions).toEqual([]);
    expect(buildSidecar('s', '20260101', '20260101', r.routes, r.supplementalRoutes).supplementalRoutes).toEqual({ [RAIL]: ['801', '802'] });
  });

  it('an agency without supplemental feeds gets exactly the old result and no new sidecar field', () => {
    const old = buildV2Routes(main);
    const now = buildV2RoutesMerged(splitFeaturesBySource(main, [{ url: null, count: main.length }]));
    expect(now.routes).toEqual(old.routes);
    expect(now.report).toEqual(old.report);
    expect(buildSidecar('s', 'k', '20260101', now.routes, now.supplementalRoutes)).not.toHaveProperty('supplementalRoutes');
  });

  it('reports a key collision and keeps the main-feed route', () => {
    const clash = [wk('7', 15), wk('7', 4), wk('803', 10)];
    const r = buildV2RoutesMerged(splitFeaturesBySource(clash, [{ url: null, count: 1 }, { url: RAIL, count: 2 }]));
    expect(r.routes['7'].rep.h).toBe(15);
    expect(r.collisions).toEqual([{ key: '7', droppedFrom: RAIL }]);
    expect(r.supplementalRoutes).toEqual({ [RAIL]: ['803'] });
    expect(r.report.routes).toBe(2);
  });

  it('the gate is only ATLAS_HISTORY_V2=1', () => {
    expect(historyV2Enabled('1')).toBe(true);
    for (const v of [undefined, '', '0', 'true']) expect(historyV2Enabled(v)).toBe(false);
  });

  it('weekend periods are on only for listed slugs (CIV-1425)', () => {
    expect(historyWeekendPeriodsFor('mbta', 'mbta')).toBe(true);
    expect(historyWeekendPeriodsFor('mbta', ' ttc , mbta ')).toBe(true);
    for (const v of ['', 'ttc', 'mbta-x']) expect(historyWeekendPeriodsFor('mbta', v)).toBe(false);
  });

  it('unset, the weekend-periods list is the shared one (CIV-5110)', () => {
    const saved = process.env.ATLAS_HISTORY_WEEKEND_PERIODS;
    delete process.env.ATLAS_HISTORY_WEEKEND_PERIODS;
    try {
      expect(historyWeekendPeriodsFor('mbta')).toBe(true);
      for (const slug of ['ttc', 'nashvillemta', 'kingston', 'indygo', 'yrt']) expect(historyWeekendPeriodsFor(slug)).toBe(false);
    } finally {
      if (saved !== undefined) process.env.ATLAS_HISTORY_WEEKEND_PERIODS = saved;
    }
  });
});

describe('backfill --bus-only', () => {
  it('refuses an agency with supplemental feeds without the flag', () => {
    expect(() => backfillSupplementalPolicy('lacmta', [RAIL], false)).toThrow(/--bus-only/);
  });
  it('proceeds and stamps with the flag', () => {
    expect(backfillSupplementalPolicy('lacmta', [RAIL], true)).toEqual({ busOnly: true, supplementalExcluded: [RAIL], note: BUS_ONLY_NOTE, supplementalDirs: {} });
    expect(BUS_ONLY_NOTE).toBe('bus feed only; supplemental routes excluded');
  });
  it('leaves agencies without supplemental feeds untouched, flag or not', () => {
    expect(backfillSupplementalPolicy('ttc', undefined, false)).toEqual({ busOnly: false, supplementalExcluded: [], supplementalDirs: {} });
    expect(backfillSupplementalPolicy('ttc', [], true)).toEqual({ busOnly: false, supplementalExcluded: [], supplementalDirs: {} });
  });
});

describe('backfill --supplemental-zip-dir (CIV-1484)', () => {
  const RAIL2 = 'https://example.org/gtfs_ferry.zip';
  it('a bare dir is the archive of the only supplemental feed', () => {
    expect(backfillSupplementalPolicy('septa', [RAIL], false, ['zips-rail'])).toEqual({ busOnly: false, supplementalExcluded: [], supplementalDirs: { [RAIL]: 'zips-rail' } });
  });
  it('url=dir names the feed; every feed needs one', () => {
    expect(backfillSupplementalPolicy('x', [RAIL, RAIL2], false, [`${RAIL}=r`, `${RAIL2}=f`]).supplementalDirs).toEqual({ [RAIL]: 'r', [RAIL2]: 'f' });
    expect(() => backfillSupplementalPolicy('x', [RAIL, RAIL2], false, [`${RAIL}=r`])).toThrow(/no --supplemental-zip-dir for .*ferry/);
    expect(() => backfillSupplementalPolicy('x', [RAIL, RAIL2], false, ['r'])).toThrow(/<url>=<dir> for each/);
  });
  it('refuses an unknown feed, a repeated feed, --bus-only with it, and agencies without supplemental feeds', () => {
    expect(() => backfillSupplementalPolicy('septa', [RAIL], false, ['https://other.org/a.zip=d'])).toThrow(/not one of its supplemental feeds/);
    expect(() => backfillSupplementalPolicy('septa', [RAIL], false, ['a', 'b'])).toThrow(/two directories/);
    expect(() => backfillSupplementalPolicy('septa', [RAIL], true, ['a'])).toThrow(/cannot be combined/);
    expect(() => backfillSupplementalPolicy('ttc', [], false, ['a'])).toThrow(/no supplemental feeds/);
  });
  it('with no dirs, the refusal names both ways in', () => {
    expect(() => backfillSupplementalPolicy('septa', [RAIL], false, [])).toThrow(/--supplemental-zip-dir .*--bus-only/);
  });
});

describe('backfill --supplemental-id-prefix (CIV-1484)', () => {
  it('no flag keeps the configured prefixes; a bare prefix is the only feed\'s', () => {
    expect(backfillSupplementalIdPrefixes('septa', [RAIL], undefined, [])).toBeUndefined();
    expect(backfillSupplementalIdPrefixes('njt', [RAIL], { [RAIL]: 'rail:' }, [])).toEqual({ [RAIL]: 'rail:' });
    expect(backfillSupplementalIdPrefixes('septa', [RAIL], undefined, ['rail:'])).toEqual({ [RAIL]: 'rail:' });
    expect(backfillSupplementalIdPrefixes('septa', [RAIL], undefined, [`${RAIL}=r:`])).toEqual({ [RAIL]: 'r:' });
  });
  it('refuses a clash with the configured prefix, an unknown feed, an empty prefix and agencies without supplemental feeds', () => {
    expect(backfillSupplementalIdPrefixes('njt', [RAIL], { [RAIL]: 'rail:' }, ['rail:'])).toEqual({ [RAIL]: 'rail:' });
    expect(() => backfillSupplementalIdPrefixes('njt', [RAIL], { [RAIL]: 'rail:' }, ['x:'])).toThrow(/already has the configured id prefix/);
    expect(() => backfillSupplementalIdPrefixes('septa', [RAIL], undefined, ['https://other.org/a.zip=x:'])).toThrow(/not one of its supplemental feeds/);
    expect(() => backfillSupplementalIdPrefixes('septa', [RAIL], undefined, [`${RAIL}=`])).toThrow(/empty id prefix/);
    expect(() => backfillSupplementalIdPrefixes('ttc', [], undefined, ['x:'])).toThrow(/no supplemental feeds/);
  });
});

describe('visibility: supplemental feeds', () => {
  const hist = { '7': [{ label: '2025', year: 2025, weekdayHeadwayMin: 15 }] };
  it('excluded feed: not included, null first snapshot, note lists current routes with no history', () => {
    const v = visibilityCheck('lacmta', hist, ['7', '801', '802'], 2026, undefined, { urls: [RAIL] });
    expect(v.supplementalFeeds).toEqual([{ url: RAIL, includedInHistory: false, firstSnapshot: null }]);
    expect(v.supplementalNotes).toEqual([`lacmta: no History sidecar lists supplemental feed ${RAIL} (its routes may still have older saves). Agency-wide, from any feed, 2 current routes have no history (801, 802)`]);
    expect(v.currentWithoutRecentSnapshot).toEqual(['801', '802']); // nothing dropped or hidden
  });
  it('included feed: first snapshot is the earliest sidecar period, no note', () => {
    const v = visibilityCheck('lacmta', hist, ['7', '801'], 2026, undefined, { urls: [RAIL], sidecarPeriodsByUrl: { [RAIL]: ['20260301', '20250601'] } });
    expect(v.supplementalFeeds).toEqual([{ url: RAIL, includedInHistory: true, firstSnapshot: '20250601' }]);
    expect(v.supplementalNotes).toEqual([]);
  });
  it('agencies without supplemental feeds report empty fields', () => {
    const v = visibilityCheck('ttc', hist, ['7'], 2026);
    expect(v.supplementalFeeds).toEqual([]);
    expect(v.supplementalNotes).toEqual([]);
  });
});
