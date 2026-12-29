import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NEARBY_ROUTES_MAX } from '../../../shared/connections';
import { stopRoutePeriodBit } from '../../../shared/stopRoutePeriods';
import { mergeNearbyRouteReading } from '../../utils/nearbyRouteMerge';
import { applyNearbyRoutesRule, nearbyReading } from '../../utils/nearbyRoutesRule';
import { useNearbyRoutes } from '../useNearbyRoutes';

// CIV-7749 (Strategy, December 28, 2026): Near you lists a route that has only a trip or two in the period, after every route with a
// wait, and only where one of those trips leaves. Made-up routes near one point; HERE is by it, FAR about 300 m away.
type Props = Record<string, unknown>;
const HERE = { lat: 43, lon: -79 };
const point = (stopId: string, routeIds: string[], lat = HERE.lat, over: Props = {}): GeoJSON.Feature => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [HERE.lon, lat] }, properties: { stopId, stopName: stopId, routeIds, ...over } });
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
  // The direction through the stop has no trip then; the other one does, and says nothing at a stop it was never counted at.
  const elsewhere = [row('1', oneTrip({ stopOwnDepartures: { HERE: { amPeak: 2 } }, departuresByHour: { 7: 2 } })), row('1', oneTrip({ directionId: 1, stopOrder: ['X', 'Y'], stopOwnDepartures: { X: { midday: 1 } } }))];
  const marked = (...periods: Parameters<typeof stopRoutePeriodBit>[1][]) => ({ routePeriodBits: [periods.reduce((n, p) => n | stopRoutePeriodBit('Weekday', p), 0)] });
  it('leaves it out where its trips never come in that part of the day (Akron 61 at W. Market & Miller, 3-7 PM; Bee-Line 28 at Central Plaza, 9 AM-3 PM)', () => {
    expect(nearYou([point('HERE', ['1'], HERE.lat, marked('amPeak')), ...elsewhere])).toEqual([]);
  });
  it('goes by the rows where the stop has no mark (older data)', () => {
    expect(nearYou([point('HERE', ['1']), ...elsewhere])).toEqual(['1']);
  });
  it('needs a count that shows a trip leaving where the stop is marked, since a marked trip may only end there', () => {
    const here = point('HERE', ['1'], HERE.lat, marked('midday'));
    expect(nearYou([here, row('1', oneTrip())])).toEqual(['1']);
    expect(nearYou([here, row('1', oneTrip({ stopOwnDepartures: undefined, stopLoneDepartures: { HERE: [725] } }))])).toEqual(['1']);
    // Burlington 48 at 658: the only trip there runs alone and ends there, which its list leaves out.
    expect(nearYou([here, row('1', oneTrip({ stopOwnDepartures: undefined, stopOrder: [], stopLoneDepartures: { START: [725] } }))])).toEqual([]);
    // Akron 8, Sunday evening: one pattern ends there, and another was never counted there.
    const ends = row('1', oneTrip({ directionId: 1, stopOrder: ['START', 'HERE'], stopOwnDepartures: { START: { midday: 1 }, HERE: { midday: 1 } }, arriveOnlyStops: ['HERE'] }));
    expect(nearYou([here, ends, row('1', oneTrip({ stopOrder: ['X', 'Y'], stopOwnDepartures: { X: { midday: 1 } } }))])).toEqual([]);
  });
  it('names the nearest stop one of its trips leaves from', () => {
    const near = [point('HERE', ['1'], HERE.lat, marked('amPeak')), point('NEXT', ['1'], HERE.lat + 0.0003, marked('midday'))];
    const layers = { t: { type: 'FeatureCollection' as const, features: [...near, row('1', oneTrip({ stopOrder: ['NEXT', 'END'], stopOwnDepartures: { NEXT: { midday: 1 } } }))] } };
    expect(renderHook(() => useNearbyRoutes(HERE, layers, 'Weekday', 'midday')).result.current.map(r => r.nearestStopName)).toEqual(['NEXT']);
  });
  // Bee-Line 41 at stop 900: the route has a trip or two in the period, and the stop's own card says "every 15".
  it('leaves it out where a stop card near the person gives it a wait', () => {
    const wait = { stopHeadways: { HERE: 15 }, stopPeriodHeadways: { HERE: { midday: 15 } }, stopOwnPeriodHeadways: { HERE: { midday: 15 } }, stopOwnDepartures: { HERE: { midday: 4 } } };
    expect(nearYou([point('HERE', ['1', '9']), row('1', oneTrip(wait)), row('9', everyTen)])).toEqual(['9']);
    // At another stop within the distance; not at one past it.
    const two = (lat: number) => [point('HERE', ['1']), point('NEXT', ['1'], lat), row('1', oneTrip()), row('1', oneTrip({ directionId: 1, headsign: 'Uptown', stopOrder: ['NEXT', 'END'], stopHeadways: { NEXT: 15 }, stopPeriodHeadways: { NEXT: { midday: 15 } }, stopOwnPeriodHeadways: { NEXT: { midday: 15 } }, stopOwnDepartures: { NEXT: { midday: 4 } } }))];
    expect(nearYou(two(HERE.lat + 0.0003))).toEqual([]);
    expect(nearYou(two(HERE.lat + 0.0027))).toEqual(['1']);
  });
  it('reads the whole station\'s card, as a click on the stop does', () => {
    const uptown = row('1', oneTrip({ directionId: 1, headsign: 'Uptown', stopOrder: ['B', 'END'], stopHeadways: { B: 15 }, stopPeriodHeadways: { B: { midday: 15 } }, stopOwnPeriodHeadways: { B: { midday: 15 } }, stopOwnDepartures: { B: { midday: 4 } } }));
    // Past the list's distance, so only the station joins it.
    const bays = (a: string, b: string) => [point('HERE', ['1'], HERE.lat, { stopName: a }), point('B', ['1'], HERE.lat + 0.0021, { stopName: b }), row('1', oneTrip()), uptown];
    expect(nearYou(bays('Kipling Terminal Platform 1', 'Kipling Terminal Platform 2'))).toEqual([]);
    expect(nearYou(bays('Main St', 'Oak St'))).toEqual(['1']);
  });
  it('reads a wait under a row whose sign names no place, by its end stop\'s name', () => {
    const noSign = { headsign: '', stopOrder: ['HERE', 'MID', 'END'], endStopId: 'MID', stopHeadways: { HERE: 15 }, stopPeriodHeadways: { HERE: { midday: 15 } }, stopOwnPeriodHeadways: { HERE: { midday: 15 } }, stopOwnDepartures: { HERE: { midday: 4 } } };
    expect(nearYou([point('HERE', ['1']), point('MID', [], HERE.lat + 0.005, { stopName: 'Mid Plaza' }), row('1', oneTrip(noSign))])).toEqual([]);
  });
  it('lists the next route in place of one left out', () => {
    const entry = (routeShortName: string) => ({ routeShortName, routeLongName: '', headway: null, noRegular: true, tripsOnly: true as const, distanceMeters: 50 });
    expect(applyNearbyRoutesRule(['1', '2', '3', '4', '5', '6'].map(entry), e => e.routeShortName === '2').map(r => r.routeShortName)).toEqual(['1', '3', '4', '5', '6']);
  });
  it('changes no route that has a wait or was "Irregular" before', () => {
    const stops = [{ stopId: 'HERE', routeId: '1', distanceMeters: 10 }];
    for (const reading of [{ headway: 10 }, { headway: null, noRegular: true }]) expect(nearbyReading(reading, [], stops, 'Weekday', 'midday')).toBe(reading);
  });
});
