import { describe, expect, it } from 'vitest';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../../shared/routeCardRows';
import { routeCardDirectionOrder } from '../../../shared/routeCardRoute';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import type { PeriodKey } from '../../../shared/config';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import winnipeg31json from './fixtures/winnipeg-31-weekday.json';
import ttc119json from './fixtures/ttc-119-weekday.json';

// Winnipeg Transit 31, weekday (release-mwvbser2; per-stop fields left out). Toward The Forks the only feature is a tail
// whose trips stop partway through the PM peak, so #1115 hid it and the card showed only "to Riverbend" (#1857).
const features = (winnipeg31json as unknown as GeoJSON.FeatureCollection).features.map(f => f.properties as unknown as ShapeProperties);

function groups(properties: ShapeProperties[], period: PeriodKey) {
  const directions = routeCardDirectionOrder(properties, period);
  const route = { routeShortName: properties[0].routeShortName ?? null, routeLongName: null, directions };
  const model = buildRouteCardModel({
    ...route, directionGroups: buildDirectionGroups(route, period),
    agencyFeatures: undefined, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  });
  return model.groups;
}
const rows = (period: PeriodKey) => groups(features, period).flatMap(g => g.rows.map(r => ({ label: r.label, every: r.display(null).value.headway })));

describe('a direction whose only lines are hidden tails keeps one row (#1857)', () => {
  it('Winnipeg 31 PM peak shows both directions', () => {
    expect(rows('pmPeak')).toEqual([
      { label: 'to Riverbend', every: 14 },
      { label: 'to The Forks', every: 28 },
    ]);
  });
});

// TTC 119, weekday (release-mxyshaqh; per-stop fields left out). Every path changes around noon, so #1115 hides them all both ways. With no
// row left to name a place, the card took the route for one whose directions have no names and showed one direction only.
describe('a route whose lines are all hidden both ways keeps both directions (Atlas-Internal#2060)', () => {
  const ttc119 = structuredClone(ttc119json) as unknown as GeoJSON.FeatureCollection;
  normalizeRouteFilterFeatures(ttc119.features as never);
  const properties = ttc119.features.map(f => f.properties as unknown as ShapeProperties);
  it('TTC 119 midday shows its rows to Wilson and to Arrow Rd and Milvan', () => {
    const shown = groups(properties, 'midday');
    expect(shown.map(g => g.dirId).sort()).toEqual([0, 1]);
    expect(shown.flatMap(g => g.rows).filter(r => /Wilson/.test(r.label))).toHaveLength(2);
  });
  it('a direction the data has no midday trips for stays off the card, never an unproven "No trips" (LA Metro 10 late at night)', () => {
    const early = properties.map(p => (p.directionId === 1 ? { ...p, stopOwnDepartures: undefined, departuresByHour: { 7: 2, 8: 2 } } as unknown as ShapeProperties : p));
    expect(groups(early, 'midday').every(g => g.hasVisibleRows)).toBe(true);
  });
  it('a route with no destination names still shows one line for both ways', () => {
    const unnamed = properties.filter(p => p.stretchRole === 'tail' && p.stretchIndex === 0).map(p => ({ ...p, headsign: undefined }) as unknown as ShapeProperties);
    expect(groups(unnamed, 'midday')).toHaveLength(1);
  });
});
