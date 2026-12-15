// CIV-5959 (Transit-Atlas/Atlas-Internal#1856): PVTA publishes each UMass and Five College week as its own short calendar
// (finals to Dec 22-23, winter break after), so no day repeats a pattern long enough to vote on and the Dec 16 run's voted
// week is Jan 4-10, 2027: lines 34, 35, 38, 39E (939) and B43E (943) run the week of Dec 14 but not then, and the release
// gate refused PVTA on line-lost. The fixture is the feed archived 2026-12-15 (gtfs/archive/pvta/20270306-e207893f5471047f.zip)
// cut down to what the picker reads: calendar.txt and calendar_dates.txt as is, and trips per service and route.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pickRiderWeek } from '../serviceDays.js';

const dir = new URL('./fixtures/pvta-5959/', import.meta.url);
const csv = (f: string): Array<Record<string, string>> => {
  const [h, ...rows] = readFileSync(new URL(f, dir), 'utf8').trim().split(/\r?\n/);
  const keys = h.split(',');
  return rows.map(r => Object.fromEntries(r.split(',').map((v, i) => [keys[i], v])));
};
const calendar = csv('calendar.txt') as never;
const calendarDates = csv('calendar_dates.txt') as never;
const trips = csv('service-route-trips.csv').flatMap(r => Array.from({ length: Number(r.trips) }, () => ({ service_id: r.service_id, route_id: r.route_id })));
const allRoutes = new Set(trips.map(t => t.route_id));
/** The run of Dec 15 reads from Dec 16 (serviceAnchor: run date + 1). */
const ANCHOR = '20261216';
const input = { calendar, calendarDates, trips, anchor: ANCHOR, fileDate: null };
const routesOf = (w: ReturnType<typeof pickRiderWeek>) => {
  const ids = new Set(w.calendar.map(c => c.service_id));
  return new Set(trips.filter(t => ids.has(t.service_id)).map(t => t.route_id));
};
/** Lines that run the week of Dec 14 and were dropped by the voted week (34, 35, 38, 39E, B43E). */
const DROPPED = ['34', '35', '38', '939', '943'];
const config = JSON.parse(readFileSync(new URL('../../config/agencies/pvta.json', import.meta.url), 'utf8')) as { anchorWeekWhenRoutesDrop?: boolean };

describe('PVTA week pick (CIV-5959)', () => {
  it('without the flag the vote reads Jan 4 2027 and leaves out lines that run this week', () => {
    const w = pickRiderWeek(input);
    expect(w.week.weekStart).toBe('20270104');
    expect(w.anchorWeekLeftOut).toEqual(DROPPED);
    const read = routesOf(w);
    for (const r of DROPPED) expect(read.has(r), r).toBe(false);
  });

  it('PVTA config turns on the anchor-week read', () => {
    expect(config.anchorWeekWhenRoutesDrop).toBe(true);
  });

  it('with the flag it reads the week of Dec 14 and keeps every line that runs that week', () => {
    const w = pickRiderWeek({ ...input, anchorWeekWhenRoutesDrop: true });
    expect(w.week.weekStart).toBe('20261214');
    expect(w.week.dates.Monday).toBe('20261214');
    expect(w.week.dates.Sunday).toBe('20261220');
    expect(w.anchorWeekRead).toEqual(DROPPED);
    expect(w.anchorWeekLeftOut).toEqual([]);
    const read = routesOf(w);
    for (const r of DROPPED) expect(read.has(r), r).toBe(true);
    // Every PVTA line with trips that week is read; 938 starts only on Dec 23 (UM2612 winter calendars), so it stays out.
    expect([...allRoutes].filter(r => !read.has(r))).toEqual(['938']);
  });

  it('when the vote already has every line of the anchor week, the flag changes nothing (Jan 5 run: winter break)', () => {
    const base = { ...input, anchor: '20270105' };
    const off = pickRiderWeek(base);
    const on = pickRiderWeek({ ...base, anchorWeekWhenRoutesDrop: true });
    expect(off.anchorWeekLeftOut).toEqual([]);
    expect(on.week).toEqual(off.week);
    expect(on.calendar).toEqual(off.calendar);
    expect(on.anchorWeekRead).toBeUndefined();
  });
});
