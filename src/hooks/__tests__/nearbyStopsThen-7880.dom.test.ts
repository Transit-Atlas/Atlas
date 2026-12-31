import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { routeStopsHereThen, stopRoutePeriodBit } from '../../../shared/stopRoutePeriods';
import type { DayType } from '../../../shared/dayTypes';
import type { TimePeriod } from '../../../shared/cardTypes';
import { nearbyRouteClosestStops } from '../../utils/nearbyRouteClosestStops';
import { useNearbyRoutes } from '../useNearbyRoutes';

// CIV-7880 (Strategy, December 28, 2026): "Near you lists a route only where at least one of its trips stops within 200 m in that part of the day."
// NYC Subway at Bleecker St: the 6 stops all day, the 4 only late at night. The marks are made up of the parts of the day each one stops in.
type Period = Parameters<typeof stopRoutePeriodBit>[1];
const mark = (day: DayType, ...periods: Period[]) => periods.reduce((bits, p) => bits | stopRoutePeriodBit(day, p), 0);
const FOUR = mark('Weekday', 'late', 'overnight'), SIX = mark('Weekday', 'amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight');
const BLEECKER = { lat: 40.725915, lon: -73.994659 };
const stop = (stopName: string, routeIds: string[], routePeriodBits: unknown, metresNorth = 0): GeoJSON.Feature => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [BLEECKER.lon, BLEECKER.lat + metresNorth / 111_195] },
  properties: { stopId: stopName, stopName, routeIds, ...(routePeriodBits ? { routePeriodBits } : {}) },
});
const train = (routeId: string, every: number): GeoJSON.Feature => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[-73.99, 40.72], [-73.99, 40.73]] },
  properties: { routeId, routeShortName: routeId, routeType: 1, day: 'Weekday', agencyName: 'NYC Subway', directionId: 0, headsign: 'Uptown', headway: every,
    periodHeadways: Object.fromEntries(['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight'].map(p => [p, every])), departuresByHour: Object.fromEntries(Array.from({ length: 24 }, (_, i) => [i + 6, 60 / every])) },
});
const trains = [train('4', 6), train('6', 10)];
const nearYou = (features: GeoJSON.Feature[], period: TimePeriod, day: DayType = 'Weekday') =>
  renderHook(() => useNearbyRoutes(BLEECKER, { nyct: { type: 'FeatureCollection', features } }, day, period)).result.current.map(r => [r.routeShortName, r.nearestStopName]);
const bleecker = (marks: unknown) => [stop('Bleecker St', ['4', '6'], marks), ...trains];

describe('Near you lists only the routes that stop nearby then (CIV-7880)', () => {
  it('NYC Subway 4 at Bleecker St is out on weekdays from 6 to 9 AM and stays late at night; the 6 stays in both', () => {
    expect(nearYou(bleecker([FOUR, SIX]), 'amPeak')).toEqual([['6', 'Bleecker St']]);
    expect(nearYou(bleecker([FOUR, SIX]), 'late')).toEqual([['4', 'Bleecker St'], ['6', 'Bleecker St']]);
  });
  it('a stop with no mark keeps its routes', () => {
    expect(nearYou(bleecker(undefined), 'amPeak').map(r => r[0])).toEqual(['4', '6']);
    expect(nearYou(bleecker([null, SIX]), 'amPeak').map(r => r[0])).toEqual(['4', '6']);
  });
  it('names the nearest stop where the route does stop then, and leaves out one past 200 m', () => {
    const next = (metres: number) => [...bleecker([FOUR, SIX]), stop('Next St', ['4'], [SIX], metres)];
    expect(nearYou(next(150), 'amPeak')).toEqual([['4', 'Next St'], ['6', 'Bleecker St']]);
    expect(nearYou(next(150), 'late')).toEqual([['4', 'Bleecker St'], ['6', 'Bleecker St']]);
    expect(nearYou(next(300), 'amPeak')).toEqual([['6', 'Bleecker St']]);
  });
  it('goes by the day picked, and over the whole day by any part of it', () => {
    expect(routeStopsHereThen(FOUR, 'Weekday', 'all')).toBe(true);
    expect(routeStopsHereThen(FOUR, 'Sunday', 'all')).toBe(false);
    expect(routeStopsHereThen(undefined, 'Sunday', 'all')).toBe(true);
    expect(nearYou(bleecker([mark('Sunday', 'midday'), SIX]), 'all').map(r => r[0])).toEqual(['6']);
  });
  it('the stop card\'s Nearby routes does the same', () => {
    const near = (period: Period) => nearbyRouteClosestStops([...bleecker([FOUR, SIX]), stop('Next St', ['4'], [SIX], 150)], BLEECKER.lat, BLEECKER.lon, undefined, undefined, 200, bits => routeStopsHereThen(bits, 'Weekday', period));
    expect(near('amPeak').get('4')).toMatchObject({ stopName: 'Next St', stops: [{ stopId: 'Next St' }] });
    expect(near('late').get('4')).toMatchObject({ stopName: 'Bleecker St' });
    expect(nearbyRouteClosestStops(bleecker([FOUR, SIX]), BLEECKER.lat, BLEECKER.lon, undefined, undefined, 200, bits => routeStopsHereThen(bits, 'Weekday', 'amPeak')).has('4')).toBe(false);
  });
});
