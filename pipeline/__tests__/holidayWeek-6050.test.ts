// CIV-6050 (#1871): the week read is never a public holiday, and break days don't win because ordinary weeks differ by a trip.
import { describe, expect, it } from 'vitest';
import { buildServiceDayTable, pickServiceWeek } from '../serviceDays.js';
import { weekBeforeBreak } from '../service-days/schoolBreak.js';
import type { GtfsCalendarDate } from '../../types/gtfs.js';

const on = (service_id: string, ...dates: string[]): GtfsCalendarDate[] => dates.map(date => ({ service_id, date, exception_type: '1' }));
const trips = (service_id: string, byRoute: Record<string, number>) =>
  Object.entries(byRoute).flatMap(([route_id, n]) => Array.from({ length: n }, () => ({ service_id, route_id })));
const pick = (calendarDates: GtfsCalendarDate[], allTrips: ReturnType<typeof trips>, anchor: string) =>
  pickServiceWeek(buildServiceDayTable({ calendar: [], calendarDates, trips: allTrips, anchor }));

describe('public holidays (CIV-6050)', () => {
  it('never reads a holiday Friday, though two of the period\'s three Fridays are holidays (Metro-North)', () => {
    const dates = [...on('term', '20261211', '20261218'), ...on('holiday', '20261225', '20270101')];
    const week = pick(dates, [...trips('term', { a: 40, b: 20 }), ...trips('holiday', { a: 20, b: 10 })], '20261221');
    expect(week.dates.Friday).toBe('20261218');
  });

  it('reads a holiday when the feed has no other date of that day', () => {
    const week = pick(on('holiday', '20261225', '20270101'), trips('holiday', { a: 20 }), '20261221');
    expect(['20261225', '20270101']).toContain(week.dates.Friday);
  });
});

describe('break weeks (CIV-6050)', () => {
  // Spokane's Wednesdays: three identical break days against four ordinary ones that differ by a trip or two.
  const dates = [
    ...on('break', '20261125', '20261223', '20261230'), ...on('term1', '20261202', '20270106'),
    ...on('term2', '20261209'), ...on('term3', '20261216'),
  ];
  const all = [
    ...trips('break', { 66: 24, 9: 125, 4: 123 }), ...trips('term1', { 66: 46, 9: 126, 4: 125 }),
    ...trips('term2', { 66: 46, 9: 125, 4: 125 }), ...trips('term3', { 66: 46, 9: 126, 4: 124 }),
  ];
  it.each(['20261201', '20261215', '20261221', '20261228'])('reads an ordinary Wednesday from %s', anchor => {
    expect(['20261202', '20261209', '20261216', '20270106']).toContain(pick(dates, all, anchor).dates.Wednesday);
  });

  it('still reads break service where the break is its own timetable of several weeks (NC State)', () => {
    const term = ['20261111', '20261118', '20261202', '20261209'];
    const brk = ['20261216', '20261223', '20261230', '20270106', '20270113'];
    const week = pick([...on('term1', ...term), ...on('break', ...brk)], all, '20261222');
    expect(week.services.Wednesday).toEqual(['break']);
  });
});

describe('a school break with its own timetable (CIV-6050)', () => {
  const weeks = (from: string, n: number) => Array.from({ length: n * 7 }, (_, i) => new Date(Date.UTC(+from.slice(0, 4), +from.slice(4, 6) - 1, +from.slice(6)) + i * 86400000))
    .filter(d => d.getUTCDay() % 6 !== 0).map(d => d.toISOString().slice(0, 10).replace(/-/g, ''));
  const allTrips = [...trips('term', { a: 60, b: 40 }), ...trips('break', { a: 30, b: 20 })];
  const before = (calendarDates: GtfsCalendarDate[], anchor: string) => {
    const input = { calendar: [], calendarDates, trips: allTrips, anchor };
    return weekBeforeBreak(input, pickServiceWeek(buildServiceDayTable(input)));
  };

  it('finds the last normal week before it', () => {
    const dates = [...on('term', ...weeks('20261109', 5)), ...on('break', ...weeks('20261214', 4)), ...on('term', ...weeks('20270111', 6))];
    expect(before(dates, '20261222')).toBe('20261211');
  });

  it('leaves a feed that starts during the break, a timetable that is cut for good, and an ordinary week alone', () => {
    expect(before([...on('break', ...weeks('20261214', 4)), ...on('term', ...weeks('20270111', 6))], '20261222')).toBeNull();
    expect(before([...on('term', ...weeks('20261109', 5)), ...on('break', ...weeks('20261214', 10))], '20261222')).toBeNull();
    expect(before(on('term', ...weeks('20261109', 14)), '20261222')).toBeNull();
  });
});
