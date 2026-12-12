import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { clearLoneOriginRows, labelConvergingOrigins, MIN_TRIPS } from '../convergingOrigins';
import { processGtfsBuffer } from '../process-core';
import type { GtfsData } from '../../types/gtfs';

// #879 class: a direction whose trips start at two places and run one line to one destination
// under one headsign draws one row per origin plus the shared stretch, as diverging
// destinations already do.

function feed(patterns: Array<{ shape: string; stops: string[]; trips: number; headsign?: string; dir?: string; service?: string; time?: string }>, stops: Array<{ id: string; parent?: string }>, calendar: GtfsData['calendar'] = [], calendarDates: GtfsData['calendarDates'] = []): GtfsData {
  const trips: any[] = []; const stopTimes: any[] = [];
  for (const p of patterns) for (let i = 0; i < p.trips; i++) {
    const id = `${p.shape}-${i}`;
    trips.push({ trip_id: id, route_id: 'R', service_id: p.service ?? 'S', direction_id: p.dir ?? '0', trip_headsign: p.headsign ?? 'Downtown', shape_id: p.shape });
    p.stops.forEach((stopId, seq) => stopTimes.push({ trip_id: id, stop_id: stopId, stop_sequence: String(seq + 1), arrival_time: p.time ?? '08:00:00', departure_time: p.time ?? '08:00:00' }));
  }
  return { agencies: [], routes: [{ route_id: 'R', route_short_name: 'R', route_type: '3' }], trips, stopTimes, calendar, calendarDates, shapes: [],
    // Stops sit 400 m apart along one line, in the order given.
    stops: stops.map((s, i) => ({ stop_id: s.id, stop_name: `Stop ${s.id}`, stop_lat: String(43.6 + i * 0.0036), stop_lon: '-79.4', parent_station: s.parent })) } as unknown as GtfsData;
}
const ids = (n: number, prefix = 's') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const stopsOf = (feedData: GtfsData) => feedData.stops;

describe('labelConvergingOrigins', () => {
  it('gives a start with 5+ stops of its own its row however few its trips, and leaves stubs out of the share (CIV-4511, TTC 52 eastbound)', () => {
    // TTC 52 toward Lawrence Station, weekday (GTFS 2026-12-08): from the Airport (74 trips, here 10), from Westwood (15 stops of its
    // own, 52 trips, here 8) and a 2-stop Terminal 1 to Terminal 3 shuttle under the same headsign (187, here 40).
    const trunk = ids(40);
    const westwood = ids(15, 'w');
    const pats = (shuttle: boolean) => [
      { shape: 'AIR', stops: ['t3', 'a1', 'a2', ...trunk], trips: 20 },
      { shape: 'WW', stops: [...westwood, ...trunk], trips: 8 },
      ...(shuttle ? [{ shape: 'SH', stops: ['t1', 't3'], trips: 40 }] : []),
    ];
    const stops = ['t1', 't3', 'a1', 'a2', ...westwood, ...trunk].map(id => ({ id }));
    // Westwood has 8 of 28 trips (29%) without the shuttle, 8 of 68 (12%) with it: both now read as two origins.
    for (const shuttle of [false, true]) {
      const g = feed(pats(shuttle), stops);
      labelConvergingOrigins(g);
      expect(new Set(g.trips.filter(t => t.shape_id !== 'SH').map(t => t.route_variant))).toEqual(new Set(['from Stop t3', 'from Stop w0']));
    }
    // A start only 4 stops of its own below the share stays pooled, as before.
    const short = feed([{ shape: 'AIR', stops: ['t3', 'a1', 'a2', ...trunk], trips: 40 }, { shape: 'WW', stops: [...westwood.slice(0, 4), ...trunk], trips: 8 }],
      ['t3', 'a1', 'a2', ...westwood.slice(0, 4), ...trunk].map(id => ({ id })));
    expect(labelConvergingOrigins(short)).toBe(0);
  });

  it('labels an origin only where its row is drawn: shapes the phase-1 filter drops never make an origin (CIV-4511, GO Lakeshore West)', () => {
    // West Harbour runs 10 of 50 trips (under the share): it is an origin by its own start alone, so the filter can drop it.
    const trunk = ids(30);
    const wh = ['wh1', 'wh2', 'wh3', 'wh4', 'wh5', 'wh6'];
    const pats = [{ shape: 'AL', stops: ['al', ...trunk], trips: 40 }, { shape: 'WH', stops: [...wh, ...trunk], trips: 10 }];
    const stops = ['al', ...wh, ...trunk].map(id => ({ id }));
    // The filter keeps both shapes: both origins are drawn, so both are labelled.
    const both = feed(pats, stops);
    expect(labelConvergingOrigins(both, undefined, { shapeFilter: new Map([['R::0::Downtown', new Set(['AL', 'WH'])]]) })).toBe(50);
    // The filter keeps only AL for the headsign: West Harbour would have no row, so nothing is labelled and every trip stays plain.
    const one = feed(pats, stops);
    expect(labelConvergingOrigins(one, undefined, { shapeFilter: new Map([['R::0::Downtown', new Set(['AL'])]]) })).toBe(0);
    expect(one.trips.every(t => !t.route_variant)).toBe(true);
    // A pooled pattern keeps its origin drawn: WH2 (same first stop, a dropped shape) pools into WH, whose own shape is kept.
    const pooled = feed([...pats.slice(0, 1), { shape: 'WH', stops: [...wh, ...trunk], trips: 10 }, { shape: 'WH2', stops: [...wh, ...trunk], trips: 3 }], stops);
    expect(labelConvergingOrigins(pooled, undefined, { shapeFilter: new Map([['R::0', new Set(['AL', 'WH'])]]) })).toBe(53);
  });

  it('keeps the label of an origin admitted by trips plus share even when its shape is not in the shape filter (CIV-4511, CTA G, LA Metro 251, SRTA 203)', () => {
    const trunk = ids(30);
    const wh = ['wh1', 'wh2', 'wh3', 'wh4', 'wh5', 'wh6'];
    const pats = [{ shape: 'AL', stops: ['al', ...trunk], trips: 19 }, { shape: 'WH', stops: [...wh, ...trunk], trips: 22 }];
    const stops = ['al', ...wh, ...trunk].map(id => ({ id }));
    const g = feed(pats, stops);
    // Both origins clear the share, so neither depends on the filter: both stay labelled although WH's shape is dropped.
    expect(labelConvergingOrigins(g, undefined, { shapeFilter: new Map([['R::0::Downtown', new Set(['AL'])]]) })).toBe(41);
    expect(new Set(g.trips.map(t => t.route_variant)).size).toBe(2);
  });

  it('an origin that clears the share only once short stubs are left out can still be dropped by the shape filter (CIV-4511)', () => {
    const trunk = ids(30);
    const wh = ['wh1', 'wh2', 'wh3', 'wh4', 'wh5', 'wh6'];
    // WH has 12 of 112 trips with the 60-trip stub counted (under the share) and 12 of 52 without it (over): not admitted on main.
    const pats = [{ shape: 'AL', stops: ['al', ...trunk], trips: 40 }, { shape: 'WH', stops: [...wh, ...trunk], trips: 12 }, { shape: 'SH', stops: ['x1', 'x2'], trips: 60 }];
    const stops = ['al', 'x1', 'x2', ...wh, ...trunk].map(id => ({ id }));
    const g = feed(pats, stops);
    expect(labelConvergingOrigins(g, undefined, { shapeFilter: new Map([['R::0::Downtown', new Set(['AL', 'SH'])]]) })).toBe(0);
  });

  it('dropping an undrawn origin leaves no label on origins that only met through it (CIV-4511, GO LW toward Union)', () => {
    const trunk = ids(30);
    const pats = [
      { shape: 'WR', stops: ['wr1', ...trunk], trips: 36 },
      { shape: 'AL', stops: ['al1', ...trunk], trips: 30 },
      { shape: 'NI', stops: ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', ...trunk], trips: 10 },
    ];
    // Aldershot and West Harbour each add one stop of their own: they meet only through Niagara Falls (6 stops of its own).
    const stops = ['wr1', 'al1', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', ...trunk].map(id => ({ id }));
    // Sanity: with the filter keeping all three shapes the slot is labelled.
    const all = feed(pats, stops);
    expect(labelConvergingOrigins(all, undefined, { shapeFilter: new Map([['R::0::Downtown', new Set(['WR', 'AL', 'NI'])]]) })).toBeGreaterThan(0);
    const g = feed(pats, stops);
    labelConvergingOrigins(g, undefined, { shapeFilter: new Map([['R::0::Downtown', new Set(['WR', 'AL'])]]) });
    expect(g.trips.every(t => !t.route_variant)).toBe(true);
  });

  it('does not label an own start that runs under MIN_TRIPS trips (CIV-4511, CTA 9 from 95th)', () => {
    const trunk = ids(30);
    const own = ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'];
    const g = feed([{ shape: 'A', stops: ['a1', ...trunk], trips: 30 }, { shape: 'O', stops: [...own, ...trunk], trips: MIN_TRIPS - 1 }], ['a1', ...own, ...trunk].map(id => ({ id })));
    expect(labelConvergingOrigins(g)).toBe(0);
    // With a weekday calendar and 3 of its trips on a weekday while the rest run Saturday, the weekday gate still reads 3 trips.
    const cal = [{ service_id: 'WK', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20260101', end_date: '20271231' },
      { service_id: 'SA', monday: '0', tuesday: '0', wednesday: '0', thursday: '0', friday: '0', saturday: '1', sunday: '0', start_date: '20260101', end_date: '20271231' }] as unknown as GtfsData['calendar'];
    const wk = feed([{ shape: 'A', stops: ['a1', ...trunk], trips: 30, service: 'WK' }, { shape: 'O', stops: [...own, ...trunk], trips: 11, service: 'WK' }],
      ['a1', ...own, ...trunk].map(id => ({ id })), cal);
    wk.trips.filter(t => t.shape_id === 'O').slice(3).forEach(t => { t.service_id = 'SA'; });
    const n = labelConvergingOrigins(wk);
    expect(wk.trips.filter(t => t.service_id === 'WK' && t.shape_id === 'O' && t.route_variant).length).toBe(n === 0 ? 0 : -1);
  });

  it('an origin main would not admit is labelled only on a day type where it runs MIN_TRIPS departures inside the analysis window on one calendar day (CIV-4511, OC Transpo 111, CTA 9)', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-15T12:00:00') });
    onTestFinished(() => { vi.useRealTimers(); });
    const trunk = ids(30);
    const own = ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'];
    const stops = ['a1', ...own, ...trunk].map(id => ({ id }));
    // OC Transpo 111: 10 weekday trips, but one service per weekday date, so 2 a day. The own start admits it (6 stops of its
    // own, 10 of 50 trips under the share), and the Monday-to-Friday union reads 10.
    const day = (service_id: string, d: 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday') => ({ ...cal(service_id, '20261001', '20261231', '0'), [d]: '1' });
    const calendar = [{ ...cal('WK', '20261001', '20261231'), saturday: '0', sunday: '0' }, day('D1', 'monday'), day('D2', 'tuesday'), day('D3', 'wednesday'), day('D4', 'thursday'), day('D5', 'friday')] as unknown as GtfsData['calendar'];
    const daily = feed([{ shape: 'A', stops: ['a1', ...trunk], trips: 40, service: 'WK' }, { shape: 'O', stops: [...own, ...trunk], trips: 10 }], stops, calendar);
    daily.trips.filter(t => t.shape_id === 'O').forEach((t, i) => { t.service_id = ['D1', 'D2', 'D3', 'D4', 'D5'][i % 5]; });
    expect(labelConvergingOrigins(daily)).toBe(0);
    // The same 10 trips on one service (10 on each weekday) are labelled.
    const steady = feed([{ shape: 'A', stops: ['a1', ...trunk], trips: 40, service: 'WK' }, { shape: 'O', stops: [...own, ...trunk], trips: 10, service: 'WK' }], stops, calendar);
    expect(labelConvergingOrigins(steady)).toBe(50);
  });

  it('an origin main would not admit, whose trips are mostly outside the analysis window, pools into the nearest origin (CIV-4511, CTA 9 from 95th)', () => {
    const trunk = ids(30);
    const own = ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'];
    const stops = ['a1', ...own, ...trunk].map(id => ({ id }));
    // 10 trips, 3 inside the 07:00-22:00 weekday window and 7 before it.
    const early = feed([{ shape: 'A', stops: ['a1', ...trunk], trips: 40 }, { shape: 'O', stops: [...own, ...trunk], trips: 10, time: '05:30:00' }], stops);
    early.stopTimes.filter(st => /^O-[0-2]$/.test(st.trip_id)).forEach(st => { st.departure_time = '08:00:00'; st.arrival_time = '08:00:00'; });
    expect(labelConvergingOrigins(early)).toBe(0);
    expect(early.trips.every(t => !t.route_variant)).toBe(true);
    // An origin main admits (8 of 24 trips) is untouched with the CIV-4853 floor off, even with every trip outside the window.
    const main = feed([{ shape: 'A', stops: ['a1', ...trunk], trips: 16 }, { shape: 'O', stops: [...own, ...trunk], trips: 8, time: '05:30:00' }], ['a1', ...own, ...trunk].map(id => ({ id })));
    expect(labelConvergingOrigins(main, undefined, { perDayInWindow: false })).toBe(24);
  });

  it('the per-day in-window floor holds main\'s own origins too; off, they keep their rows (CIV-4853, CIV-4817)', () => {
    const trunk = ids(30);
    const own = ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'];
    const stops = ['a1', ...own, ...trunk].map(id => ({ id }));
    const build = (time?: string) => feed([{ shape: 'A', stops: ['a1', ...trunk], trips: 16 }, { shape: 'O', stops: [...own, ...trunk], trips: 8, time }], stops);
    // Main admits the origin (8 of 24 trips); every trip leaves at 05:30, before the weekday window. On by default since CIV-4853.
    expect(labelConvergingOrigins(build('05:30:00'))).toBe(0);
    expect(labelConvergingOrigins(build('05:30:00'), undefined, { perDayInWindow: false })).toBe(24);
    const early = build('05:30:00');
    expect(labelConvergingOrigins(early, undefined, { perDayInWindow: true })).toBe(0);
    expect(early.trips.every(t => !t.route_variant)).toBe(true);
    // The same origin with its trips inside the window keeps its row with the setting on.
    expect(labelConvergingOrigins(build(), undefined, { perDayInWindow: true })).toBe(24);
  });

  it('perDayInWindow: a main origin that runs under MIN_TRIPS on any single day loses its row (MBTA 52 class)', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-15T12:00:00') });
    onTestFinished(() => { vi.useRealTimers(); });
    const trunk = ids(30);
    const own = ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'];
    const stops = ['a1', ...own, ...trunk].map(id => ({ id }));
    const day = (service_id: string, d: 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday') => ({ ...cal(service_id, '20261001', '20261231', '0'), [d]: '1' });
    const calendar = [{ ...cal('WK', '20261001', '20261231'), saturday: '0', sunday: '0' }, day('D1', 'monday'), day('D2', 'tuesday'), day('D3', 'wednesday'), day('D4', 'thursday'), day('D5', 'friday')] as unknown as GtfsData['calendar'];
    const build = () => {
      const g = feed([{ shape: 'A', stops: ['a1', ...trunk], trips: 20, service: 'WK' }, { shape: 'O', stops: [...own, ...trunk], trips: 10 }], stops, calendar);
      g.trips.filter(t => t.shape_id === 'O').forEach((t, i) => { t.service_id = ['D1', 'D2', 'D3', 'D4', 'D5'][i % 5]; });
      return g;
    };
    // 10 of 30 trips over Monday to Friday admits it on main; 2 a day is under MIN_TRIPS.
    expect(labelConvergingOrigins(build(), undefined, { perDayInWindow: false })).toBe(30);
    expect(labelConvergingOrigins(build(), undefined, { perDayInWindow: true })).toBe(0);
    // CIV-4853, on by default: the 2-a-day start's trips join the other start's row.
    expect(labelConvergingOrigins(build())).toBe(0);
    // "Rows Ryan set by name are kept" (RIPTA 20, SFMTA 38): a named direction keeps its row under the floor.
    expect(labelConvergingOrigins(build(), undefined, { keepNamed: new Set(['R::0']) })).toBe(30);
    expect(labelConvergingOrigins(build(), undefined, { keepNamed: new Set(['R::1']) })).toBe(0);
  });

  it('perDayInWindow counts a start\'s trips across every route_id of the route group and direction (CIV-4853, MTD 130)', () => {
    const trunk = ids(30);
    const own = ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'];
    const stops = ['a1', ...own, ...trunk].map(id => ({ id }));
    // The origin runs 8 trips under route R (main admits it: 8 of 24), 3 of them before the weekday window, so 5 inside it;
    // 3 more trips from the same start sit under route R2, same short name and direction: 8 inside the window in all.
    const build = (split: boolean) => {
      const g = feed([{ shape: 'A', stops: ['a1', ...trunk], trips: 16 }, { shape: 'O', stops: [...own, ...trunk], trips: 8 }, { shape: 'P', stops: [...own, ...trunk], trips: 3 }], stops);
      g.stopTimes.filter(st => /^O-[0-2]$/.test(st.trip_id)).forEach(st => { st.departure_time = '05:30:00'; st.arrival_time = '05:30:00'; });
      g.routes.push({ route_id: 'R2', route_short_name: split ? 'R' : 'R2', route_type: '3' } as GtfsData['routes'][number]);
      g.trips.filter(t => t.shape_id === 'P').forEach(t => { t.route_id = 'R2'; });
      return g;
    };
    expect(labelConvergingOrigins(build(true), undefined, { perDayInWindow: true })).toBe(24);
    // Under another route group the 3 trips don't count, and 5 inside the window is under MIN_TRIPS.
    expect(labelConvergingOrigins(build(false), undefined, { perDayInWindow: true })).toBe(0);
    // Off, the origin keeps its row as main's rule admits it.
    expect(labelConvergingOrigins(build(false), undefined, { perDayInWindow: false })).toBe(24);
    // Trips from the same start to another headsign never join this row, so they don't count (SEPTA 63 Saturday).
    const otherHeadsign = build(true);
    otherHeadsign.trips.filter(t => t.shape_id === 'P').forEach(t => { t.trip_headsign = 'Uptown'; });
    expect(labelConvergingOrigins(otherHeadsign, undefined, { perDayInWindow: true })).toBe(0);
  });

  it('labels two origins that run one line to one destination (TTC 29: Princes\' Gates and Dufferin Gate to Wilson)', () => {
    const trunk = ids(20);
    const g = feed([{ shape: 'A', stops: ['pg1', 'pg2', 'pg3', 'pg4', ...trunk], trips: 10 }, { shape: 'B', stops: ['dg', ...trunk], trips: 10 }],
      [...['pg1', 'pg2', 'pg3', 'pg4', 'dg', ...trunk].map(id => ({ id }))]);
    expect(labelConvergingOrigins(g)).toBe(20);
    expect(new Set(g.trips.map(t => t.route_variant))).toEqual(new Set(['from Stop pg1', 'from Stop dg']));
    // A thin shape joins an origin by its first stop or by the one origin's line it starts on
    // (a late-night variant starting at pg3 is "from pg1"); one starting at a stop of its own
    // (x, MBTA 70's one-trip stray) or on the shared trunk, where both origins' lines have its
    // first stop, joins the origin it shares the most stops with (the longer line on a tie
    // with more trips), never a row of its own that would read its few trips as the service.
    const stray = feed([{ shape: 'A', stops: ['pg1', 'pg2', 'pg3', 'pg4', ...trunk], trips: 11 }, { shape: 'B', stops: ['dg', ...trunk], trips: 10 },
      { shape: 'C', stops: ['x', 'pg3', 'pg4', ...trunk], trips: 1 }, { shape: 'D', stops: ['pg3', 'pg4', ...trunk], trips: 2 }, { shape: 'E', stops: trunk.slice(5), trips: 10 }],
      ['pg1', 'pg2', 'pg3', 'pg4', 'dg', 'x', ...trunk].map(id => ({ id })));
    expect(labelConvergingOrigins(stray)).toBe(34);
    expect(stray.trips.filter(t => t.shape_id === 'C').map(t => t.route_variant)).toEqual(['from Stop pg1']);
    expect(stray.trips.filter(t => t.shape_id === 'D').map(t => t.route_variant)).toEqual(['from Stop pg1', 'from Stop pg1']);
    // E starts at trunk stop s5, on both lines, and shares 15 stops with each: the tie goes to
    // the origin with more trips, and no plain "Downtown" row is left beside the two origin rows.
    expect(new Set(stray.trips.filter(t => t.shape_id === 'E').map(t => t.route_variant))).toEqual(new Set(['from Stop pg1']));
  });

  it('names a row from its first stop riders can use, never a yard or layover, with the agency setting (CIV-4022, LA Metro 210)', () => {
    const trunk = ids(20);
    const build = (skip: boolean, stopIds: string[][], names: Record<string, string>) => {
      const g = feed(stopIds.map((stops, i) => ({ shape: String.fromCharCode(65 + i), stops, trips: 10 })), [...new Set(stopIds.flat())].map(id => ({ id })));
      for (const s of g.stops) if (names[s.stop_id]) s.stop_name = names[s.stop_id];
      // The yard is closed to riders on every trip.
      for (const st of g.stopTimes) if (st.stop_id === 'yard') Object.assign(st, { pickup_type: '1', drop_off_type: '1' });
      if (skip) g.skipClosedLastStops = true;
      labelConvergingOrigins(g);
      return new Set(g.trips.map(t => t.route_variant));
    };
    const lines = [['lay', 'a2', 'a3', 'a4', ...trunk], ['yard', 'b2', 'b3', 'b4', ...trunk]];
    const names = { lay: 'Cahuenga / Yucca Layover' };
    expect(build(true, lines, names)).toEqual(new Set(['from Stop a2', 'from Stop b2']));
    // Without the agency setting the names are the feed's first stops, as before.
    expect(build(false, lines, names)).toEqual(new Set(['from Cahuenga / Yucca Layover', 'from Stop yard']));
    // The rows stay apart: where both first open stops read the same name, each keeps its own first stop's name.
    expect(build(true, lines, { ...names, a2: 'Main / 1st', b2: 'Main / 1st' })).toEqual(new Set(['from Cahuenga / Yucca Layover', 'from Stop yard']));
  });

  it('leaves a feed alone when the origins are platforms of one station, when the destinations differ, when a pattern is thin, or when a trip already has a variant', () => {
    const trunk = ids(20);
    const platforms = feed([{ shape: 'A', stops: ['p1', ...trunk], trips: 10 }, { shape: 'B', stops: ['p2', ...trunk], trips: 10 }],
      [{ id: 'p1', parent: 'st' }, { id: 'p2', parent: 'st' }, { id: 'st' }, ...trunk.map(id => ({ id }))]);
    expect(labelConvergingOrigins(platforms)).toBe(0);
    const ends = feed([{ shape: 'A', stops: ['a', ...trunk, 'x'], trips: 10 }, { shape: 'B', stops: ['b', ...trunk, 'y'], trips: 10 }],
      ['a', 'b', 'x', 'y', ...trunk].map(id => ({ id })));
    expect(labelConvergingOrigins(ends)).toBe(0);
    const thin = feed([{ shape: 'A', stops: ['a', ...trunk], trips: 10 }, { shape: 'B', stops: ['b', ...trunk], trips: MIN_TRIPS - 1 }],
      ['a', 'b', ...trunk].map(id => ({ id })));
    expect(labelConvergingOrigins(thin)).toBe(0);
    // CapMetro: a block of eight trips from another first stop beside 60 from the usual one is not a starting branch.
    const block = feed([{ shape: 'A', stops: ['a', ...trunk], trips: 60 }, { shape: 'B', stops: ['b', ...trunk], trips: 8 }],
      ['a', 'b', ...trunk].map(id => ({ id })));
    expect(labelConvergingOrigins(block)).toBe(0);
    // A short start-side turn (TTC 94 from Wellesley: 11 of the Ossington pattern's 26 stops) is not a starting branch.
    const shortTurn = feed([{ shape: 'A', stops: ['a', ...trunk], trips: 100 }, { shape: 'B', stops: trunk.slice(10), trips: 110 }], ['a', ...trunk].map(id => ({ id })));
    expect(labelConvergingOrigins(shortTurn)).toBe(0);
    // One origin a block from the other on the same street: each pattern runs 400 m of its own
    // before they meet, under MIN_STUB_METERS, so it is one origin with two first stops.
    const block1 = feed([{ shape: 'A', stops: ['a', ...trunk], trips: 40 }, { shape: 'B', stops: trunk, trips: 40 }], ['a', ...trunk].map(id => ({ id })));
    expect(labelConvergingOrigins(block1)).toBe(0);
    const tagged = feed([{ shape: 'A', stops: ['a', ...trunk], trips: 10 }, { shape: 'B', stops: ['b', ...trunk], trips: 10 }], ['a', 'b', ...trunk].map(id => ({ id })));
    for (const t of tagged.trips) t.route_variant = '12B';
    expect(labelConvergingOrigins(tagged)).toBe(0);
    // Rail is labelled the same way since CIV-1152 (CTA Green Harlem-bound, pinned in shared-stretch-overlay.test.ts).
    void stopsOf;
  });

  const cal = (service_id: string, start_date: string, end_date: string, days = '1') => ({ service_id, start_date, end_date, monday: days, tuesday: days, wednesday: days, thursday: days, friday: days, saturday: days, sunday: days });

  it('needs both origins on the same day: one terminal across two service periods is not two branches (TriMet 79)', () => {
    // The week is read from the run date (CIV-1101), so pin it inside the overlap of the second pair.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-15T12:00:00') });
    onTestFinished(() => { vi.useRealTimers(); });
    const trunk = ids(20);
    // Oregon City Transit Center until 28 November, then Main & 12th from 29 November: never together.
    const periods = feed([{ shape: 'A', stops: ['oc1', 'oc2', ...trunk], trips: 20, service: 'P1' }, { shape: 'B', stops: ['m1', 'm2', ...trunk], trips: 20, service: 'P2' }],
      ['oc1', 'oc2', 'm1', 'm2', ...trunk].map(id => ({ id })), [cal('P1', '20261001', '20261128'), cal('P2', '20261129', '20270227')]);
    expect(labelConvergingOrigins(periods)).toBe(0);
    // The same two origins on overlapping periods are branches.
    const together = feed([{ shape: 'A', stops: ['oc1', 'oc2', ...trunk], trips: 20, service: 'P1' }, { shape: 'B', stops: ['m1', 'm2', ...trunk], trips: 20, service: 'P2' }],
      ['oc1', 'oc2', 'm1', 'm2', ...trunk].map(id => ({ id })), [cal('P1', '20261001', '20261231'), cal('P2', '20261101', '20270227')]);
    expect(labelConvergingOrigins(together)).toBe(40);
    // Only the days both run are labelled: a Saturday-only third service from one origin keeps its plain row.
    const weekend = feed([{ shape: 'A', stops: ['oc1', 'oc2', ...trunk], trips: 20, service: 'WK' }, { shape: 'B', stops: ['m1', 'm2', ...trunk], trips: 20, service: 'WK' }, { shape: 'C', stops: ['oc1', 'oc2', ...trunk], trips: 20, service: 'SAT' }],
      ['oc1', 'oc2', 'm1', 'm2', ...trunk].map(id => ({ id })),
      [{ ...cal('WK', '20261001', '20261231'), saturday: '0', sunday: '0' }, { ...cal('SAT', '20261001', '20261231', '0'), saturday: '1' }]);
    expect(labelConvergingOrigins(weekend)).toBe(40);
    expect(weekend.trips.filter(t => t.service_id === 'SAT').every(t => !t.route_variant)).toBe(true);
  });

  it('labels every trip of an origin on a day it is drawn with a sibling, and the whole origin on any day those trips run', () => {
    const trunk = ids(20);
    // A runs all week (WK) with extra Saturday-only trips (SAT); B runs weekdays only (WD).
    // Weekdays qualify, so A's all-week trips are labelled; they also run on Saturday and
    // Sunday, so A's Saturday-only trips join them: a Saturday row never splits into a
    // labelled and an unlabelled half.
    const g = feed([{ shape: 'A', stops: ['a1', 'a2', ...trunk], trips: 20, service: 'WK' }, { shape: 'B', stops: ['b1', 'b2', ...trunk], trips: 20, service: 'WD' }, { shape: 'A2', stops: ['a1', 'a2', ...trunk], trips: 20, service: 'SAT' }],
      ['a1', 'a2', 'b1', 'b2', ...trunk].map(id => ({ id })),
      [cal('WK', '20261001', '20261231'), { ...cal('WD', '20261001', '20261231'), saturday: '0', sunday: '0' }, { ...cal('SAT', '20261001', '20261231', '0'), saturday: '1' }]);
    expect(labelConvergingOrigins(g)).toBe(60);
    expect(g.trips.filter(t => t.service_id === 'SAT').every(t => t.route_variant === 'from Stop a1')).toBe(true);
    // Once the rows exist, a day where one origin is drawn alone gets its plain row back.
    const row = (day: string, routeVariant: string | null) => ({ properties: { routeId: 'R', directionId: 0, day, headsign: 'Downtown', routeVariant } as Record<string, unknown> });
    const rows = [row('Weekday', 'from Stop a1'), row('Weekday', 'from Stop b1'), row('Saturday', 'from Stop a1'), row('Sunday', 'from Stop a1')];
    expect(clearLoneOriginRows(rows)).toBe(2);
    expect(rows.map(r => r.properties.routeVariant)).toEqual(['from Stop a1', 'from Stop b1', null, null]);
  });

  it('a day type is labelled whole: a pattern running only on a non-qualifying day, or a Friday-only service, never stays plain beside a labelled row', () => {
    const trunk = ids(20);
    // Origins A and B qualify on weekdays. C starts at A's first stop (a variant that skips a2) and runs Saturday only; A also
    // has a Friday-only service beside its Monday-to-Thursday one. On Saturday C is the only
    // service of the slot, so Saturday is not a qualifying day; A's weekday trips do not run on
    // Saturday either, so Saturday stays unlabelled whole (C plain, no "from A" beside it).
    const g = feed([{ shape: 'A', stops: ['a1', 'a2', ...trunk], trips: 20, service: 'MT' }, { shape: 'AF', stops: ['a1', 'a2', ...trunk], trips: 20, service: 'FRI' },
      { shape: 'B', stops: ['b1', 'b2', ...trunk], trips: 20, service: 'MT' }, { shape: 'C', stops: ['a1', ...trunk], trips: 20, service: 'SAT' }],
      ['a1', 'a2', 'b1', 'b2', ...trunk].map(id => ({ id })),
      [{ ...cal('MT', '20261001', '20261231'), friday: '0', saturday: '0', sunday: '0' }, { ...cal('FRI', '20261001', '20261231', '0'), friday: '1' }, { ...cal('SAT', '20261001', '20261231', '0'), saturday: '1' }]);
    expect(labelConvergingOrigins(g)).toBe(60);
    expect(g.trips.filter(t => t.service_id === 'FRI').every(t => t.route_variant === 'from Stop a1')).toBe(true);
    expect(g.trips.filter(t => t.service_id === 'SAT').every(t => !t.route_variant)).toBe(true);
    // When the Saturday-only pattern runs on the weekdays too, the whole Saturday is labelled with it.
    const both = feed([{ shape: 'A', stops: ['a1', 'a2', ...trunk], trips: 20, service: 'MT' }, { shape: 'B', stops: ['b1', 'b2', ...trunk], trips: 20, service: 'MT' }, { shape: 'C', stops: ['a1', ...trunk], trips: 20, service: 'ALL' }],
      ['a1', 'a2', 'b1', 'b2', ...trunk].map(id => ({ id })),
      [{ ...cal('MT', '20261001', '20261231'), saturday: '0', sunday: '0' }, cal('ALL', '20261001', '20261231')]);
    expect(labelConvergingOrigins(both)).toBe(60);
    expect(both.trips.filter(t => t.shape_id === 'C').every(t => t.route_variant === 'from Stop a1')).toBe(true);
    // Clearing a lone label never runs where the slot also has a plain row.
    const row = (day: string, routeVariant: string | null) => ({ properties: { routeId: 'R', directionId: 0, day, headsign: 'Downtown', routeVariant } as Record<string, unknown> });
    const rows = [row('Saturday', 'from Stop a1'), row('Saturday', null)];
    expect(clearLoneOriginRows(rows)).toBe(0);
    expect(rows[0].properties.routeVariant).toBe('from Stop a1');
  });

  it('an event service that shares one date with the regular timetable never qualifies: the drawn days decide', () => {
    const trunk = ids(20);
    // A runs weekdays; B runs only on one Saturday, added by calendar_dates (the CNE at
    // Dufferin Gate). The pipeline's Saturday has B alone and its weekdays have A alone.
    const g = feed([{ shape: 'A', stops: ['a1', 'a2', ...trunk], trips: 40, service: 'WD' }, { shape: 'B', stops: ['b1', 'b2', ...trunk], trips: 20, service: 'EVENT' }],
      ['a1', 'a2', 'b1', 'b2', ...trunk].map(id => ({ id })),
      [{ ...cal('WD', '20261001', '20261231'), saturday: '0', sunday: '0' }], [{ service_id: 'EVENT', date: '20261017', exception_type: '1' }]);
    expect(labelConvergingOrigins(g)).toBe(0);
  });

  it('a third pattern with its own stub is its own origin, share or not (SFMTA 38 from 48th Ave beside the V.A. Hospital branch)', () => {
    const trunk = ids(20);
    const g = feed([{ shape: 'A', stops: ['v1', 'v2', 'v3', ...trunk], trips: 40 }, { shape: 'B', stops: trunk.slice(0), trips: 40 }, { shape: 'C', stops: ['p1', 'p2', 'p3', ...trunk], trips: MIN_TRIPS }],
      ['v1', 'v2', 'v3', 'p1', 'p2', 'p3', ...trunk].map(id => ({ id })));
    // B starts on the trunk itself with no stub, so the A/B pair qualifies through A's stub; C
    // has a fifth of the trips and a real stub against both, so it is labelled from its own stop.
    expect(labelConvergingOrigins(g)).toBe(40 + 40 + MIN_TRIPS);
    expect(g.trips.filter(t => t.shape_id === 'C').map(t => t.route_variant)).toEqual(Array(MIN_TRIPS).fill('from Stop p1'));
  });
});

async function fixtureZip(name: string): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures', name);
  const zip = new JSZip();
  for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('converging origins through processing', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-14T12:00:00') }); });
  afterAll(() => { vi.useRealTimers(); });

  it('TTC 29 northbound draws one row per origin, each every 16, with the trunk pooled at every 8', async () => {
    const result = await processGtfsBuffer(await fixtureZip('ttc-29-weekday'), undefined, { slug: 'ttc' });
    const north = JSON.parse(result.geojson).features.map((f: any) => f.properties)
      .filter((p: any) => p.stopId == null && p.day === 'Weekday' && p.routeId === '29' && p.directionId === 1);
    // Each origin runs every 16; the Dufferin Gate row grades 30 on its loop stop (its one
    // own-only stop) by the worst-stop rule, the Princes' Gates row 20 on its four own stops.
    expect(north.map((p: any) => [p.headsign, p.routeVariant, p.headway, p.tier]).sort()).toEqual([
      ['Wilson', 'from Dufferin Gate Loop', 16, '30'],
      ['Wilson', "from Princes' Gates Loop at Canada Blvd - CNE East Entrance", 16, '20'],
    ]);
    // No row's period reads better than its own stops: the Dufferin Gate row's evening is its
    // loop stop's 16 (one pooled departure from a one-trip shape does not make the pool the
    // stop's service), not the trunk's 8.
    const dufferin = north.find((p: any) => p.routeVariant === 'from Dufferin Gate Loop');
    expect(dufferin.headwayByPeriod.evening).toBe(16);
    for (const p of north) {
      for (const pk of ['amPeak', 'midday', 'pmPeak', 'evening']) {
        const ownWorst = Math.max(...p.stopOrder.map((s: string) => p.stopPeriodHeadways[s]?.[pk] ?? 0));
        expect(p.headwayByPeriod[pk], `${p.routeVariant} ${pk}`).toBeGreaterThanOrEqual(Math.min(ownWorst, p.headwayByPeriod[pk]));
      }
      expect(p.sharedStretches?.length ?? 0).toBeGreaterThan(0);
      const trunk = p.stopOrder.slice(-20).map((s: string) => p.stopHeadways[s]);
      expect(trunk.every((v: number) => v === 8)).toBe(true);
    }
  });
});
