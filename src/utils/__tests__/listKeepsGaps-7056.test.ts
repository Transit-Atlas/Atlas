import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../../shared/cardTypes';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { routeListDisplay } from '../../../shared/routeListDisplay';
import miway107 from '../../../shared/__tests__/fixtures/miway-107-sunday-7056.json';

/** CIV-7056 (Strategy, 2026-12-24): MiWay 107's Sunday midday list keeps its gaps until CIV-7135 gives lists the words of rows that differ. */
describe("a list whose directions name different gaps (MiWay 107, Sunday midday)", () => {
  const rows = (routeShortName: string) => {
    const features = structuredClone(miway107) as unknown as Array<{ properties: ShapeProperties }>;
    for (const f of features) f.properties = { ...f.properties, agencySlug: 'miway', routeShortName };
    normalizeRouteFilterFeatures(features as never);
    return features.map(f => f.properties);
  };

  it('keeps the gaps of the direction it already read', () => {
    expect(routeListDisplay(rows('107'), 'midday').edgeText).toBe('every 18 min, with gaps of 29 and 30 min');
  });

  it('is for this route alone', () => {
    expect(routeListDisplay(rows('999'), 'midday').edgeText).toBeUndefined();
  });

  it("leaves the route's other parts of the day as they read", () => {
    for (const period of ['pmPeak', 'evening'] as const) {
      expect(routeListDisplay(rows('107'), period)).toEqual(routeListDisplay(rows('999'), period));
    }
  });
});
