import { describe, expect, it } from 'vitest';
import { weekdayRunDaysByRouteDir } from '../weekdayRunDays';

// CIV-6368: the dry run of the "Thu–Fri only" label named full-week routes as part-week. Each case below is one of them.
const cal = (service_id: string, days: string, start_date = '20260101', end_date = '20271231') => {
  const [monday, tuesday, wednesday, thursday, friday] = days.split('').map(c => (c === '1' ? '1' : '0'));
  return { service_id, monday, tuesday, wednesday, thursday, friday, saturday: '0', sunday: '0', start_date, end_date };
};
const trip = (route_id: string, service_id: string, trip_id = `${route_id}-${service_id}`) => ({ route_id, service_id, trip_id, direction_id: '0' });

describe('the weekdays a part-week route runs, read over the coming weeks (CIV-6368)', () => {
  it('a weekday with a single trip is a day it runs (CCTA 344: Mon–Fri, one Wednesday trip)', () => {
    const days = weekdayRunDaysByRouteDir({
      calendar: [cal('mtthf', '11011'), cal('wed', '00100')],
      calendarDates: [],
      trips: [trip('344', 'mtthf', 'a'), trip('344', 'mtthf', 'b'), trip('344', 'wed', 'c')],
    } as never, '20261214');
    expect(days.get('344::0')).toBeUndefined();
  });
  it('a holiday in the week read does not drop that day (Tue/Thu route, Christmas Thursday removed)', () => {
    const days = weekdayRunDaysByRouteDir({
      calendar: [cal('tt', '01010')],
      calendarDates: [{ service_id: 'tt', date: '20261224', exception_type: '2' }],
      trips: [trip('13', 'tt')],
    } as never, '20261221');
    expect(days.get('13::0')).toEqual(['Tuesday', 'Thursday']);
  });
  it('a route running only two weeks gets no label (TTC 400: Dec 21 to Jan 3)', () => {
    const days = weekdayRunDaysByRouteDir({
      calendar: [cal('hol', '10110', '20261221', '20270103')],
      calendarDates: [],
      trips: [trip('400', 'hol')],
    } as never, '20261214');
    expect(days.get('400::0')).toBeUndefined();
  });
  it('a semester\'s last week does not label a Mon–Fri route (Cata 33: Mon–Tue that week, Mon–Fri after)', () => {
    const days = weekdayRunDaysByRouteDir({
      calendar: [cal('fallend', '11000', '20261214', '20261218'), cal('spring', '11111', '20261221', '20270531')],
      calendarDates: [],
      trips: [trip('33', 'fallend'), trip('33', 'spring')],
    } as never, '20261214');
    expect(days.get('33::0')).toBeUndefined();
  });
  it('a Friday-only route reads Friday', () => {
    const days = weekdayRunDaysByRouteDir({ calendar: [cal('fri', '00001')], calendarDates: [], trips: [trip('2', 'fri')] } as never, '20261214');
    expect(days.get('2::0')).toEqual(['Friday']);
  });
});
