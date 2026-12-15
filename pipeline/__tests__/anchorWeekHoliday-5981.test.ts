// CIV-5981 (Transit-Atlas/Atlas-Internal#1858): an anchor week read as it is (anchorWeekWhenRoutesDrop: PVTA, WSF) skips a
// near-empty holiday weekday the way the voted path does. PVTA's Dec 23 run reads Dec 21-27, whose Friday is Christmas
// Day (96 trips against 1870-2398 on the other weekdays). Fixture: PVTA's feed archived 2026-12-15 (CIV-5959).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pickRiderWeek } from '../serviceDays.js';
import { buildServiceDayTable } from '../service-days/table.js';
import { anchorWeekOf, skipAnchorWeekHolidays } from '../service-days/anchorWeek.js';

const dir = new URL('./fixtures/pvta-5959/', import.meta.url);
const csv = (f: string): Array<Record<string, string>> => {
  const [h, ...rows] = readFileSync(new URL(f, dir), 'utf8').trim().split(/\r?\n/);
  const keys = h.split(',');
  return rows.map(r => Object.fromEntries(r.split(',').map((v, i) => [keys[i], v])));
};
const calendar = csv('calendar.txt') as never;
const calendarDates = csv('calendar_dates.txt') as never;
const trips = csv('service-route-trips.csv').flatMap(r => Array.from({ length: Number(r.trips) }, () => ({ service_id: r.service_id, route_id: r.route_id })));
const pvta = (anchor: string, flag = true) => pickRiderWeek({ calendar, calendarDates, trips, anchor, fileDate: null, anchorWeekWhenRoutesDrop: flag });

describe('PVTA anchor week with Christmas (CIV-5981)', () => {
  it('the Dec 23 run reads Friday Dec 18 for Christmas Day and keeps every other day of Dec 21-27', () => {
    const w = pvta('20261223');
    expect(w.anchorWeekRead).toBeDefined();
    expect(w.week.dates).toEqual({
      Monday: '20261221', Tuesday: '20261222', Wednesday: '20261223', Thursday: '20261224',
      Friday: '20261218', Saturday: '20261226', Sunday: '20261227',
    });
    expect(w.week.substituted).toEqual(['Friday']);
    expect(w.week.skipped.filter(s => s.reason === 'holiday').map(s => s.date)).toEqual(['20261225']);
  });

  it('Christmas Eve (1870 trips, a lighter but regular day) is read as it is', () => {
    expect(pvta('20261223').week.dates.Thursday).toBe('20261224');
  });

  it('a week with no holiday is unchanged (Dec 16 run reads Dec 14-20 as it is)', () => {
    const w = pvta('20261216');
    expect(w.week.weekStart).toBe('20261214');
    expect(w.week.substituted).toEqual([]);
    expect(w.week.skipped.some(s => s.reason === 'holiday')).toBe(false);
  });

  it('without the flag the voted week is untouched', () => {
    const w = pvta('20261223', false);
    expect(w.anchorWeekRead).toBeUndefined();
    expect(w.week.skipped.some(s => s.reason === 'holiday')).toBe(false);
  });
});

describe('skipAnchorWeekHolidays keeps legitimate light days', () => {
  const row = (service_id: string, days: string, start: string, end: string) => {
    const [monday, tuesday, wednesday, thursday, friday, saturday, sunday] = days.split('');
    return { service_id, monday, tuesday, wednesday, thursday, friday, saturday, sunday, start_date: start, end_date: end };
  };
  const tripsFor = (service_id: string, n: number) => Array.from({ length: n }, () => ({ service_id, route_id: 'A' }));
  const read = (cal: unknown[], t: Array<{ service_id: string; route_id: string }>, cd: unknown[] = []) => {
    const table = buildServiceDayTable({ calendar: cal as never, calendarDates: cd as never, trips: t, anchor: '20261216' });
    const week = anchorWeekOf(table)!;
    return { week, out: skipAnchorWeekHolidays(week, table) };
  };

  it('a usual light Friday (40 trips every week against 100 Mon-Thu) is not a holiday', () => {
    const { week, out } = read([row('wk', '1111000', '20261101', '20270228'), row('fr', '0000100', '20261101', '20270228')], [...tripsFor('wk', 100), ...tripsFor('fr', 40)]);
    expect(out).toBe(week);
  });

  it('a break week where every weekday drops together is read as it is', () => {
    const cal = [row('term', '1111100', '20261101', '20261213'), row('break', '1111100', '20261214', '20261220'), row('term2', '1111100', '20261221', '20270228')];
    const { week, out } = read(cal, [...tripsFor('term', 100), ...tripsFor('break', 30), ...tripsFor('term2', 100)]);
    expect(out).toBe(week);
  });

  it('a one-day holiday removal on Friday Dec 18 reads Friday Dec 25 (the later of the two nearest Fridays)', () => {
    const cal = [row('wk', '1111100', '20261101', '20270228'), row('min', '0000100', '20261101', '20270228')];
    const cd = [{ service_id: 'wk', date: '20261218', exception_type: '2' }];
    const { out } = read(cal, [...tripsFor('wk', 100), ...tripsFor('min', 5)], cd);
    expect(out.dates.Friday).toBe('20261225');
    expect(out.substituted).toEqual(['Friday']);
  });
});
