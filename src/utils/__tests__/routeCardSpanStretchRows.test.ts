import { describe, expect, it } from 'vitest';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../../shared/routeCardRows';
import { routeCardDirectionOrder } from '../../../shared/routeCardRoute';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import type { PeriodKey } from '../../../shared/config';
import caltrainExpressJson from './fixtures/caltrain-express-weekday.json';

// Caltrain Express, weekday (release-mx9g1u6i; per-stop fields left out). Its patterns are one-off (tier 'span'), so the map
// leaves the line grey, but with stretch roles the card read "every 60" for both directions (CIV-4190). CIV-1959: "one-off
// trips get no number": the rows go to the direction's limited row, as they do on a card without stretch roles.
const features = (caltrainExpressJson as unknown as GeoJSON.FeatureCollection).features.map(f => f.properties as unknown as ShapeProperties);

function rows(period: PeriodKey) {
  const directions = routeCardDirectionOrder(features, period);
  const route = { routeShortName: 'Express', routeLongName: null, directions };
  const model = buildRouteCardModel({
    ...route, directionGroups: buildDirectionGroups(route, period),
    agencyFeatures: undefined, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  });
  return model.groups.flatMap(g => g.rows.map(r => ({ label: r.label, value: r.display(null).value })));
}

describe('a one-off pattern on a card with stretch roles gets no number (CIV-4190)', () => {
  it('the fixture is one-off service with stretch roles', () => {
    expect(features.every(f => f.tier === 'span')).toBe(true);
    expect(features.some(f => f.stretchRole === 'main' || f.stretchRole === 'tail')).toBe(true);
  });
  it('Caltrain Express PM peak keeps both destination rows, with no "every N" on either', () => {
    const r = rows('pmPeak');
    expect(r.map(x => x.label)).toEqual(['to San Francisco', 'to San Jose Diridon']);
    for (const { value } of r) {
      expect(value.shownHeadway).toBeUndefined();
      expect(value.rowNoRegular).toBe(true);
    }
  });
});
