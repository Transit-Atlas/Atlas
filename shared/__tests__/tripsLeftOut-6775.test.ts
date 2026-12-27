import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import type { PeriodKey } from '../config';
import type { DayType } from '../rules/days';
import { buildRouteCardModel, cardGroupLines } from '../routeCardRows';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { buildCurrentRoute } from '../routeCardRoute';
import { cardRowReadings, cardTripsText, routeCardRange } from '../routeListRange';
import { ownTripsKnown } from '../rowTrips';
import { markTripsLeftOut, rowsRunWholeStretch } from '../tripsLeftOut';
import njt119 from './fixtures/buses-in-no-row-njt-119-6775.json';
import f50 from './fixtures/buses-in-no-row-6775.json';
import njtLists from './fixtures/lists-buses-in-no-row-6775.json';

/**
 * CIV-6775 (Strategy, 2026-12-24): a row without a count at the map's stop says its trips only where its direction's rows hold every bus the
 * stretch runs. WMATA F50 to Ballston, weekday (release-my0wteco): the data's one row has 2 buses in the day, the stretch 35. Real row.
 */
const ballston = f50[0].properties as unknown as ShapeProperties;
const lines = (features: unknown[], id = 'wmata::F50', day: DayType = 'Weekday', period: PeriodKey = 'evening') => {
  const layer = { type: 'FeatureCollection', features };
  const route = buildCurrentRoute(id, { [id.split('::')[0]]: layer } as never, day, period)!;
  const model = buildRouteCardModel({ directions: route.directions, routeShortName: route.routeShortName, routeLongName: route.routeLongName,
    directionGroups: buildDirectionGroups(route, period), agencyFeatures: features as never, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
  return model.groups.flatMap((g, i) => cardGroupLines(g, i, model.limitedWord, false).map(l => l.value));
};
const stretchHours = (hours: Record<number, number>) => ({ ...ballston, stretchMeta: { ...ballston.stretchMeta, main: { ...ballston.stretchMeta!.main!, departuresByHour: hours } } }) as ShapeProperties;

describe('a row whose direction runs buses the data has no row for', () => {
  it('WMATA F50 to Ballston, weekday evening: "Irregular", not "1 trip from 10–11 PM"', () => {
    expect(lines(structuredClone(f50))).toEqual(['Irregular']);
    expect(cardTripsText([ballston], 'evening')).toBeUndefined();
  });

  it('says its trips where the rows hold every bus on the stretch', () => {
    const alone = stretchHours({ 22: 1, 23: 1 });
    expect(markTripsLeftOut([alone])[0]).toBe(alone);
    expect(ownTripsKnown(markTripsLeftOut([alone])[0], 'evening')).toBe(true);
    expect(lines([{ ...f50[0], properties: alone }])[0]).toMatch(/^1 trip from 10/);
    // The route lists say the same words as the card.
    expect(cardTripsText([alone], 'evening')).toMatch(/^1 trip from 10/);
  });

  it('marks only the parts of the day that are short, and counts a row drawn in two pieces once', () => {
    const row = stretchHours({ 12: 2, 22: 2, 23: 1 });
    expect(markTripsLeftOut([row, { ...row }]).map(r => r.tripsLeftOut)).toEqual([['midday', 'evening'], ['midday', 'evening']]);
  });

  it('keeps the trips of a row whose own buses are counted at the map\'s stop', () => {
    const mapStop = ballston.stretchMeta!.main!.refStop;
    const row = { ...ballston, stretchRole: 'main', ownDeparturesByHour: { 22: 1 }, tripsLeftOut: ['evening'], stopOrder: [mapStop, 'last'], stopOwnDepartures: { [mapStop]: { evening: 1 } } } as unknown as ShapeProperties;
    expect(ownTripsKnown(row, 'evening')).toBe(true);
  });
});

describe('a destination with buses and no row on the card', () => {
  it('NJ Transit 119 to New York, Saturday late: "Irregular", not "1 trip", where the 119J\'s buses are in no row', () => {
    expect(lines(structuredClone(njt119), 'njt::17', 'Saturday', 'late')).toEqual(['Irregular']);
  });

  it('only the rows\' own other parts of the day are left out: nothing is missing (Marin 68)', () => {
    const row = { directionId: 0, headsign: 'A', departuresByHour: { 8: 2, 20: 1 } } as unknown as ShapeProperties;
    const other = (hour: number) => ({ directionId: 0, headsign: 'B', departuresByHour: { [hour]: 1 } }) as unknown as ShapeProperties;
    const stretch = { 8: 1, 20: 2 } as unknown as ShapeProperties['departuresByHour'];
    expect(rowsRunWholeStretch([row], [row], stretch, 'evening')).toBe(true);
    expect(rowsRunWholeStretch([row], [row, other(8)], stretch, 'evening')).toBe(true);
    expect(rowsRunWholeStretch([row], [row, other(20)], stretch, 'evening')).toBe(false);
  });
});

// NJ Transit rows as published in release-my1wkmxm. Each reading differs when its own marks are taken out.
describe('the lists and the map read the same marks as the card', () => {
  const rows = (route: keyof typeof njtLists) => structuredClone(njtLists[route]) as unknown as ShapeProperties[];
  it('a row\'s reading says no trips where buses are in no row (routeId 121, weekday AM peak)', () => {
    const read = Object.fromEntries(cardRowReadings(rows('r121'), 'amPeak').map(r => [r.feature.headsign, r.value.tripCount]));
    expect(read).toEqual({ PHILADELPHIA: undefined, BRIDGETON: 1 });
  });
  it('the list\'s range is the card\'s (routeId 151, Saturday late)', () => {
    expect(routeCardRange(rows('r151'), 'late', 'mainStretch')).toMatchObject({ low: 82, high: 82 });
  });
});
