/**
 * CIV-4019: route_now names a direction as the Live map does. The map takes the longest shape's headsign; a row's
 * first-to-last-stop line can pick another one (TTC 501 d1: the map "to Long Branch", the stop-end reading "to
 * Humber"), so the split release stamps the map's label on each row and route_now reads only that stamp: a row
 * with no stamp names no direction, and no name is guessed from stop ends.
 */
import { describe, expect, it } from 'vitest';
import { liveDirectionNamesFromFeatures, liveDirectionNamesFromRows } from '../../../shared/liveGrouping';

describe('Live direction names with the map label stamped (CIV-4019)', () => {
  it('only the stamped label names a direction; unstamped rows name nothing', () => {
    const rows = [
      { directionId: 1, headsign: 'Humber', stopOrder: ['a', 'b'] },
      { directionId: 1, headsign: 'Long Branch', stopOrder: ['a', 'c'], mapDirectionLabel: 'Long Branch' },
    ];
    expect(liveDirectionNamesFromRows(rows)).toEqual(new Map([[1, 'to Long Branch']]));
    expect(liveDirectionNamesFromRows(rows.filter(r => !('mapDirectionLabel' in r)))).toEqual(new Map());
  });

  it('names from shapes the way the map does: the widest shape\'s headsign', () => {
    const line = (headsign: string, coords: number[][]) => ({ type: 'Feature' as const, properties: { routeShortName: '501', directionId: 1, headsign }, geometry: { type: 'LineString' as const, coordinates: coords } });
    const features = [line('Humber', [[-79.5, 43.6], [-79.45, 43.6]]), line('Long Branch', [[-79.5, 43.6], [-79.3, 43.6]])];
    expect(liveDirectionNamesFromFeatures(features, '501').get(1)).toBe('to Long Branch');
  });
});
