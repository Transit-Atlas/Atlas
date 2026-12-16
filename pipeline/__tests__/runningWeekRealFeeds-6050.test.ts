// CIV-6050: real calendars (December 2026, trips per service and route) that a review found read wrong.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ordinaryServiceByLine } from '../ordinaryService.js';
import { pickRiderWeek } from '../serviceDays.js';

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
type Feed = { region: string; calendar: [string, string, string, string][]; dates: [string, string, string][]; routes: Record<string, string>; counts: [string, string, number][] };
const feeds = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/running-week-6050.json'), 'utf8')) as Record<string, Feed>;

function read(slug: string, anchor: string) {
  const f = feeds[slug];
  const { week, unusual } = pickRiderWeek({
    calendar: f.calendar.map(([service_id, start_date, end_date, on]) => ({ service_id, start_date, end_date, ...Object.fromEntries(DAYS.map((d, i) => [d, on[i]])) })),
    calendarDates: f.dates.map(([service_id, date, exception_type]) => ({ service_id, date, exception_type })),
    trips: f.counts.flatMap(([service_id, route_id, n]) => Array.from({ length: n }, () => ({ service_id, route_id }))),
    anchor, runningWeek: true, region: f.region,
  } as never);
  const lines = (day: 'Monday' | 'Thursday' | 'Friday') => new Set(f.counts.filter(([s]) => week.services[day].includes(s)).map(([, r]) => f.routes[r]));
  return { week, unusual, lines };
}

describe('real calendars in the running week', () => {
  it('Lafayette, Indiana: its file ends December 31, so January 1 is left out and 51E, 52E and 53E stay out with the break', () => {
    const { week, lines } = read('citybus-lafayette', '20261228');
    expect(week.dates.Friday).toBeNull();
    for (const line of ['51E', '52E', '53E']) {
      expect(lines('Monday').has(line)).toBe(false);
      expect(lines('Friday').has(line)).toBe(false);
      expect(read('citybus-lafayette', '20261207').lines('Friday').has(line)).toBe(true);
    }
  });
  it('St-Lévis: Monday December 28 runs the break\'s own weekday, so it counts, and route 15 keeps three full weekdays', () => {
    const { week, lines } = read('stlevis', '20261228');
    expect(week.dates).toMatchObject({ Monday: '20261228', Wednesday: '20261230', Friday: null });
    expect(lines('Monday').has('15')).toBe(true);
    expect(lines('Thursday').has('15')).toBe(false);
  });
  for (const slug of ['ncsu-wolfline', 'juneau']) {
    it(`${slug}: the week of January 4 is still the break, and the week after is not`, () => {
      expect(read(slug, '20270104').unusual).toBe('break');
      expect(read(slug, '20270111').unusual).toBeNull();
    });
  }
});

describe('a week that is no break', () => {
  const cal = (service_id: string, start_date: string, end_date: string) =>
    ({ service_id, start_date, end_date, monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0' }) as never;
  const trips = (route_id: string, service_id: string, n: number) => Array.from({ length: n }, () => ({ route_id, service_id }));
  const unusual = (calendar: never[], all: ReturnType<typeof trips>, routes: { route_id: string; route_short_name: string }[]) =>
    pickRiderWeek({ calendar, calendarDates: [], trips: all, routes, anchor: '20270111', runningWeek: true, region: 'New Jersey' } as never).unusual;

  it('a route that only starts later (NJ Transit 316)', () => {
    expect(unusual([cal('wk', '20261101', '20270430'), cal('new', '20270125', '20270430')], [...trips('1', 'wk', 40), ...trips('316', 'new', 11)],
      [{ route_id: '1', route_short_name: '1' }, { route_id: '316', route_short_name: '316' }])).toBeNull();
  });
  it('a line that comes and goes, so History is never held back for months', () => {
    const on = ['20261130', '20261214', '20270104', '20270125', '20270208', '20270222'];
    const weeks = on.map((monday, i) => cal(`on${i}`, monday, String(+monday + 4)));
    expect(unusual([cal('wk', '20261101', '20270430'), ...weeks], [...trips('1', 'wk', 40), ...on.flatMap((_, i) => trips('D', `on${i}`, 14))],
      [{ route_id: '1', route_short_name: '1' }, { route_id: 'D', route_short_name: 'D' }])).toBeNull();
  });
  it('a line whose new timetable gives it a new route id (OC Transpo)', () => {
    expect(unusual([cal('a', '20261101', '20270117'), cal('b', '20270118', '20270430')], [...trips('1-354', 'a', 40), ...trips('1-355', 'b', 40)],
      [{ route_id: '1-354', route_short_name: '1' }, { route_id: '1-355', route_short_name: '1' }])).toBeNull();
  });
});

// Each day the file covers is read as it runs, so a timetable that changes inside the week is never swapped for an older one.
describe('a timetable that changes inside the week', () => {
  const cal = (service_id: string, start_date: string, end_date: string, on = '1111100') =>
    ({ service_id, start_date, end_date, ...Object.fromEntries(DAYS.map((d, i) => [d, on[i]])) });
  const on = (service_id: string, ...dates: string[]) => dates.map(date => ({ service_id, date, exception_type: '1' }));
  const off = (service_id: string, ...dates: string[]) => dates.map(date => ({ service_id, date, exception_type: '2' }));
  const trips = (route_id: string, service_id: string, n: number) => Array.from({ length: n }, () => ({ route_id, service_id }));
  const input = (region: string, calendar: object[], calendarDates: object[], all: ReturnType<typeof trips>) =>
    ({ calendar, calendarDates, trips: all, routes: [...new Set(all.map(t => t.route_id))].map(id => ({ route_id: id, route_short_name: id })), region });
  const weekOf = (feed: ReturnType<typeof input>, anchor: string) => pickRiderWeek({ ...feed, anchor, runningWeek: true } as never).week;

  it('Calgary: Saturday January 2 is read as it runs, not from December 19, before the network changed', () => {
    const feed = input('Alberta', [
      cal('old-wk', '20261130', '20261218'), cal('old-sa', '20261205', '20261219', '0000010'), cal('old-su', '20261206', '20261220', '0000001'),
      cal('new-cut', '20261221', '20261230'), cal('new-nye', '20261231', '20261231'), cal('new-wk', '20270104', '20270312'),
      cal('new-sa', '20270102', '20270313', '0000010'), cal('new-su', '20261225', '20270314', '0000001'),
    ], [...off('new-cut', '20261225'), ...on('new-su', '20261225', '20261226', '20270101')], [
      ...trips('14', 'old-wk', 140), ...trips('14', 'old-sa', 77), ...trips('14', 'old-su', 77),
      ...['new-cut', 'new-nye', 'new-wk'].flatMap(s => trips('30', s, 89)), ...['new-sa', 'new-su'].flatMap(s => trips('30', s, 86)),
    ]);
    const week = weekOf(feed, '20261228');
    expect(week.dates).toMatchObject({ Monday: '20261228', Friday: null, Saturday: '20270102', Sunday: '20270103' });
    expect(week.services.Saturday).toEqual(['new-sa']);
  });
  it('Whatcom: the break ends on Monday January 4, and Tuesday to Friday are read as the ordinary days they are', () => {
    const breakDays = ['20261214', '20261215', '20261216', '20261217', '20261218', '20261221', '20261222', '20261223', '20261224', '20261228', '20261229', '20261230', '20261231', '20270104'];
    const feed = input('Washington', [cal('full', '20260920', '20270206'), cal('sa', '20260920', '20270206', '0000010'), cal('su', '20260920', '20270206', '0000001')],
      [...off('full', ...breakDays, '20261225', '20270101'), ...on('break', ...breakDays)],
      [...trips('1', 'full', 60), ...trips('97', 'full', 34), ...trips('1', 'break', 60), ...trips('1', 'sa', 40), ...trips('1', 'su', 30)]);
    const week = weekOf(feed, '20270104');
    expect(week.dates).toMatchObject({ Monday: '20270104', Tuesday: '20270105', Wednesday: '20270106', Thursday: '20270107', Friday: '20270108' });
    expect(week.services).toMatchObject({ Monday: ['break'], Tuesday: ['full'], Wednesday: ['full'], Thursday: ['full'] });
  });
  it('a change on a Thursday mixes no day: each has one timetable, and no line counts the two together', () => {
    const feed = input('Ontario', [cal('old', '20261101', '20270120'), cal('new', '20270121', '20270430')], [],
      [...trips('5', 'old', 40), ...trips('14', 'old', 30), ...trips('5', 'new', 44), ...trips('30', 'new', 30)]);
    const week = weekOf(feed, '20270118');
    expect(Object.values(week.services).slice(0, 5)).toEqual([['old'], ['old'], ['old'], ['new'], ['new']]);
    const now = ordinaryServiceByLine({ ...feed, weekDates: DAYS.map((_, i) => `202701${18 + i}`) } as never);
    expect(now['5'].now).toEqual([44, 0, 0]);
    expect(weekOf(feed, '20270125').services.Monday).toEqual(['new']);
  });
});
