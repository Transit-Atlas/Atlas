import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { rowBoardsAt } from '../ownDepartures';
import { readCardAtMapStop } from '../routeCardMapStop';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import { ownTripsKnown } from '../rowTrips';
import fixtures from './fixtures/drop-off-only-rows-6775.json';

/** A row whose 2 buses in the period are counted at every stop, so nothing in the data says one can't be boarded. */
const row = (over: Partial<ShapeProperties> = {}): ShapeProperties => ({
  agencySlug: 'njt', routeId: '149', routeShortName: '551', directionId: 0, day: 'Weekday', headsign: 'PHILADELPHIA GP OUTLETS',
  departuresByHour: { 23: 2 }, stopOrder: ['a', 'b', 'c'],
  stopOwnDepartures: { a: { late: 2, evening: 2 }, b: { late: 2, evening: 2 }, c: { late: 2, evening: 2 } }, ...over,
} as unknown as ShapeProperties);

describe('rows whose count includes a bus that only lets people off (CIV-6775)', () => {
  it('NJ Transit 551 to Philadelphia GP Outlets, weekday late, gives no trip count', () => {
    expect(ownTripsKnown(row(), 'late')).toBe(false);
  });
  it.each([['another day', { day: 'Saturday' }], ['the other direction', { directionId: 1 }], ['another route', { routeId: '150' }], ['another agency', { agencySlug: 'septa' }]])(
    '%s keeps its count', (_, over) => {
      expect(ownTripsKnown(row(over as Partial<ShapeProperties>), 'late')).toBe(true);
    });
});

describe('a row whose trips are counted when they arrive (CIV-6775, #2252)', () => {
  const lynn = (over: Partial<ShapeProperties> = {}) => ({ agencySlug: 'mbta', routeId: 'Boat-Lynn', directionId: 1, day: 'Weekday', headsign: 'Long Wharf', departuresByHour: { 6: 1, 8: 1, 17: 1, 19: 1 }, ...over } as unknown as ShapeProperties);
  it('the Lynn ferry to Long Wharf, weekday PM peak, gives no trip count: 2 leave and the data has 1', () => {
    expect(ownTripsKnown(lynn(), 'pmPeak')).toBe(false);
    expect(ownTripsKnown(lynn(), 'amPeak')).toBe(true);
  });
});

// Live release release-my1wkmxm: after 11 PM the row's one bus calls only at a stop marked drop-off only and at its last stop.
describe('a row whose only bus in the period just lets people off, at stops the data marks (CIV-6775)', () => {
  const toNewYork = (key: keyof typeof fixtures): ShapeProperties => {
    const [feature] = structuredClone(fixtures[key]) as unknown as GeoJSON.Feature[];
    normalizeRouteFilterFeatures([feature]);
    return { ...feature.properties, agencySlug: 'njt' } as unknown as ShapeProperties;
  };
  it.each([['194, weekday', 'njt-194'], ['161, Sunday', 'njt-161']] as const)('NJ Transit %s 11 PM-2 AM, gives no trip count', (_, key) => {
    const row = toNewYork(key);
    const called = Object.entries(row.stopOwnDepartures ?? {}).filter(([, at]) => (at?.late ?? 0) > 0).map(([stop]) => stop);
    expect(called.length).toBeGreaterThan(1);
    expect(called.filter(stop => rowBoardsAt(row, stop))).toEqual([]);
    expect(ownTripsKnown(readCardAtMapStop(row), 'late')).toBe(false);
    // The mark is what decides it: the same counts with that stop open to boarding give the 1 trip.
    expect(ownTripsKnown(readCardAtMapStop({ ...row, dropOffOnlyStops: [] }), 'late')).toBe(true);
  });
});
