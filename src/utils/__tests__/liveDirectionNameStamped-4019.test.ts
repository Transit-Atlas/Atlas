/**
 * CIV-4019: route_now names a direction as the Live map does. The map takes the longest shape's headsign; a row's
 * first-to-last-stop line can pick another one (TTC 501 d1: the map "to Long Branch", route_now "to Humber"), so the
 * split release stamps the map's label on each row and route_now prefers it.
 */
import { describe, expect, it } from 'vitest';
import { liveDirectionNamesFromFeatures, liveDirectionNamesFromRows } from '../../../shared/liveGrouping';

const stops = new Map([
  ['a', { lat: 43.6, lon: -79.5 }],
  ['b', { lat: 43.6, lon: -79.3 }], // far from a
  ['c', { lat: 43.6, lon: -79.49 }], // near a
]);

describe('Live direction names with the map label stamped (CIV-4019)', () => {
  it('a stamped label wins over the stop-end reading', () => {
    const rows = [
      { directionId: 1, headsign: 'Humber', stopOrder: ['a', 'b'] },
      { directionId: 1, headsign: 'Long Branch', stopOrder: ['a', 'c'], mapDirectionLabel: 'Long Branch' },
    ];
    expect(liveDirectionNamesFromRows(rows.map(({ mapDirectionLabel: _, ...r }) => r), stops, '501').get(1)).toBe('to Humber');
    expect(liveDirectionNamesFromRows(rows, stops, '501').get(1)).toBe('to Long Branch');
  });

  it('names from shapes the way the map does: the widest shape\'s headsign', () => {
    const line = (headsign: string, coords: number[][]) => ({ type: 'Feature' as const, properties: { routeShortName: '501', directionId: 1, headsign }, geometry: { type: 'LineString' as const, coordinates: coords } });
    const features = [line('Humber', [[-79.5, 43.6], [-79.45, 43.6]]), line('Long Branch', [[-79.5, 43.6], [-79.3, 43.6]])];
    expect(liveDirectionNamesFromFeatures(features, '501').get(1)).toBe('to Long Branch');
  });
});
