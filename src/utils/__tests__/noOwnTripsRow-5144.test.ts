import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../../shared/routeCardRows';
import { routeCardDirectionOrder } from '../../../shared/routeCardRoute';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { rowHasNoOwnTrips } from '../../../shared/ownDepartures';
import type { PeriodKey } from '../../../shared/config';

// CIV-5144 (Ryan, 2026-12-11, picked 1, "1"): a card row is hidden in any period where it has no trips of its own. Yakima 2
// "to City Hall" (release-mxiufn3c) runs only from 6:00 to 6:45 AM on weekdays and showed an empty figure at midday and PM peak.
const fixture = (JSON.parse(readFileSync(join(__dirname, 'fixtures/yakima-2-weekday-civ5144.json'), 'utf8')) as GeoJSON.FeatureCollection).features;
normalizeRouteFilterFeatures(fixture as never);
const features = fixture.map(f => f.properties as unknown as ShapeProperties);

function rows(period: PeriodKey) {
  const directions = routeCardDirectionOrder(features, period);
  const route = { routeShortName: '2', routeLongName: null, directions };
  const model = buildRouteCardModel({ ...route, directionGroups: buildDirectionGroups(route, period), agencyFeatures: fixture, period, maxHeadway: Infinity, nightView: false, stableColors: true, hideSpan: false });
  return model.groups.flatMap(g => g.rows.map(r => ({ label: String(r.label), value: r.display(null).value })));
}

describe('a card row with no trips of its own in a period is hidden (CIV-5144)', () => {
  it('Yakima 2 "to City Hall" is on the card in the AM peak, where its trips run, and gone at midday and PM peak', () => {
    expect(rows('amPeak').map(r => r.label)).toContain('to City Hall');
    for (const period of ['midday', 'pmPeak'] as const) {
      expect(rows(period).map(r => r.label)).not.toContain('to City Hall');
      expect(rows(period).map(r => r.label)).toContain('to Nob Hill / 6th St.');
    }
  });

  it('no row is left with an empty figure', () => {
    for (const period of ['amPeak', 'midday', 'pmPeak'] as const) for (const { value } of rows(period)) {
      expect(value.headway != null || value.isLimited || value.rowNoRegular).toBe(true);
    }
  });

  it('hides nothing on a guess: no own counts at the row\'s stops, or All day, keeps the row', () => {
    expect(rowHasNoOwnTrips({ stopOrder: ['a'], stopOwnDepartures: { a: { amPeak: 2 } } }, 'midday')).toBe(true);
    expect(rowHasNoOwnTrips({ stopOrder: ['a'], stopOwnDepartures: { a: { amPeak: 2 } } }, 'amPeak')).toBe(false);
    expect(rowHasNoOwnTrips({ stopOrder: ['piece1'], stopOwnDepartures: { a: { amPeak: 2 } } }, 'midday')).toBe(false);
    expect(rowHasNoOwnTrips({ stopOrder: ['a'] }, 'midday')).toBe(false);
    expect(rowHasNoOwnTrips({ stopOrder: ['a'], stopOwnDepartures: { a: { amPeak: 2 } } }, 'all')).toBe(false);
  });
});
