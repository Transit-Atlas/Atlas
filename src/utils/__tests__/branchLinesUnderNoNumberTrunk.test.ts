import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../../shared/routeCardRows';
import { routeCardDirectionOrder } from '../../../shared/routeCardRoute';
import brampton1json from './fixtures/brampton-1-branch-pieces-weekday.json';

/**
 * CIV-3777 (#2086): Brampton 1 weekday midday, direction 1 (Queen West). The trunk has no number, so the card read only
 * "to Queen West" at 51 and the Major William Sharpe Dr buses had no row. With the agency's branchLinesUnderNoNumberTrunk
 * setting the card gives that branch its own line; without it the card keeps today's rows. Fixture: Brampton route 1's
 * weekday features from a real rebuild.
 */
describe('branch lines under a no-number trunk (CIV-3777)', () => {
  const card = (flagged: boolean, dirId = 1) => {
    const features = (brampton1json as unknown as GeoJSON.FeatureCollection).features.map(f => ({
      ...f, properties: { ...f.properties, ...(flagged ? { branchLinesUnderNoNumberTrunk: true } : {}) },
    }));
    normalizeRouteFilterFeatures(features);
    const feats = features.map(f => f.properties as unknown as ShapeProperties);
    const directions = routeCardDirectionOrder(feats, 'midday');
    const route = { routeShortName: feats[0].routeShortName ?? null, routeLongName: feats[0].routeLongName ?? null, directions };
    const model = buildRouteCardModel({
      ...route, directionGroups: buildDirectionGroups(route, 'midday'), agencyFeatures: features,
      period: 'midday', maxHeadway: Infinity, nightView: false, stableColors: true, hideSpan: false,
    });
    return model.groups.find(g => g.dirId === dirId)!;
  };
  const branch = 'Major William Sharpe Dr e/of Chinguacousy Rd';
  const hasBranch = (flagged: boolean) => card(flagged).rows.find(r => r.label.includes(branch));

  it('Brampton 1 weekday midday lists the Major William Sharpe Dr branch', () => {
    const row = hasBranch(true)!;
    expect(row).toBeDefined();
    expect(row.display(null).value.headway).toBe(34);
  });

  it('without the setting the same input keeps today\'s rows', () => {
    expect(hasBranch(false)).toBeUndefined();
  });

  // CIV-4956 (#1365): eastbound read only "to Queen East · Irregular" while the 1A buses run up Coventry Rd about every 32.
  it('Brampton 1 weekday midday eastbound lists the Coventry Rd tail with its own number', () => {
    const row = card(true, 0).rows.find(r => r.label.includes('Coventry Rd'));
    expect(row).toBeDefined();
    expect(row!.display(null).value.headway).toBe(32);
  });
});
