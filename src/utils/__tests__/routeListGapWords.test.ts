import { describe, expect, it } from 'vitest';
import { routeCardRange } from '../../../shared/routeListRange';
import { headwayPeriodShape, namedGaps, periodShapeGap } from '../../../shared/headwayText';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import septa53json from './fixtures/septa-53-saturday.json';
import ac60json from './fixtures/actransit-60-weekday.json';
import listGaps from './fixtures/list-gaps-7135.json';
import { routeListDisplay } from '../../../shared/routeListDisplay';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';

// SEPTA 53, Saturday (release-mwvbser2; per-stop fields left out). In the AM peak one direction reads "every 30 min, with one
// 59 min gap" and the other "every 30 min, with one 60 min gap"; the list said only "every 30 min" (#1856).
const septa53 = (septa53json as unknown as GeoJSON.FeatureCollection).features.map(f => f.properties as unknown as ShapeProperties);

describe('a route list keeps the gap words its rows differ in (#1856)', () => {
  it('SEPTA 53 Saturday AM peak says the longest gap', () => {
    expect(routeCardRange(septa53, 'amPeak')).toMatchObject({ high: 30, words: 'every 30 min, with one 60 min gap', range: false });
  });
  it('reads the gap back from the words headwayPeriodShape writes, and nothing from other words', () => {
    expect(periodShapeGap(headwayPeriodShape({ every: 30, gap: 59 }))).toBe(59);
    expect(periodShapeGap(headwayPeriodShape({ every: 9, from: '7:12 AM' }))).toBeNull();
    expect(periodShapeGap(headwayPeriodShape({ every: 15, until: '8:57 PM', then: 25, thenGap: 37 }))).toBeNull();
  });
});

// AC Transit 60, weekday (release-mwvbser2). In the AM peak a row reads "every 26 min, with one 45 min gap" beside the Shared
// stretch's every 45; the list read just "every 26–45 min" (#1856 b; Ryan 2026-11-26 picked "1": keep the gap note).
// CIV-4917: that 26 and 45 min gap are the Cal State East Bay row's own last stop. The card reads the row at its map stop (5900),
// where AM buses come every 45 (longest 47), so the published file now reads "every 45 min"; the #1856 b rule is kept on the same
// file with the tail stretch's AM reading left out, so the row reads its own trips as before.
describe('a route list range keeps the gap note of the row at its slow end (#1856 b)', () => {
  const load = (withoutTailAm: boolean) => {
    const features = structuredClone((ac60json as unknown as GeoJSON.FeatureCollection).features);
    if (withoutTailAm) {
      for (const f of features) {
        const tails = (f.properties as { stretchMeta?: { tails?: { rows?: Record<string, Record<string, unknown> | string[] | undefined> }[] } }).stretchMeta?.tails ?? [];
        for (const t of tails) {
          const rows = t.rows;
          if (!rows) continue;
          for (const v of Object.values(rows)) if (v && !Array.isArray(v) && typeof v === 'object') delete (v as Record<string, unknown>).amPeak;
        }
      }
    }
    normalizeRouteFilterFeatures(features as never);
    return features.map(f => f.properties as unknown as ShapeProperties);
  };
  it('AC Transit 60 weekday AM peak reads "every 26–45 min, with one 45 min gap"', () => {
    const props = load(true);
    expect(routeCardRange(props, 'amPeak')).toMatchObject({ low: 26, high: 45, range: true, gap: 45 });
    expect(routeListDisplay(props, 'amPeak')).toMatchObject({ headway: 45, sharedHeadway: 26, edgeText: 'every 26–45 min, with one 45 min gap' });
  });
  it('CIV-4917: read at its map stop, the Cal State East Bay row names no gap from its own last stop', () => {
    expect(routeCardRange(load(false), 'amPeak')).toMatchObject({ low: 45, high: 45 });
  });
});

// CIV-7135 (#2239): two directions with one usual wait that name their long waits in different words (release-my0wteco, per-stop fields left out).
describe('a route list names the long waits of the row with the longest one (CIV-7135)', () => {
  const list = (key: keyof typeof listGaps, period: 'midday' | 'pmPeak') => {
    const features = structuredClone(listGaps[key]).map(properties => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties }));
    normalizeRouteFilterFeatures(features as never);
    return routeListDisplay(features.map(f => f.properties as unknown as ShapeProperties), period);
  };
  it('MiWay 107 Sunday midday keeps its gaps', () => {
    expect(list('miway107', 'midday').edgeText).toBe('every 18 min, with two 30 min gaps');
  });
  it('Hamilton 07 weekday PM peak names its long waits, not a range up to one of them', () => {
    expect(list('hamilton07', 'pmPeak')).toMatchObject({ edgeText: 'every 20 min, with gaps of 30 and 35 min' });
  });
  it("MiWay 109 weekday PM peak keeps its range, whose ends are the two directions' own usual waits", () => {
    const shown = list('miway109', 'pmPeak');
    expect([shown.sharedHeadway, shown.headway, shown.edgeText]).toEqual([10, 15, undefined]);
  });
  it('reads every long gap the words name, longest first, and none from words that say more', () => {
    expect(['every 30 min, with one 59 min gap', 'every 18 min, with two 30 min gaps', 'every 20 min, with gaps of 30 and 35 min', 'every 20 min', 'every 20 min until 9:02 PM'].map(namedGaps)).toEqual([[59], [30, 30], [35, 30], null, null]);
  });
});
