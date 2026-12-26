import { describe, expect, it } from 'vitest';
import type { PeriodKey } from '../config';
import { countsOtherRoutesBuses, OTHER_ROUTES_BUSES_CARDS } from '../lastStopLines';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { keepRowsThatWouldGo } from '../routeCardKeptRows';
import { buildRouteCardModel } from '../routeCardModel';
import { cardGroupLines } from '../routeCardRowHelpers';
import { buildCurrentRoute } from '../routeCardRoute';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import fixtures from './fixtures/other-routes-buses-7226.json';

// CIV-7226 (Strategy, 2026-12-24): a card that also lists another route's destinations counts that route's buses in its Shared stretch line, so
// 20 cards named in shared/lastStopLines.ts show no such line. Live release release-my1wkmxm.
function lines(agency: string, key: keyof typeof fixtures, routeId: string, period: PeriodKey) {
  const features = structuredClone(fixtures[key]) as unknown as GeoJSON.Feature[];
  normalizeRouteFilterFeatures(features);
  const route = buildCurrentRoute(`${agency}::${routeId}`, { [agency]: { type: 'FeatureCollection', features } } as unknown as Parameters<typeof buildCurrentRoute>[1], 'Weekday', period)!;
  const at = (directions: typeof route.directions) => buildRouteCardModel({
    directions, routeShortName: route.routeShortName, routeLongName: route.routeLongName,
    directionGroups: buildDirectionGroups({ ...route, directions }, period), agencyFeatures: features, period, maxHeadway: Infinity,
    nightView: false, stableColors: false, hideSpan: false,
  } as unknown as Parameters<typeof buildRouteCardModel>[0]);
  const model = keepRowsThatWouldGo(at(route.directions), at(route.lastStopDirections), period);
  return Object.fromEntries(model.groups.map((g, i) => [String(g.dirId), {
    shared: g.shared != null, rows: cardGroupLines(g, i, 'Irregular').filter(l => !l.shared).map(l => l.value.replace(/\u2060/g, '').replace(/\s/g, ' ')),
  }]));
}

describe('a Shared stretch line that would count mostly another route’s buses is left out (CIV-7226)', () => {
  it('leaves only the line out: the rows keep their own trips (Golden Gate 172X, weekday PM peak: "every 28 min", 2 of its own)', () => {
    expect(lines('goldengate', 'goldengate-172X', '172X-274', 'pmPeak')['0']).toEqual({ shared: false, rows: ['Irregular', '2 trips from 4–6 PM'] });
  });
  it('keeps the line on the other cards of the same route name (Champaign 50, weekday evening; 3, weekday midday)', () => {
    expect(lines('mtd-champaign', 'champaign-50', 'GREEN LATE NIGHT', 'evening')['1'].shared).toBe(false);
    expect(lines('mtd-champaign', 'champaign-50', 'GREEN EVENING', 'evening')['1'].shared).toBe(true);
    const alternate = lines('mtd-champaign', 'champaign-3', 'LAVENDER ALT', 'midday');
    expect([alternate['0'].shared, alternate['1'].shared]).toEqual([false, false]);
    expect(lines('mtd-champaign', 'champaign-3', 'LAVENDER', 'midday')['0'].shared).toBe(true);
  });
  it('names 20 cards, each found by its agency, route, direction, day and part of the day', () => {
    expect(OTHER_ROUTES_BUSES_CARDS.size).toBe(20);
    const row = { agencySlug: 'cta', directionId: 0, day: 'Sunday', routeId: '53' };
    expect(countsOtherRoutesBuses('53A', [row], 'late', [row])).toBe(true);
    expect(countsOtherRoutesBuses('53', [row], 'late', [row])).toBe(false);
    expect(countsOtherRoutesBuses('53A', [row], 'evening', [row])).toBe(false);
    expect(countsOtherRoutesBuses('53A', [{ ...row, directionId: 1 }], 'late', [row])).toBe(false);
  });
  it('leaves the ordinary Sunday 100 Yellow alone where a route list reads it with the late-night one as one card', () => {
    const late = { agencySlug: 'mtd-champaign', directionId: 1, day: 'Sunday', routeId: 'YELLOW LATE NIGHT SUNDAY' };
    expect(countsOtherRoutesBuses('100', [late], 'pmPeak', [late])).toBe(true);
    expect(countsOtherRoutesBuses('100', [late], 'pmPeak', [{ routeId: 'YELLOW SUNDAY' }, late])).toBe(false);
  });
});
