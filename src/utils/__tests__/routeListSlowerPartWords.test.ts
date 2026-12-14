import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// The public map: no trunk rule, so the map's number for the route is the one its slowest part sets.
vi.mock('../../../shared/config', async importOriginal => ({ ...(await importOriginal<object>()), TRUNK_FILTER_ENABLED: false }));
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { routeListCellText } from '../../../shared/effectiveHeadway';
import { routeListDisplay } from '../../../shared/routeListDisplay';

// CIV-2969 (#1758, Ryan 2026-12-02, "1"): where the map colours a route a whole tier slower than its list row's number, the
// row names the late start, early end or long gap that sets that wait. Release release-mx4b6sk2, per-stop fields left out.
const FIXTURES = join(__dirname, 'fixtures');
const rowsOf = (file: string) => (JSON.parse(readFileSync(join(FIXTURES, file), 'utf8')) as GeoJSON.FeatureCollection)
  .features.map(f => f.properties as unknown as ShapeProperties);

describe('a route list row names the slower part the map colours it by (CIV-2969)', () => {
  it('King County Metro 545 weekday evening names its early end and one long gap (was "every 19–30 min", map 60)', () => {
    expect(routeListCellText(routeListDisplay(rowsOf('kingcountymetro-545-weekday.json'), 'evening')))
      .toBe('every 15 min until 8 PM, then every 30 min, with one 60 min gap');
  });

  it('TransLink 250 Saturday AM peak names its late start (was "every 16–30 min", map 31)', () => {
    expect(routeListCellText(routeListDisplay(rowsOf('translink-250-saturday.json'), 'amPeak')))
      .toBe('every 31 min, then every 16 from 7:08 AM');
  });
});
