import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NEARBY_ROUTES_MAX } from '../../../shared/connections';
import { mergeNearbyRouteReading } from '../../utils/nearbyRouteMerge';
import { applyNearbyRoutesRule, nearbyReading } from '../../utils/nearbyRoutesRule';
import { useNearbyRoutes } from '../useNearbyRoutes';

// CIV-7749 (Strategy, December 28, 2026): Near you lists a route that has only a trip or two in the period, after every route with a
// wait, and only where one of those trips leaves. Made-up routes near one point; HERE is by it, FAR about 300 m away.
type Props = Record<string, unknown>;
const HERE = { lat: 43, lon: -79 };
const point = (stopId: string, routeIds: string[], lat = HERE.lat): GeoJSON.Feature => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [HERE.lon, lat] }, properties: { stopId, stopName: stopId, routeIds } });
const row = (routeId: string, over: Props = {}): GeoJSON.Feature => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[-79, 43], [-79, 43.01]] },
  properties: { routeId, routeShortName: routeId, routeType: 3, day: 'Weekday', agencyName: 'T', directionId: 0, headsign: 'Downtown', ...over },
});
const everyTen = { headway: 10, periodHeadways: { midday: 10 }, departuresByHour: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [7 + i, 6])) };
/** One trip at noon, from HERE unless `over` says otherwise. */
const oneTrip = (over: Props = {}) => ({ headway: null, periodHeadways: {}, departuresByHour: { 12: 1 }, stopOrder: ['HERE', 'END'], stopOwnDepartures: { HERE: { midday: 1 } }, ...over });
function nearYou(features: GeoJSON.Feature[]) {
  const layers = { t: { type: 'FeatureCollection' as const, features } };
  return renderHook(() => useNearbyRoutes(HERE, layers, 'Weekday', 'midday')).result.current.map(r => r.routeShortName);
}

describe('Near you and a route with a trip or two (CIV-7749)', () => {
  it('lists it after every route with a wait', () => {
    expect(nearYou([point('HERE', ['1', '9']), row('1', oneTrip()), row('9', everyTen)])).toEqual(['9', '1']);
  });
  it('never pushes out a route with a wait', () => {
    const waits = Array.from({ length: NEARBY_ROUTES_MAX }, (_, i) => `${20 + i}`);
    expect(nearYou([point('HERE', ['1', ...waits]), row('1', oneTrip()), ...waits.map(id => row(id, everyTen))])).toEqual(waits);
  });
  it('takes no place from a route that was "Irregular" before (Bee-Line 38 and 39 on Central Park Ave)', () => {
    const entry = (routeShortName: string, over: Props = {}) => ({ routeShortName, routeLongName: '', headway: null, noRegular: true, distanceMeters: 50, ...over });
    const listed = applyNearbyRoutesRule([entry('38', { tripsOnly: true }), entry('39'), ...['1', '2', '3', '4'].map(n => entry(n, { headway: 10 }))]);
    expect(listed.map(r => r.routeShortName)).toEqual(['1', '2', '3', '4', '39']);
  });
  it('keeps that place when a route\'s rows are folded together', () => {
    const line = (over: Props) => ({ headway: null, limited: false, noRegular: true, distanceMeters: 50, nearestStopName: 'S', ...over }) as never;
    const at = { stopName: 'S', distanceMeters: 50 };
    expect(mergeNearbyRouteReading(line({ tripsOnly: true }), line({}), at).tripsOnly).toBeUndefined();
    expect(mergeNearbyRouteReading(line({ tripsOnly: true }), line({ noRegular: false }), at).tripsOnly).toBe(true);
    expect(mergeNearbyRouteReading(line({ tripsOnly: true }), line({ noRegular: false, headway: 10 }), at).tripsOnly).toBeUndefined();
  });
  it('leaves it out where its trips only end', () => {
    expect(nearYou([point('HERE', ['1']), row('1', oneTrip({ stopOrder: ['START', 'HERE'], stopOwnDepartures: { START: { midday: 1 }, HERE: { midday: 1 } }, arriveOnlyStops: ['HERE'] }))])).toEqual([]);
  });
  it('leaves it out where the trip that leaves is in another part of the day, or only at a stop past the list\'s distance', () => {
    expect(nearYou([point('HERE', ['1']), row('1', oneTrip({ stopOwnDepartures: { HERE: { am: 1 } } }))])).toEqual([]);
    const ends = oneTrip({ stopOrder: ['FAR', 'HERE'], stopOwnDepartures: { FAR: { midday: 1 }, HERE: { midday: 1 } }, arriveOnlyStops: ['HERE'] });
    expect(nearYou([point('HERE', ['1']), point('FAR', ['1'], HERE.lat + 0.0027), row('1', ends)])).toEqual([]);
  });
  it('keeps it where the way back leaves, or a trip that runs alone does', () => {
    const ends = oneTrip({ arriveOnlyStops: ['HERE'] });
    expect(nearYou([point('HERE', ['1']), row('1', ends), row('1', oneTrip({ directionId: 1, headsign: 'Uptown' }))])).toEqual(['1']);
    expect(nearYou([point('HERE', ['1']), row('1', oneTrip({ stopOwnDepartures: {}, stopLoneDepartures: { HERE: [725] } }))])).toEqual(['1']);
  });
  it('goes by the trips that run alone where the row has no counts by stop (Burlington 48)', () => {
    const alone = (stopLoneDepartures: Props, over: Props = {}) => row('48', oneTrip({ stopOwnDepartures: undefined, stopOrder: [], stopLoneDepartures, ...over }));
    expect(nearYou([point('HERE', ['48']), alone({ HERE: [870] })])).toEqual(['48']);
    expect(nearYou([point('HERE', ['48']), alone({ START: [870] })])).toEqual([]);
    expect(nearYou([point('HERE', ['48']), alone({ HERE: [485] })])).toEqual([]);
  });
  it('leaves it out at the last stop of a row with nothing by stop', () => {
    const bare = (stopOrder: string[]) => row('1', oneTrip({ stopOwnDepartures: undefined, stopOrder }));
    expect(nearYou([point('HERE', ['1']), bare(['START', 'HERE'])])).toEqual([]);
    expect(nearYou([point('HERE', ['1']), bare(['HERE', 'END'])])).toEqual(['1']);
  });
  it('changes no route that has a wait or was "Irregular" before', () => {
    const stops = [{ stopId: 'HERE', distanceMeters: 10 }];
    for (const reading of [{ headway: 10 }, { headway: null, noRegular: true }]) expect(nearbyReading(reading, [], stops, 'midday')).toBe(reading);
  });
});
