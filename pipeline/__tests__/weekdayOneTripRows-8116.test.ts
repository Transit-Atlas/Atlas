/** CIV-8116: a trip written as an "every N minutes" row is one departure, so alone it never makes a weekday count (Coast RTA, Clemson). */
import { describe, expect, it } from 'vitest';
import { weekdayServiceDaysByRouteDir } from '../terminalReadings.js';

type Gtfs = Parameters<typeof weekdayServiceDaysByRouteDir>[0];
const active = new Map([['Monday', new Set(['wk'])], ['Tuesday', new Set(['wk'])]]) as unknown as Parameters<typeof weekdayServiceDaysByRouteDir>[2];
const days = (frequencies: string[][], starts = ['06:00:00']) => weekdayServiceDaysByRouteDir({
  trips: starts.map((_, i) => ({ trip_id: `t${i}`, route_id: 'r', service_id: 'wk', direction_id: '0' })),
  stopTimes: starts.flatMap((at, i) => [{ trip_id: `t${i}`, stop_id: 'a', stop_sequence: '1', arrival_time: at, departure_time: at },
    { trip_id: `t${i}`, stop_id: 'b', stop_sequence: '2', arrival_time: '06:40:00', departure_time: '06:40:00' }]),
  frequencies: frequencies.map(([trip_id, start_time, end_time, headway_secs]) => ({ trip_id, start_time, end_time, headway_secs })), calendar: [], calendarDates: [],
} as unknown as Gtfs, '20261214', active).get('r::0');

describe('weekdays a route really runs, with "every N minutes" rows', () => {
  it('a row that stands for one trip (its window is that trip\'s own run) is one departure, not two', () => {
    expect(days([['t0', '06:00:00', '06:40:00', '1800']])).toBe(0);
  });
  it('a row of several buses still makes its weekdays count', () => {
    expect(days([['t0', '06:00:00', '10:00:00', '1800']])).toBe(2);
  });
  it('the same row twice is its buses once', () => {
    expect(days([['t0', '06:00:00', '06:40:00', '2400'], ['t0', '06:00:00', '06:40:00', '2400']])).toBe(0);
  });
});
