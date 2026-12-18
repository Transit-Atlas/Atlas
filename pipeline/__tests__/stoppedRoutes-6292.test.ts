// CIV-6292: the routes out for a break and the first day each runs again. Invented calendars; the break is December 21 to January 3.
import { describe, expect, it } from 'vitest';
import { stoppedRoutes } from '../stoppedRoutes.js';
import { temporaryServiceByLine } from '../temporaryService.js';

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
const WEEKDAYS = '1111100';
type Service = [id: string, route: string, from: string, to: string, days: string];

function stopped(services: Service[], dates: [service_id: string, date: string, exception_type: string][] = [], routes: Record<string, string> = {}) {
  const ids = [...new Set(services.map(s => s[1]))];
  const input = {
    calendar: services.map(([service_id, , start_date, end_date, on]) => ({ service_id, start_date, end_date, ...Object.fromEntries(DAYS.map((d, i) => [d, on[i]])) })),
    calendarDates: dates.map(([service_id, date, exception_type]) => ({ service_id, date, exception_type })),
    trips: services.flatMap(([service_id, route_id]) => Array.from({ length: 20 }, (_, i) => ({ trip_id: `${service_id}-${i}`, service_id, route_id }))),
    routes: ids.map(id => ({ route_id: id, route_short_name: routes[id] ?? id, route_long_name: `${id} Street`, route_type: '3' })),
    weekDates: ['20261221', '20261222', '20261223', '20261224', null, '20261226', '20261227'],
    region: 'Washington',
  } as never as Parameters<typeof stoppedRoutes>[1];
  const stopTimes = input.trips.flatMap(t => [{ trip_id: t.trip_id, stop_id: 'a' }, { trip_id: t.trip_id, stop_id: 'b' }]);
  const stops = [{ stop_id: 'a', stop_lat: '47.6', stop_lon: '-117.4' }, { stop_id: 'b', stop_lat: '47.7', stop_lon: '-117.5' }];
  return stoppedRoutes(temporaryServiceByLine(input), input, stopTimes as never, stops as never);
}
const all: Service = ['all', 'all', '20261101', '20270801', '1111111'];

describe('routes out for a break (CIV-6292)', () => {
  it('a school route is back on January 4, at the centre of its stops; the running one is not listed', () => {
    expect(stopped([all, ['s1', 'school', '20261101', '20261220', WEEKDAYS], ['s2', 'school', '20270104', '20270801', WEEKDAYS]])).toEqual([
      { routeId: 'school', shortName: 'school', longName: 'school Street', routeType: 3, lat: 47.65, lon: -117.45, backOn: '2027-01-04' },
    ]);
  });
  it('the date is a day it runs: past a public holiday, and past the weekdays it skips', () => {
    // Back from January 18, Martin Luther King Jr. Day, when it doesn't run.
    const holiday = stopped([all, ['s1', 'school', '20261101', '20261220', WEEKDAYS], ['s2', 'school', '20270118', '20270801', WEEKDAYS]], [['s2', '20270118', '2']]);
    for (const r of holiday) expect(r.backOn).toBe('2027-01-19');
    expect(stopped([all, ['s1', 'r', '20261101', '20261220', '0101000'], ['s2', 'r', '20270104', '20270801', '0101000']]).map(r => r.backOn)).toEqual(['2027-01-05']);
  });
  it('says nothing for a route out until summer, gone for good, or back for one day only', () => {
    expect(stopped([all, ['s1', 'r', '20261101', '20261220', WEEKDAYS], ['s2', 'r', '20270621', '20270801', WEEKDAYS]])).toEqual([]);
    expect(stopped([all, ['s1', 'r', '20261101', '20261220', WEEKDAYS]])).toEqual([]);
    expect(stopped([all, ['s1', 'r', '20261101', '20261220', WEEKDAYS], ['s2', 'r', '20270104', '20270104', WEEKDAYS]])).toEqual([]);
  });
  it('says nothing where it still runs this weekend, or on a day before it is back for good', () => {
    const school: Service[] = [all, ['s1', 'school', '20261101', '20261220', WEEKDAYS], ['s2', 'school', '20270104', '20270801', WEEKDAYS]];
    expect(stopped([...school, ['sat', 'school', '20261101', '20270801', '0000010']])).toEqual([]);
    expect(stopped([...school, ['one', 'school', '20261229', '20261229', WEEKDAYS]])).toEqual([]);
  });
});
