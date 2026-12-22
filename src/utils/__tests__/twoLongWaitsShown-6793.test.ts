import { describe, expect, it } from 'vitest';
import type { DayType, ShapeProperties, TimePeriod } from '../../hooks/useIntervalStats';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel, reportRowValueText } from '../../../shared/routeCardRows';
import { buildCurrentRoute } from '../../../shared/routeCardRoute';
import { buildRouteFacts } from '../../../shared/routeFacts';
import { routeListDisplay } from '../../../shared/routeListDisplay';
import { namesTwoLongWaits } from '../../../shared/oneLongWait';
import akron from './fixtures/akron-16-weekday-6793.json';
import translink from './fixtures/translink-250-saturday-6793.json';

/**
 * CIV-6793 (Atlas-Internal#2037): a line reading the longer of a part of the day's two long waits names the usual wait and both.
 * Dry run 50801789565's rows, geometry left out. Akron 16 at Euclid Ave & Fern St: 6:25, 6:55, 7:25, then every 15 to 8:55.
 */
function card(json: unknown, slug: string, day: DayType, period: TimePeriod, change: (p: ShapeProperties) => void = () => {}) {
  const layer = structuredClone(json) as GeoJSON.FeatureCollection;
  for (const f of layer.features) { (f.properties as Record<string, unknown>).agencySlug = slug; change(f.properties as unknown as ShapeProperties); }
  const first = layer.features[0].properties as unknown as ShapeProperties;
  const current = buildCurrentRoute(buildRouteFacts(first).key, { [slug]: layer }, day, period)!;
  return buildRouteCardModel({
    directions: current.directions, routeShortName: first.routeShortName ?? null, routeLongName: '', directionGroups: buildDirectionGroups(current, period),
    agencyFeatures: undefined, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  }).groups[0];
}
const plain = (t: string | undefined) => t?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
const withoutTwo = (p: ShapeProperties) => { delete p.stretchPeriodTwoGaps; };

describe('CIV-6793: two long waits are named where the line read only the longer one', () => {
  it('a main row: Akron 16 weekday AM peak, and its colour stays', () => {
    const now = card(akron, 'akron', 'Weekday', 'amPeak').rows[0];
    const before = card(akron, 'akron', 'Weekday', 'amPeak', withoutTwo).rows[0];
    expect(plain(reportRowValueText(before))).toBe('every 30 min');
    expect(plain(reportRowValueText(now))).toBe('every 15 min, with two 30 min gaps');
    expect(now.display(null).value.colorHeadway).toBe(before.display(null).value.colorHeadway);
  });

  it('the route list keeps its number and words (Akron 16 weekday AM peak)', () => {
    const layer = structuredClone(akron) as unknown as GeoJSON.FeatureCollection;
    for (const f of layer.features) (f.properties as Record<string, unknown>).agencySlug = 'akron';
    const key = buildRouteFacts(layer.features[0].properties as unknown as ShapeProperties).key;
    const shown = routeListDisplay(buildCurrentRoute(key, { akron: layer }, 'Weekday', 'amPeak')!.directions, 'amPeak');
    expect(shown).toMatchObject({ headway: 30 });
    expect(shown.edgeText).toBeUndefined();
  });

  it('a Shared stretch line: TransLink 250 Saturday AM peak, and its number (so its colour) stays', () => {
    const now = card(translink, 'translink', 'Saturday', 'amPeak').shared!;
    const before = card(translink, 'translink', 'Saturday', 'amPeak', withoutTwo).shared!;
    expect(before.edgeText).toBeUndefined();
    expect(plain(now.edgeText)).toBe('every 15 min, with two 30 min gaps');
    expect(now.headway).toBe(before.headway);
    expect(now.headway).toBe(30);
  });

  it('only for the usual wait or the longer gap, and never a gap over an hour (CIV-2171)', () => {
    expect(namesTwoLongWaits({ every: 13, gaps: [25, 35] }, 35)).toBe(true);
    expect(namesTwoLongWaits({ every: 13, gaps: [25, 35] }, 13)).toBe(true);
    expect(namesTwoLongWaits({ every: 13, gaps: [25, 35] }, 25)).toBe(false);
    expect(namesTwoLongWaits({ every: 30, gaps: [60, 70] }, 70)).toBe(false);
    expect(namesTwoLongWaits({ every: 13, gaps: [25, 35] }, null)).toBe(false);
  });
});
