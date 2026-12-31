import { describe, expect, it, vi } from 'vitest';
import type { PeriodKey } from '../config';
import type { ShapeProperties } from '../cardTypes';
import { routeListCellText } from '../effectiveHeadway';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import { routeListFilterDisplay, routeListLowEnd } from '../routeListDisplay';
import * as cardModel from '../routeCardRows';
import { cardIrregularLines, cardRowReadings } from '../routeListRange';
import { routeReading } from '../routeReading';
import fixtures from './fixtures/lists-as-before-6775.json';

// CIV-6775 (Strategy, 2026-12-25): only the cards give a row's trips in place of its wait. The lists, the agency pages, the MCP and History
// read what they read before. Live release release-my307ee9, cut to the fields these readings use.
function rows(key: keyof typeof fixtures, agencySlug: string): ShapeProperties[] {
  const features = structuredClone(fixtures[key]) as unknown as GeoJSON.Feature[];
  normalizeRouteFilterFeatures(features);
  return features.map(f => ({ ...f.properties, agencySlug }) as unknown as ShapeProperties);
}
const list = (route: ShapeProperties[], period: PeriodKey) => routeListCellText(routeReading(route, period).list)?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
const cardTrips = (route: ShapeProperties[], period: PeriodKey) => cardRowReadings(route, period).map(r => r.value.tripCount).filter(n => n != null);

describe('a route list keeps its wait where the card gives trips (CIV-6775)', () => {
  it.each([
    ['trimet-76', 'trimet', 'evening', 'every 31–63 min', [3]], // the list lost its slow end
    ['cincinnati-5', 'cincinnatimetro', 'evening', 'every 65 min', [3]], // it gave the other way's 61
    ['mata-53', 'mata', 'midday', 'every 120 min', [3, 3]], // it said "Irregular", with buses exactly two hours apart
    ['mbta-106', 'mbta', 'amPeak', 'every 71–95 min', [3, 3]], // it gave the trips
  ] as const)('%s: the list says its wait, and the card still says its trips', (key, agency, period, words, trips) => {
    const route = rows(key, agency);
    expect(list(route, period)).toBe(words);
    expect(cardTrips(route, period)).toEqual(trips);
  });
  it('MBTA 106, Sunday AM peak: the agency pages and History get no faster low end (71 beside 95)', () => {
    const route = rows('mbta-106', 'mbta');
    expect(routeListLowEnd(route, 'amPeak')).toBeNull();
    expect(routeListFilterDisplay(route, 'amPeak').sharedHeadway).toBeUndefined();
  });
  it('a second list reading the same route does not build its card again', () => {
    const route = rows('trimet-76', 'trimet');
    const build = vi.spyOn(cardModel, 'buildRouteCardModel');
    routeReading(route, 'evening').list;
    const first = build.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    routeReading([...route], 'evening').list;
    const again = build.mock.calls.length - first;
    build.mockRestore();
    expect(again).toBe(0);
  });
  it("the map's hide rule hands back the line itself, never the copy it read (CIV-6775)", () => {
    const route = rows('mata-53', 'mata');
    for (const line of cardIrregularLines(route, 'midday')) expect(route).toContain(line);
    expect(cardIrregularLines(route, 'midday').size).toBe(cardIrregularLines(route.map(r => ({ ...r, withoutTripWords: true as const })), 'midday').size);
  });
});
