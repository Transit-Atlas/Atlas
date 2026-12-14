// CIV-5563: WSF lists its central routes only about 2 weeks ahead, so the week the vote picks (Jan 11-17, 2027) has none of them.
// The fixture is Strategy's saved feed (2026-12-14) cut down to what the picker reads: calendar.txt as is, routes, and the trips
// per service and route (service-route-trips.csv, trips.txt's counts), so every trip count the vote compares is the real one.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pickRiderWeek } from '../serviceDays.js';
import { routesLeftOutOfPick } from '../service-days/anchorWeek.js';

const dir = new URL('./fixtures/wsf-5563/', import.meta.url);
const parse = (line: string) => { const out: string[] = []; let cur = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
const csv = (f: string): Array<Record<string, string>> => {
  const [h, ...rows] = readFileSync(new URL(f, dir), 'utf8').trim().split(/\r?\n/);
  const keys = parse(h);
  return rows.map(r => Object.fromEntries(parse(r).map((v, i) => [keys[i], v])));
};
const calendar = csv('calendar.txt') as never;
const routes = csv('routes.csv');
const trips = csv('service-route-trips.csv').flatMap(r => Array.from({ length: Number(r.trips) }, () => ({ service_id: r.service_id, route_id: r.route_id })));
const ANCHOR = '20261214';
const idsIn = (w: ReturnType<typeof pickRiderWeek>) => new Set(w.calendar.map(c => c.service_id));
const routesOf = (w: ReturnType<typeof pickRiderWeek>) => { const ids = idsIn(w); return new Set(trips.filter(t => ids.has(t.service_id)).map(t => t.route_id)); };
const input = { calendar, calendarDates: [], trips, routes, anchor: ANCHOR, fileDate: null };
/** The central Sound routes (both directions) Strategy found missing from live Atlas. */
const CENTRAL = ['128', '812', '37', '73', '47', '74', '145', '514', '1621', '2116', '209', '920', '922', '229'];

describe('WSF week pick (CIV-5563)', () => {
  it('without the flag the pick is unchanged: Jan 11 2027, none of the central routes', () => {
    const w = pickRiderWeek(input);
    expect(w.week.weekStart).toBe('20270111');
    expect(w.anchorWeekRead).toBeUndefined();
    const routesRead = routesOf(w);
    for (const r of CENTRAL) expect(routesRead.has(r), r).toBe(false);
  });

  it('with the flag it reads the week of Dec 14 and keeps every route that runs that week', () => {
    const w = pickRiderWeek({ ...input, anchorWeekWhenRoutesDrop: true });
    expect(w.week.weekStart).toBe('20261214');
    expect(w.referenceDate).toBe('20261216');
    expect(w.anchor).toBe(ANCHOR);
    const routesRead = routesOf(w);
    for (const r of CENTRAL) expect(routesRead.has(r), r).toBe(true);
    expect(w.anchorWeekRead?.length).toBeGreaterThanOrEqual(CENTRAL.length);
    const anchorWeekIds = new Set(w.calendar.map(c => c.service_id));
    expect(anchorWeekIds.size).toBeGreaterThan(0);
  });
});

describe('routesLeftOutOfPick', () => {
  it('lists routes in the anchor week that the picked week lacks, sorted', () => {
    expect(routesLeftOutOfPick(new Set(['a', 'c']), new Set(['c', 'b', 'a', 'd']))).toEqual(['b', 'd']);
    expect(routesLeftOutOfPick(new Set(['a', 'b']), new Set(['a']))).toEqual([]);
  });
});

describe('the flag changes nothing when the picked week already has every route of the anchor week', () => {
  it('a steady two-route weekday feed reads the same week with the flag on', () => {
    const cal = [{ service_id: 'wk', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20261101', end_date: '20270228' }] as never;
    const t = [{ service_id: 'wk', route_id: 'A' }, { service_id: 'wk', route_id: 'B' }];
    const base = { calendar: cal, calendarDates: [], trips: t, anchor: '20261214', fileDate: null };
    const off = pickRiderWeek(base);
    const on = pickRiderWeek({ ...base, anchorWeekWhenRoutesDrop: true });
    expect(on.week).toEqual(off.week);
    expect(on.calendar).toEqual(off.calendar);
    expect(on.anchorWeekRead).toBeUndefined();
  });
});
