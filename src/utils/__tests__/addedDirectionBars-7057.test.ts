import { describe, expect, it } from 'vitest';
import type { TimePeriod } from '../../../shared/cardTypes';
import { SPARKLINE_HOURS } from '../../../shared/config';
import { routeHourModel } from '../../../shared/hourChartModel';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { cardChartReadings, shownRouteCard } from '../../../shared/routeCardHoverRows';
import { buildCurrentRoute } from '../../../shared/routeCardRoute';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import data from '../../../shared/__tests__/fixtures/added-direction-bars-7057.json';

/** The bars a route card's hour chart draws, from the published route file (December 26, 2026). */
function barsOf(key: keyof typeof data, period: TimePeriod) {
  const [slug, routeId, day] = key.split('|');
  const layer = structuredClone(data[key]) as never as GeoJSON.FeatureCollection;
  normalizeRouteFilterFeatures(layer.features as never);
  const route = buildCurrentRoute(`${slug}::${routeId}`, { [slug]: layer } as never, day as never, period)!;
  const input = { ...route, directionGroups: buildDirectionGroups(route, period), agencyFeatures: layer.features, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false } as never;
  const card = shownRouteCard(route as never, input), readings = cardChartReadings(route as never, input);
  return routeHourModel({
    groups: card.displayGroups, directions: route.directions, primaryMultiBranch: card.primaryMultiBranch, period, hours: SPARKLINE_HOURS, readingOf: g => readings.of(g, period),
  }).defaultMerged;
}

// CIV-7057: a direction added to a card shows one row, but other buses can share its stretch, and its hour bars count those too.
describe('the hour bars of a direction added to a card (CIV-7057)', () => {
  it('TransLink N19, Sunday 3 and 4 AM: 3 buses an hour, not the Surrey Central buses alone (every 31 and 42)', () => {
    const bars = barsOf('translink|6834|Sunday', 'late');
    expect([bars[27], bars[28]]).toEqual([21, 21]);
  });

  it('TTC 320, Sunday 5 AM: every 8 with Wilson’s buses, not every 15', () => {
    expect(barsOf('ttc|320|Sunday', 'late')[5]).toBe(8);
  });

  it('Pace 530, Saturday 5 PM: the bar stays', () => {
    expect(barsOf('pace-bus|530|Saturday', 'amPeak')[17]).toBe(30);
  });

  it("Centro 974, weekday 7 AM: four school buses a minute apart, each on its own row, draw no \"every 1 min\" bar", () => {
    expect(barsOf('centro|22018|Weekday', 'amPeak')[7] ?? null).toBeNull();
  });
});
