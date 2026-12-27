import { describe, expect, it } from 'vitest';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../../shared/routeCardRows';
import { buildCurrentRoute, routeCardDirectionOrder } from '../../../shared/routeCardRoute';
import { routeCardNotices } from '../../../shared/routeCardNotices';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import type { PeriodKey } from '../../../shared/config';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import winnipeg31json from './fixtures/winnipeg-31-weekday.json';
import ttc119json from './fixtures/ttc-119-weekday.json';
import go30json from './fixtures/go-30-saturday.json';
import levisL3json from './fixtures/levis-l3-saturday.json';
import westcatJjson from './fixtures/westcat-j-weekday.json';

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
  // CIV-7056: a route with no destinations is no longer folded into one line where each direction has a figure of its own.
  it('a route with no destination names shows each way with a figure', () => {
    const unnamed = properties.filter(p => p.stretchRole === 'tail' && p.stretchIndex === 0).map(p => ({ ...p, headsign: undefined }) as unknown as ShapeProperties);
    const shown = groups(unnamed, 'midday');
    expect(shown.map(g => g.rows.some(r => r.display(null).value.headway != null) || g.shared != null)).toEqual([true, true]);
  });
  // GO 30, Saturday (release-my07zmos): the 8:26 AM bus from Bramalea GO isn't in the direction's own hours, so its heading would read "No trips from 6–9 AM".
  it('a direction with nothing to show is not brought back to say "No trips" (GO 30 Saturday AM peak)', () => {
    const go30 = structuredClone(go30json) as unknown as GeoJSON.FeatureCollection;
    normalizeRouteFilterFeatures(go30.features as never);
    expect(groups(go30.features.map(f => f.properties as unknown as ShapeProperties), 'amPeak')).toHaveLength(1);
  });
  // Lévis L3, Saturday (release-my07zmos): both rows end at 7 PM at their own stops, and the shared stretch runs every 29 min until 11 PM.
  it('the period line counts the Shared stretch line\'s buses (Lévis L3 Saturday evening)', () => {
    const l3 = structuredClone(levisL3json) as unknown as GeoJSON.FeatureCollection;
    normalizeRouteFilterFeatures(l3.features as never);
    const route = buildCurrentRoute('stlevis::L3', { stlevis: l3 } as never, 'Saturday', 'evening')!;
    const model = buildRouteCardModel({
      ...route, directionGroups: buildDirectionGroups(route, 'evening'),
      agencyFeatures: l3.features as never, period: 'evening', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
    });
    expect(model.groups.map(g => g.dirId).sort()).toEqual([0, 1]);
    const { period } = routeCardNotices({
      directions: route.directions, model, period: 'evening', maxHeadway: Infinity, nightView: false, agencyFeatures: l3.features as never,
      selectedRouteOutOfFilter: false, hideFilterNotices: false, unevenEnabled: false, routeIsStale: false, expDateStr: '',
    } as never);
    expect(period?.text ?? '').not.toContain('runs only');
  });
  // WestCAT J, weekday (release-my07zmos): the returned Hercules row reads "Irregular". Without it every row gave its hours and the card had no
  // period line; with it the line said "only from 11 PM–12 AM", and a Hercules bus runs until 12:46 AM.
  it('a returned direction adds no "runs only from" line (WestCAT J weekday late)', () => {
    const j = structuredClone(westcatJjson) as unknown as GeoJSON.FeatureCollection;
    normalizeRouteFilterFeatures(j.features as never);
    const route = buildCurrentRoute('westcat::2689', { westcat: j } as never, 'Weekday', 'late')!;
    const model = buildRouteCardModel({
      ...route, directionGroups: buildDirectionGroups(route, 'late'),
      agencyFeatures: j.features as never, period: 'late', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
    });
    expect(model.groups.map(g => g.dirId).sort()).toEqual([0, 1]);
    const { period } = routeCardNotices({
      directions: route.directions, model, period: 'late', maxHeadway: Infinity, nightView: false, agencyFeatures: j.features as never,
      selectedRouteOutOfFilter: false, hideFilterNotices: false, unevenEnabled: false, routeIsStale: false, expDateStr: '',
    } as never);
    expect(period).toBeNull();
  });
});
