import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// The public map: no trunk rule (TRUNK_FILTER_ENABLED is on only with section colours, beta and dev), so the map's number
// for the route is the one its slowest part sets.
vi.mock('../../../shared/config', async importOriginal => ({ ...(await importOriginal<object>()), TRUNK_FILTER_ENABLED: false }));
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { routeListCellText } from '../../../shared/effectiveHeadway';
import { routeListDisplay, routeListFilterDisplay } from '../../../shared/routeListDisplay';
import { routeCardRange } from '../../../shared/routeListRange';
import { PERIOD_KEYS } from '../../../shared/rules/periods';
import { PUBLIC_TIER_MAXES } from '../../../shared/rules/frequency';

/** A number's public tier as a rank (0 for every 10 or better, one past the last tier for less than hourly). */
const tierRank = (h: number) => { const i = PUBLIC_TIER_MAXES.findIndex(max => h <= max); return i < 0 ? PUBLIC_TIER_MAXES.length : i; };

// CIV-2967, CIV-2966 (Ryan 2026-12-01, "1" on both): where a slower part sets the route's colour on the map, the route list's
// range widens to that wait, so the row's number, dot and place in the list follow the map. Release release-mwzjqf4h,
// per-stop fields left out.
const FIXTURES = join(__dirname, 'fixtures');
const rowsOf = (file: string) => (JSON.parse(readFileSync(join(FIXTURES, file), 'utf8')) as GeoJSON.FeatureCollection)
  .features.map(f => f.properties as unknown as ShapeProperties);

describe('a route list range reaches the wait the map colours the route by (CIV-2967, CIV-2966)', () => {
  it('Brampton 50 weekday midday reads "every 10–34 min" (was 10–19 beside a map coloured for 34)', () => {
    expect(routeListCellText(routeListDisplay(rowsOf('brampton-50-weekday.json'), 'midday'))).toBe('every 10–34 min');
  });

  // CIV-4165: the list reads the card at the main stretch's stop (Elmvale's main stretch every 15), so the low end is 15, was 16.
  it('OC Transpo 40 weekday AM peak reads "every 15–30 min" (was every 16)', () => {
    expect(routeListCellText(routeListDisplay(rowsOf('octranspo-40-weekday.json'), 'amPeak'))).toBe('every 15–30 min');
  });

  it('SEPTA 22 Saturday midday keeps "every 30–61 min": its wait of 62 is in the same tier, so the faster number stands (CIV-3194)', () => {
    expect(routeListCellText(routeListDisplay(rowsOf('septa-22-saturday.json'), 'midday'))).toBe('every 30–61 min');
  });

  it('the row\'s number is the map\'s, so its dot and its place in the list follow the map', () => {
    const list = routeListDisplay(rowsOf('brampton-50-weekday.json'), 'midday');
    expect(list.headway).toBe(routeListFilterDisplay(rowsOf('brampton-50-weekday.json'), 'midday').headway);
    expect(list.colorHeadway).toBeUndefined();
  });
});

// Guard: across every route fixture, a list row showing a plain number or range (no words) never tops out in a faster tier
// than the map's number for the route, so the list can't drift from the map again.
describe('no route list number reads a faster tier than the map unless words say why', () => {
  const files = readdirSync(FIXTURES).filter(f => f.endsWith('.json'));
  it.each(files)('%s', file => {
    let rows: ShapeProperties[];
    try { rows = rowsOf(file); } catch { return; }
    if (!rows.length || rows.some(r => r == null || typeof r !== 'object' || !('routeShortName' in r))) return;
    for (const period of PERIOD_KEYS) {
      if (period === 'overnight') continue;
      const map = routeListFilterDisplay(rows, period);
      const list = routeListDisplay(rows, period);
      // Rows whose card or filter words name the slower part (a time, an edge, one gap) say why in their own words.
      if (map.headway == null || map.noRegular || list.headway == null || list.edgeText != null || map.edge != null || routeCardRange(rows, period)?.words != null) continue;
      expect.soft(tierRank(list.headway), `${file} ${period}: list ${list.headway}, map ${map.headway}`).toBeGreaterThanOrEqual(tierRank(map.headway));
    }
  });
});
