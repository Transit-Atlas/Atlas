import { describe, expect, it } from 'vitest';
import { buildStopRoutes } from '../../shared/stopRoutes';
import { stopRoutePeriodBit } from '../../shared/stopRoutePeriods';
import type { Timetable } from '../../shared/timetable';
import { leavingHoursByStop } from '../leavingHoursByStop';
import type { ListedTrips } from '../timetable';

// CIV-7449, from the timetable's trips to the words on the stop card: the weekday buses of one route after 11 PM, as the agency's file has them in the week of December 21, 2026.
const min = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
/** Each bus as its calls, "stop time". `busesLeave`: the stops a bus leaves after 11 PM. */
const lateLine = (route: { id: string; name: string; headsign: string }, buses: string[][], busesLeave: string[], stopId: string) => {
  const calls = buses.map(bus => bus.map(call => call.split(' ')));
  const places = [...new Set(calls.flat().map(([stop]) => stop))];
  const timetable: Timetable = {
    v: 1, referenceDate: '2026-12-23', days: { Weekday: 'Monday', Saturday: null, Sunday: null }, places, routes: [[route.id, route.name]], headsigns: [],
    trips: calls.map(bus => [0, -1, 1, bus.flatMap(([stop, time]) => [places.indexOf(stop), min(time), min(time)])]), tripDirections: calls.map(() => 0),
  };
  const listed = (t: Timetable): ListedTrips => ({ timetable: t, lists: t.trips.map(x => x[2]), closedFrom: new Map() });
  const late = stopRoutePeriodBit('Weekday', 'late');
  const hours = leavingHoursByStop({ published: listed(timetable), nights: listed({ ...timetable, trips: [], tripDirections: [] }), feedDays: new Set(['Weekday']), stopNames: new Map() },
    new Map(places.map(id => [id, new Map([[route.id, busesLeave.includes(id) ? late : 0]])])), new Map(), new Map());
  const properties = { routeId: route.id, routeShortName: route.name, agencySlug: 'x', day: 'Weekday', directionId: 0, headsign: route.headsign, routeType: 3, tier: 'span', stopOrder: places, headwayByPeriod: { late: 60 }, routeFilterHeadwayByPeriod: { late: null }, routeRunsByPeriod: { late: false }, departuresByHour: { 23: 1, 24: 1, 25: 1 } };
  return buildStopRoutes({
    siblingIdsByAgency: { x: new Set([stopId]) }, routesByAgency: { x: new Set([route.id]) }, routePeriodBitsByAgency: { x: new Map([[route.id, [late]]]) },
    leavingByAgency: { x: { hours, stationOf: () => null } },
    layers: { x: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: null, properties }] } as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period: 'late',
  }).map(r => r.noNumber?.text.replace(/\u2060/g, '').replace(/\u00a0/g, ' '));
};

describe('a stop card line with no figure at two real stops, weekday 11 PM to 2 AM (CIV-7449)', () => {
  const SMART_125 = { id: '125', name: '125', headsign: 'Fort Street-River Rouge' };
  const smart = (stopId: string) => lateLine(SMART_125, [['99 23:07', '100 23:08', '103 23:09'], ['99 23:37', '100 23:38', '103 23:39']], ['99', '100'], stopId);
  it('SMART 125 at stop 103, its last stop: no line, where the card said "2 trips from 11 PM–12 AM"', () => {
    expect(smart('103')).toEqual([]);
  });
  it('legitimate: the stop before it, where both buses go on, keeps its line', () => {
    expect(smart('100')).toEqual(['2 trips from 11 PM–12 AM']);
  });

  it('NJ Transit 551 at stop 23759: the one bus that stops there, where the card said "3 trips from 11 PM–2 AM"', () => {
    const buses = [['39352 21:40', '23759 22:04', '44349 23:05'], ['39352 22:40', '23759 23:04', '44349 24:05'], ['39352 23:40', '1582 24:23', '44349 25:03'], ['39352 24:55', '1582 25:38', '44349 26:18']];
    expect(lateLine({ id: '149', name: '551', headsign: '551 PHILADELPHIA' }, buses, ['39352', '23759', '1582'], '23759')).toEqual(['1 trip from 11 PM–12 AM']);
  });
});
