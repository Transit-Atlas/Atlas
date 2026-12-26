import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import type { PeriodKey } from '../config';
import { hidesQuietEdge } from '../lastStopLines';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { buildRouteCardModel } from '../routeCardModel';
import { buildCurrentRoute } from '../routeCardRoute';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import { ownTripsKnown } from '../rowTrips';
import fixtures from './fixtures/quiet-edge-lines-6775.json';

// Live release release-my1wkmxm. The card's directions, with their Shared stretch line.
function directionsOf(key: keyof typeof fixtures, day: string, period: PeriodKey) {
  const features = structuredClone(fixtures[key]) as unknown as GeoJSON.Feature[];
  normalizeRouteFilterFeatures(features);
  const { routeId } = features[0].properties as { routeId: string };
  const layers = { a: { type: 'FeatureCollection', features } } as unknown as Parameters<typeof buildCurrentRoute>[1];
  const route = buildCurrentRoute(`a::${routeId}`, layers, day as never, period)!;
  return buildRouteCardModel({
    directions: route.directions, routeShortName: route.routeShortName, routeLongName: route.routeLongName,
    directionGroups: buildDirectionGroups(route, period), agencyFeatures: features, period, maxHeadway: Infinity,
    nightView: false, stableColors: false, hideSpan: false,
  } as unknown as Parameters<typeof buildRouteCardModel>[0]).groups;
}

// Strategy, 2026-12-25: a new line stays off where the stop it is read at has no bus in the first or last hour and the words don't say so.
describe('a new Shared stretch line never hides that buses start late or stop early (CIV-6775)', () => {
  // CIV-6820's line above an only row, which the live data's saved "none" keeps off the site today: it stays off there while its words hide the end.
  it('Omaha 4 to Westroads, Saturday evening, shows none: the last bus leaves by 10 PM and "every 31 min" doesn\'t say so', () => {
    const west = directionsOf('omaha-4-Saturday', 'Saturday', 'evening').find(g => g.dirId === 0)!;
    expect(west.rows.length).toBeGreaterThan(0);
    expect(west.shared).toBeNull();
  });
  it('NFTA 1 to Downtown, weekday evening, keeps the line it had before trip counts (CIV-6874)', () => {
    const downtown = directionsOf('nfta-1-Weekday', 'Weekday', 'evening').find(g => g.dirId === 0)!;
    expect(downtown.shared?.headway).toBe(78);
    expect(hidesQuietEdge(downtown.shared!, downtown.rows[0].feature, 'evening')).toBe(true);
  });

  const row = (departuresByHour: Record<number, number>) => ({ stretchMeta: { main: { departuresByHour } } }) as unknown as ShapeProperties;
  const early = row({ 19: 2, 20: 2, 21: 1 }), late = row({ 20: 2, 21: 2, 22: 1 });
  it.each([
    ['ends early, unsaid', {}, early, 'evening', true],
    ['ends early, said', { edgeText: 'every 30 min until 9:32 PM' }, early, 'evening', false],
    ['starts late, unsaid', {}, late, 'evening', true],
    ['starts late, said', { edgeText: 'every 30 min from 8:07 PM' }, late, 'evening', false],
    ['starts late, only an end said', { edgeText: 'every 30 min until 10:32 PM' }, late, 'evening', true],
    ['a bus in every hour', {}, row({ 19: 1, 20: 1, 21: 1, 22: 1 }), 'evening', false],
    ['only a middle hour empty', {}, row({ 19: 1, 20: 1, 22: 1 }), 'evening', false],
    ['the hours after midnight, counted from 0', {}, row({ 23: 1, 0: 1, 1: 1 }), 'late', false],
    ['a line that says trips or "Irregular"', { irregular: { word: 'Irregular' } }, early, 'evening', false],
    ['the whole day', {}, early, 'all', false],
  ] as const)('%s', (_, line, at, period, hides) => {
    expect(hidesQuietEdge(line, at, period)).toBe(hides);
  });
});

describe('a row whose count may leave out a bus with no time at its stop says no trips (CIV-6775)', () => {
  const row = (over: Partial<ShapeProperties>) => ({
    agencySlug: 'bangor', routeId: '6123', directionId: 0, day: 'Weekday', headsign: 'Old Town', departuresByHour: { 6: 1, 8: 1 }, stopOrder: ['a', 'b', 'c'],
    stopOwnDepartures: { a: { amPeak: 2 }, b: { amPeak: 2 }, c: { amPeak: 2 } }, ...over,
  }) as unknown as ShapeProperties;
  it('Bangor V to Old Town, weekday AM peak, read against its timetable', () => {
    expect(ownTripsKnown(row({}), 'amPeak')).toBe(false);
    expect(ownTripsKnown(row({ routeId: '6124' }), 'amPeak')).toBe(true);
  });
  it('a row with no stop recorded, only at an agency that leaves stops untimed', () => {
    const noStop = { stopOrder: undefined, stopOwnDepartures: undefined, routeId: '7' };
    expect(ownTripsKnown(row({ ...noStop, agencySlug: 'gptc' }), 'amPeak')).toBe(false);
    expect(ownTripsKnown(row({ ...noStop, agencySlug: 'cota' }), 'amPeak')).toBe(true);
    expect(ownTripsKnown(row({ agencySlug: 'gptc', routeId: '7' }), 'amPeak')).toBe(true);
  });
});
