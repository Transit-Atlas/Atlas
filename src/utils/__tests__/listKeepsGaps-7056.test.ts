import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../../shared/cardTypes';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { routeListDisplay } from '../../../shared/routeListDisplay';
import miway107 from '../../../shared/__tests__/fixtures/miway-107-sunday-7056.json';

/** CIV-7135: with both directions on the card naming their long gaps in different words, the list still names them (MiWay 107, Sunday midday). */
describe("a list whose directions name different gaps (MiWay 107, Sunday midday)", () => {
  it('names the longest pair of gaps, with no route named in code', () => {
    const features = structuredClone(miway107) as unknown as Array<{ properties: ShapeProperties }>;
    normalizeRouteFilterFeatures(features as never);
    expect(routeListDisplay(features.map(f => f.properties), 'midday').edgeText).toBe('every 18 min, with two 30 min gaps');
  });
});
