import { describe, expect, it } from 'vitest';
import { getActiveServiceIds } from '../activeServiceIds.js';
import { synthesizeCalendarFromDates } from '../parseGtfs.js';
import { weekdayServiceDaysByRouteDir } from '../terminalReadings.js';
import type { GtfsCalendar, GtfsCalendarDate } from '../../types/gtfs.js';

// CIV-6718 (Atlas-Internal#2008): day counts across the November 1, 2026 clock change came out an hour long, so a date exactly at
// a limit fell outside it. Simulated calendars.
const added = (service_id: string, date: string): GtfsCalendarDate => ({ service_id, date, exception_type: '1' });
const cal = (service_id: string, days: string[], start_date: string, end_date: string): GtfsCalendar => {
  const on = (d: string) => (days.includes(d) ? '1' : '0');
  return { service_id, monday: on('mo'), tuesday: on('tu'), wednesday: on('we'), thursday: on('th'), friday: on('fr'), saturday: on('sa'), sunday: on('su'), start_date, end_date };
};

describe('day counts across the November clock change (CIV-6718)', () => {
  it('a calendar_dates day exactly 90 days from the reference date counts, 91 does not', () => {
    expect([...getActiveServiceIds([], [added('x', '20260922')], 'Tuesday', '20261221')]).toEqual(['x']);
    expect([...getActiveServiceIds([], [added('x', '20260921')], 'Monday', '20261221')]).toEqual([]);
  });

  it('a one-day calendar.txt service exactly 90 days away counts', () => {
    expect([...getActiveServiceIds([cal('x', ['tu'], '20260922', '20260922')], [], 'Tuesday', '20261221')]).toEqual(['x']);
  });

  it('a weekday on 2 of exactly 10 weeks meets the 20% test', () => {
    const saturdays = ['20261010', '20261017', '20261024', '20261031', '20261107', '20261114', '20261121', '20261128', '20261205', '20261212'];
    const [row] = synthesizeCalendarFromDates(['20261005', '20261214', ...saturdays].map(d => added('s', d)));
    expect([row.monday, row.saturday, row.tuesday]).toEqual(['1', '1', '0']);
  });

  it('an added date exactly 6 weeks away counts toward the weekdays a route runs', () => {
    const days = weekdayServiceDaysByRouteDir({
      trips: ['1', '2'].map(trip_id => ({ trip_id, route_id: 'R', direction_id: '0', service_id: 's' })) as never,
      frequencies: [], calendar: [cal('s', ['tu'], '20260901', '20270630')],
      calendarDates: ['20261026', '20261102', '20261109'].map(d => added('s', d)),
    }, '20261207', new Map([['Tuesday', new Set(['s'])]]));
    expect([...days.values()]).toEqual([2]);
  });
});
