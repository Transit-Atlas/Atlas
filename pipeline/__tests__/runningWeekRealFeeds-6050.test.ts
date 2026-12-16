// CIV-6050: four real calendars (December 2026, trips per service and route) that a review found read wrong.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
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
