import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../../shared/cardTypes';
import type { PeriodKey } from '../../../shared/config';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { directionsWithOwnLine } from '../../../shared/routeCardEmptyCard';
import { shownRouteCard, withHoveredParts } from '../../../shared/routeCardHoverRows';
import { buildRouteCardModel } from '../../../shared/routeCardModel';
import { sharedShownFigure } from '../../../shared/routeCardRowHelpers';
import type { CardGroup } from '../../../shared/routeCardRowTypes';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { buildCurrentRoute } from '../../../shared/routeCardRoute';
import cats3 from '../../../shared/__tests__/fixtures/cats-3-sunday-7056.json';
import miway103 from '../../../shared/__tests__/fixtures/miway-103-saturday-7056.json';

/** CIV-7056: a route with no destinations (MiWay's express routes) shows each direction, the same as every other card. */
const line = (directionId: number, coordinates: number[][], headwayByPeriod: Record<string, number>) => ({
  type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates },
  properties: { agencySlug: 'miway', routeId: '109', routeShortName: '109', routeLongName: 'Meadowvale Express', day: 'Weekday', directionId, headsign: null, headway: 15, headwayByPeriod, departuresByHour: Object.fromEntries([6, 7, 8, 9, 12, 15, 17, 20].map(hour => [hour, 4])) } as unknown as ShapeProperties,
});
// MiWay 109, weekdays, release-my0wteco.
const features = [
  line(0, [[-79.539, 43.635], [-79.759, 43.584]], { amPeak: 15, midday: 15, pmPeak: 10, evening: 13 }),
  line(1, [[-79.759, 43.584], [-79.539, 43.635]], { amPeak: 10, midday: 15, pmPeak: 15, evening: 15 }),
];
const card = (period: PeriodKey) => {
  const route = { routeShortName: '109', routeLongName: 'Meadowvale Express', directions: features.map(f => f.properties), features };
  const model = buildRouteCardModel({ ...route, directionGroups: buildDirectionGroups(route as never, period), agencyFeatures: features as never, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
  return { names: model.showDirectionSections, rows: model.groups.map(g => [g.boundLabel, g.rows.map(row => row.display(null).value.displayH)]) };
};

describe('a card with no destinations (CIV-7056)', () => {
  it('shows each direction by its compass name', () => {
    expect(card('amPeak')).toEqual({ names: true, rows: [['Westbound', [15]], ['Eastbound', [10]]] });
    expect(card('pmPeak')).toEqual({ names: true, rows: [['Westbound', [10]], ['Eastbound', [15]]] });
  });

  it('shows both where they read the same', () => {
    expect(card('midday')).toEqual({ names: true, rows: [['Westbound', [15]], ['Eastbound', [15]]] });
  });

  // Trois-Rivières SC4 (release-my0wteco): a school bus east to District 55 at 7 AM and west at 4 PM, one of each, so no figure either way.
  const school = (signs: [string | null, string | null], hours: [number, number], period: PeriodKey | 'all') => {
    const none = { amPeak: null, midday: null, pmPeak: null, evening: null, late: null, overnight: null };
    const directions = signs.map((headsign, directionId) => ({
      agencySlug: 'sttr', routeId: 'SC4', routeShortName: 'SC4', routeLongName: 'Secteur 4', day: 'Weekday', directionId, headsign, headway: null, headwayByPeriod: none,
      periodCoverageHeadway: none, worstDirectionPeriodCoverageHeadway: none, departuresByHour: { [hours[directionId]]: 1 }, departuresInDay: 1, noRouteShape: true,
    }) as unknown as ShapeProperties);
    const route = { routeShortName: 'SC4', routeLongName: 'Secteur 4', directions };
    const model = buildRouteCardModel({ ...route, directionGroups: buildDirectionGroups(route as never, period), agencyFeatures: [], period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
    return model.groups.flatMap(g => [...g.rows, ...g.spanRows].map(row => row.label));
  };

  it('names both ways of a route with no figure', () => {
    expect(school(['District 55', 'Mariette-Duval'], [7, 16], 'all')).toEqual(['to District 55', 'to Mariette-Duval']);
  });

  it('leaves out a direction with no buses in the part of the day', () => {
    expect(school(['District 55', 'Mariette-Duval'], [7, 16], 'amPeak')).toEqual(['to District 55']);
    expect(school(['District 55', 'Mariette-Duval'], [7, 16], 'pmPeak')).toEqual(['to Mariette-Duval']);
  });

  it('keeps one line where the second would read the same', () => {
    expect(school([null, null], [7, 8], 'all')).toHaveLength(1);
    const group = (dirId: number, label: string) => ({ dirId, hasVisibleRows: true, shared: null, rows: [], spanRows: [{ label }] }) as unknown as CardGroup;
    const kept = (...labels: string[]) => directionsWithOwnLine(labels.map((label, i) => group(i, label)), labels.map((_, directionId) => ({ directionId, departuresByHour: { 8: 1 } }) as unknown as ShapeProperties), 'all').map(g => g.dirId);
    expect(kept('to Loop', 'to Loop')).toEqual([0]);
    expect(kept('to District 55', 'to Mariette-Duval')).toEqual([0, 1]);
  });

  // Xpress 410 (release-my1nk2kh): its data has no departures by hour, so the way back was added overnight, when it has no buses.
  it("doesn't add a direction whose data can't say when it runs", () => {
    const none = { amPeak: null, midday: null, pmPeak: null, evening: null, late: null, overnight: null };
    const directions = ['Lindbergh Center Station', 'Sugarloaf Mills'].map((headsign, i) => ({
      agencySlug: 'xpress-ga', routeId: '410', routeShortName: '410', routeLongName: 'Sugarloaf Mills - Lindbergh Cent', day: 'Weekday', directionId: 1 - i, headsign, tier: 'span', headway: null, headwayByPeriod: none,
      periodCoverageHeadway: none, worstDirectionPeriodCoverageHeadway: none,
    }) as unknown as ShapeProperties);
    const route = { routeShortName: '410', routeLongName: 'Sugarloaf Mills - Lindbergh Cent', directions };
    for (const period of ['overnight', 'midday', 'all'] as const) {
      const model = buildRouteCardModel({ ...route, directionGroups: buildDirectionGroups(route as never, period), agencyFeatures: [], period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
      expect(model.groups.flatMap(g => [...g.rows, ...g.spanRows].map(row => row.label))).toEqual(['to Lindbergh Center Station']);
    }
  });

  // SEPTA 475, CDTA 840 (release-my1wkmxm): the all-day card's second direction has an empty list of departures by hour.
  it("doesn't add an all-day direction whose data counts no bus", () => {
    const group = (dirId: number, label: string) => ({ dirId, hasVisibleRows: true, shared: null, rows: [], spanRows: [{ label }] }) as unknown as CardGroup;
    const kept = (hours: Record<string, number>) => directionsWithOwnLine([group(0, 'to Verree-Marchman'), group(1, 'to Bustleton-Philmont')],
      [{ directionId: 0, departuresByHour: { 7: 1 } }, { directionId: 1, departuresByHour: hours }] as unknown as ShapeProperties[], 'all').map(g => g.dirId);
    expect(kept({})).toEqual([0]);
    expect(kept({ 15: 1 })).toEqual([0, 1]);
  });

  // A count of 0 isn't proof (CIV-7153): OC Transpo 302's bus to St-Laurent leaves at 8:58 AM and is still running after 9.
  it('keeps the direction the card already showed, even where its data counts no bus', () => {
    const group = (dirId: number, label: string) => ({ dirId, hasVisibleRows: true, shared: null, rows: [], spanRows: [{ label }] }) as unknown as CardGroup;
    expect(directionsWithOwnLine([group(0, 'to St-Laurent'), group(1, 'to Cumberland')],
      [{ directionId: 0, departuresByHour: { 8: 1 } }, { directionId: 1, departuresByHour: { 14: 1 } }] as unknown as ShapeProperties[], 'midday').map(g => g.dirId)).toEqual([0, 1]);
  });

  // King County 43, Sunday 6-9 AM (release-my1wkmxm): no bus southbound, and the card named the northbound's end ("every 30 min until 7:56 AM").
  it("doesn't add the first direction where the card named the other's start or end instead, and it has no bus", () => {
    const group = (dirId: number, label: string, rows: unknown[]) => ({ dirId, hasVisibleRows: true, shared: null, rows, spanRows: rows.length ? [] : [{ label }] }) as unknown as CardGroup;
    const north = { label: 'to University District', display: () => ({ value: { headway: 30, displayH: 30 } }) };
    const kept = (southbound: Record<string, number>, edge: boolean) => directionsWithOwnLine([group(1, 'to Capitol Hill', []), group(0, '', [north])],
      [{ directionId: 1, departuresByHour: southbound }, { directionId: 0, departuresByHour: { 7: 2 } }] as unknown as ShapeProperties[], 'amPeak', edge).map(g => g.dirId);
    expect(kept({ 16: 1 }, true)).toEqual([0]);
    expect(kept({ 8: 1 }, true)).toEqual([1, 0]);
    expect(kept({ 16: 1 }, false)).toEqual([1, 0]);
  });

  // Ontario Northland 301 (release-my1wkmxm): the 5:05 AM bus to Cochrane arrives at 6:20, and the data counts the arrival.
  it("doesn't add a direction named as having no bus then", () => {
    const group = (dirId: number, label: string) => ({ dirId, hasVisibleRows: true, shared: null, rows: [], spanRows: [{ label }] }) as unknown as CardGroup;
    const named = { agencySlug: 'ontario-northland', routeShortName: 'North Bay - Timmins', day: 'Weekday' };
    const kept = (period: PeriodKey | 'all') => directionsWithOwnLine([group(0, 'to Timmins'), group(1, 'to Cochrane')],
      [{ ...named, directionId: 0, departuresByHour: { 11: 1 } }, { ...named, directionId: 1, departuresByHour: { 6: 1 } }] as unknown as ShapeProperties[], period).map(g => g.dirId);
    expect(kept('amPeak')).toEqual([0]);
    expect(kept('all')).toEqual([0, 1]);
  });

  // A row's trips ("1 trip from 7–8 PM") have digits and give no frequency, so they count as "Irregular" does.
  it('reads a frequency from the row, not from a digit in its words', () => {
    type Shown = { value: Record<string, unknown>; limitedLabel?: string };
    const trips: Shown = { value: { isLimited: true }, limitedLabel: '1 trip from 7–8 PM' };
    const irregular: Shown = { value: { isLimited: true }, limitedLabel: 'Irregular' };
    const every30: Shown = { value: { isLimited: false, headway: 30, displayH: 30 } };
    const until: Shown = { value: { isLimited: false, edgeText: 'every 20 min until 11:41 PM' } };
    const flaggedWords: Shown = { value: { isLimited: true, edgeText: 'every 30 min until 8:41 PM' }, limitedLabel: 'every 30 min until 8:41 PM' };
    const ownTrips: Shown = { value: { isLimited: true, ownBuses: true, edgeText: '2 trips from 7–9 PM' }, limitedLabel: '2 trips from 7–9 PM' };
    const kept = (...rows: Shown[]) => directionsWithOwnLine(
      rows.map((shown, dirId) => ({ dirId, hasVisibleRows: true, shared: null, rows: [{ label: '', display: () => shown }], spanRows: [] }) as unknown as CardGroup),
      rows.map((_, directionId) => ({ directionId, departuresByHour: { 19: 1 } }) as unknown as ShapeProperties), 'evening').map(g => g.dirId);
    expect(kept(irregular, trips)).toEqual([0]);
    expect(kept(trips, irregular)).toEqual([0]);
    expect(kept(every30, trips)).toEqual([0, 1]);
    expect(kept(irregular, every30)).toEqual([0, 1]);
    expect(kept(irregular, until)).toEqual([0, 1]);
    expect(kept(irregular, flaggedWords)).toEqual([0, 1]);
    expect(kept(flaggedWords, irregular)).toEqual([0, 1]);
    expect(kept(irregular, ownTrips)).toEqual([0]);
  });

  // CATS 3 Sunday, 6-9 AM (release-my1nk2kh): only the inbound direction reads a figure, on its line. CIV-7057: outbound buses set off too, so
  // it has its own row, "Irregular" here because this file holds no trip starts.
  it('names the destination on a direction left with one line', () => {
    const features = structuredClone(cats3).map(f => ({ ...f, properties: { ...f.properties, agencySlug: 'cats' } }));
    normalizeRouteFilterFeatures(features as never);
    const route = buildCurrentRoute('cats::3', { cats: { type: 'FeatureCollection', features } } as never, 'Sunday', 'amPeak')!;
    const model = buildRouteCardModel({ ...route, directionGroups: buildDirectionGroups(route, 'amPeak'), agencyFeatures: features as never, period: 'amPeak', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
    expect(model.groups.map(g => [g.shared?.label, g.shared?.edgeText, g.rows.length])).toEqual([[undefined, undefined, 1], ['to Inbound', 'every 40 min from 7:12 AM', 0]]);
    // The evening card with 7 AM hovered says what the morning card does, not "3 trips from 7-9 AM".
    const evening = buildCurrentRoute('cats::3', { cats: { type: 'FeatureCollection', features } } as never, 'Sunday', 'evening')!;
    const input = { ...evening, directionGroups: buildDirectionGroups(evening, 'evening'), agencyFeatures: features as never, period: 'evening' as const, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false };
    const hovered = withHoveredParts(evening, input, shownRouteCard(evening, input)).groups.flatMap(g => g.rows.map(row => row.display(7)));
    expect(hovered.map(shown => [shown.value.headwayLabel, shown.limitedLabel])).toEqual([[undefined, 'Irregular'], ['every 40 min from 7:12 AM', undefined]]);
  });

  // The words each part's card gives one direction with an hour hovered: its row's, or its line's where that names the destination.
  const saidAt = (agencySlug: string, id: string, day: string, saved: object[], directionId: number) => {
    const features = structuredClone(saved as { properties: object }[]).map(f => ({ ...f, properties: { ...f.properties, agencySlug } }));
    normalizeRouteFilterFeatures(features as never);
    return (period: PeriodKey, hour: number) => {
      const route = buildCurrentRoute(`${agencySlug}::${id}`, { [agencySlug]: { type: 'FeatureCollection', features } } as never, day as never, period)!;
      const input = { ...route, directionGroups: buildDirectionGroups(route, period), agencyFeatures: features as never, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false };
      return withHoveredParts(route, input as never, shownRouteCard(route, input as never)).groups.filter(g => Number(g.dirId) === directionId).flatMap(g => [
        ...(g.shared?.label.startsWith('to ') ? [sharedShownFigure(g.shared, hour)!].map(f => f.limitedLabel ?? f.headwayLabel ?? `every ${f.headway} min`) : []),
        ...g.rows.map(row => row.display(hour)).map(d => d.limitedLabel ?? d.value.headwayLabel ?? d.value.edgeText ?? `every ${d.value.headway} min`),
      ]).map(words => words.replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, ''));
    };
  };

  // Strategy, 2026-12-26: a hovered hour reads the same whichever part of the day is open. CATS 3's 6-9 AM and late cards keep one line, "to Inbound",
  // which the other parts have as a row; MiWay 103's late card has only a trip count eastbound, where the others have a figure.
  it.each([
    ['CATS 3, Sunday, to Inbound', saidAt('cats', '3', 'Sunday', cats3, 0), {
      7: 'every 40 min from 7:12 AM', 8: 'every 40 min from 7:12 AM', 9: 'every 32 min', 18: 'every 30 min until 5:42 PM', 19: 'every 35 min', 23: 'every 30 min until 12:52 AM',
    }],
    ['MiWay 103, Saturday, eastbound', saidAt('miway', '103', 'Saturday', miway103, 1), {
      6: 'every 25 min', 10: 'every 26 min', 13: 'every 24 min', 20: 'every 24 min', 22: 'every 22 min', 23: '2 trips from 11 PM\u201312 AM',
    }],
  ])('says the same for a hovered hour whichever part of the day is open: %s', (_name, said, expected) => {
    for (const period of ['amPeak', 'midday', 'pmPeak', 'evening', 'late'] as const) for (const [hour, words] of Object.entries(expected)) {
      expect(said(period, Number(hour)), `${period} card at ${hour}`).toEqual([words]);
    }
  });
});
