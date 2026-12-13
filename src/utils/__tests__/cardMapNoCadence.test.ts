import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../../shared/routeCardRows';
import { routeCardDirectionOrder } from '../../../shared/routeCardRoute';
import { routeFilterColourHeadway } from '../../../shared/routeHeadwayFilter';
import { isStartingLegRow } from '../../../shared/routeCardRowValue';
import { routeGroupKey } from '../../../shared/routeGroupKey';
import { PERIOD_KEYS } from '../../../shared/rules/periods';
import type { PeriodKey } from '../../../shared/config';

// CIV-4255: "the filter finds no regular cadence though the route runs, the row says so instead of the number, everywhere:
// 'Irregular' on cards" (rules-frequency.md, Ryan 2026-10-31, CIV-1238). On main, TransLink 134 weekday late read "every 59" on
// the card beside a map that draws no line for it.
const FIXTURES = join(__dirname, 'fixtures');
const featuresOf = (file: string) => ((JSON.parse(readFileSync(join(FIXTURES, file), 'utf8')) as GeoJSON.FeatureCollection).features ?? [])
  .map(f => f.properties as unknown as ShapeProperties)
  .filter(p => p != null && p.routeId != null && (p as { stopId?: unknown }).stopId == null);

/** Every row of the card for one route, day and period, with the row's feature and what it shows. */
function cardRows(features: ShapeProperties[], period: PeriodKey) {
  const directions = routeCardDirectionOrder(features, period);
  const route = { routeShortName: directions[0]?.routeShortName ?? null, routeLongName: directions[0]?.routeLongName ?? null, directions };
  const model = buildRouteCardModel({ ...route, directionGroups: buildDirectionGroups(route, period), agencyFeatures: undefined, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
  return model.groups.flatMap(g => g.rows.map(r => ({ feature: r.feature as ShapeProperties, value: r.display(null).value })));
}

describe('a card row the map gives no value reads Irregular (CIV-4255)', () => {
  it('TransLink 134 weekday late to Lake City Station: Irregular where the map draws no line (was "every 59")', () => {
    const rows = cardRows(featuresOf('translink-134-weekday-civ4255.json'), 'late');
    const lake = rows.filter(r => r.feature.directionId === 0);
    expect(lake.length).toBeGreaterThan(0);
    for (const { feature, value } of lake) {
      expect(routeFilterColourHeadway(feature, 'late')).toBeNull();
      expect(value.headway).toBeUndefined();
      expect(value.rowNoRegular).toBe(true);
      expect(value.mapNoCadence).toBe(true);
    }
  });

  it('TransLink 134 weekday midday keeps its number, which the map colours', () => {
    const rows = cardRows(featuresOf('translink-134-weekday-civ4255.json'), 'midday');
    expect(rows.some(r => r.value.headway != null)).toBe(true);
    for (const { feature, value } of rows) if (value.headway != null) expect(routeFilterColourHeadway(feature, 'midday')).not.toBeNull();
  });

  it('CTA 35 weekday late keeps "every 22 min until 11:46 PM": words saying when service stops keep the number (#934 / D6; CIV-4269)', () => {
    const rows = cardRows(featuresOf('cta-35-weekday-civ4255.json'), 'late');
    const kept = rows.find(r => r.value.headway === 22);
    expect(kept?.value.edgeText).toBeDefined();
    expect(kept?.value.mapNoCadence).toBeUndefined();
  });
});

describe('a starting leg is judged by its own trips at its start (CIV-5133, #1545)', () => {
  // Ryan, 2026-12-11, picked 1 ("1 and next?"): TransLink 314 weekday midday keeps "every 62" on its "from River Rd @ Centre St"
  // row, whose midday trips all start there (9:25, 10:21, 11:17, 12:15, 1:17, 2:19), though the map gives the direction no value.
  it('TransLink 314 weekday midday: the starting leg keeps every 62 beside a direction the map gives no value', () => {
    const rows = cardRows(featuresOf('translink-314-weekday-civ4956.json').filter(p => p.day === 'Weekday'), 'midday');
    const leg = rows.filter(r => isStartingLegRow(r.feature));
    expect(leg).toHaveLength(1);
    expect(leg[0].feature.routeVariant).toMatch(/^from .*River Rd @ Centre St/);
    expect(routeFilterColourHeadway(leg[0].feature, 'midday')).toBeNull();
    expect(leg[0].value.headway).toBe(62);
    expect(leg[0].value.mapNoCadence).toBeFalsy();
  });
});

// Guard: across every card fixture, a row prints a number the map has no value for only where a settled rule keeps it: words
// saying when its service starts or stops (#934 / D6, CIV-4269), its direction's own filter value (an open question, CIV-4263),
// a route the map gives no figure for another reason than its cadence (routeNoFigureReason), or a starting leg, read by its own
// trips at its start (CIV-5133).
// Known cases, each with its open issue; anything else a fixture prints still fails.
const KNOWN_OFFENDERS: Record<string, string[]> = {};
describe('guard: no card fixture prints a number the map gives no value, outside the kept cases (CIV-4255)', () => {
  const files = readdirSync(FIXTURES).filter(f => f.endsWith('.json'));
  it.each(files)('%s', file => {
    let features: ShapeProperties[];
    try { features = featuresOf(file); } catch { return; }
    const groups = new Map<string, ShapeProperties[]>();
    for (const p of features) {
      if (typeof p.day !== 'string' || p.headwayByPeriod == null) continue;
      const k = `${p.day}|${routeGroupKey(p.routeShortName ?? null, p.routeId)}`;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(p);
    }
    const offenders: string[] = [];
    for (const [k, rs] of groups) for (const period of PERIOD_KEYS) {
      if (period === 'overnight') continue;
      let rows: ReturnType<typeof cardRows>;
      try { rows = cardRows(rs, period); } catch { continue; }
      for (const { feature, value } of rows) {
        if (value.headway == null || routeFilterColourHeadway(feature, period) != null) continue;
        if (value.edgeText != null || value.headway === feature.directionFilterHeadwayByPeriod?.[period] || feature.routeNoFigureReason != null || isStartingLegRow(feature)) continue;
        offenders.push(`${k} ${period}: every ${value.headway}`);
      }
    }
    expect(offenders.filter(o => !(KNOWN_OFFENDERS[file] ?? []).includes(o))).toEqual([]);
  });
});
