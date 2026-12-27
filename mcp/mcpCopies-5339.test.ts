/**
 * CIV-5339 (a behind-the-scenes refactor): the copies in mcp/ folded into one place each. Every expectation below is a literal
 * taken from the code as it was before the fold, so each helper is pinned to the old answer for the same input.
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { memoryStore } from '../shared/mcpMemoryStore';
import { AGENCIES_NEAR_DEFAULT_KM, LIST_PAGE_DEFAULT, LIST_PAGE_MAX } from '../shared/rules/limits';
import { TOOLS } from './toolDefs';
import { endedLongEntry, pageOf, scheduleEnds } from './toolHelpers';
import { isoDate } from '../shared/dateText';
import { edgeWaitBit, publicTierOf } from '../shared/rules/frequency';
import { escapeRegExp } from './atlasData/catalog';
import { findRoute, routesByName } from './atlasData/routes';
import { rowDayTrips, towardsName } from './atlasData/branches';
import { allRoutesReading, towardsOfDeparture } from './tripData';
import { exactFirstMinutes, waitAboveShown, waitBelowShown, withTimetableFirst, withTimetableLast } from './atlasData/figures';
import { todayHistoryCell } from './atlasData/history';
import { frequencyChanges } from './atlasData/studio';
import { startsInWindow } from './atlasData/timeWindows';
import { cardRows } from './atlasData/cardLines';
import type { ShapeProperties } from '../shared/cardTypes';

const group = (routes: string[], scheduled: number, atTarget: Record<number, number>) => ({ routes, scheduled, implied: scheduled, runningMin: 60, layoverMin: 10, atTarget });
const catalog = [
  { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231', center: [43.65, -79.38] },
  { slug: 'near', name: 'Near Transit', region: 'Ontario', lastFeedExpiry: '20271231', center: [43.9, -79.38] },
  { slug: 'far', name: 'Far Transit', region: 'Ontario', lastFeedExpiry: '20271231', center: [45.5, -79.38] },
];
const useFixture = (vehicles: unknown = null) => data.useStore(memoryStore({ catalog: catalog as never, meta: {}, files: { fixture: [], near: [], far: [] } as never, vehicles: vehicles ? { fixture: vehicles } : {} } as never));

describe('paging and the 60 km default (limits.ts)', () => {
  it('the shared numbers are the ones the tools always used', () => {
    expect([LIST_PAGE_DEFAULT, LIST_PAGE_MAX, AGENCIES_NEAR_DEFAULT_KM]).toEqual([40, 200, 60]);
  });
  it('pageOf reads offset and limit as the three paged lines did', () => {
    expect(pageOf({})).toEqual({ from: 0, size: 40 });
    expect(pageOf({ offset: 5, limit: 500 })).toEqual({ from: 5, size: 200 });
    expect(pageOf({ offset: -3, limit: 0 })).toEqual({ from: 0, size: 1 });
    expect(pageOf({ offset: '12', limit: '25' })).toEqual({ from: 12, size: 25 });
    expect(pageOf({ offset: null, limit: null })).toEqual({ from: 0, size: 40 });
    expect(pageOf({ limit: 'abc' }).size).toBeNaN();
    expect(pageOf({ offset: 'x' }).from).toBeNaN();
  });
  it('the tool descriptions read exactly as they did', () => {
    const tool = (name: string) => TOOLS.find(t => t.name === name) as unknown as { description: string; inputSchema: { properties: Record<string, { description?: string }> } };
    expect(tool('list_agencies').description).toContain('(another agency or a city, within 60 km by default). Returns at most 40 compact rows');
    expect(tool('route_standards').description).toContain("with the reason (40 at a time, offset and limit to page) and the passing routes by name.");
    expect(tool('route_standards').inputSchema.properties.limit.description).toBe('How many routes of that list to return; 40 when left out, 200 at most.');
    expect(tool('schedule_changes').inputSchema.properties.limit.description).toBe('How many frequency changes to return; 40 when left out, 200 at most.');
  });
  it('agenciesNear searches 60 km when none is asked for', async () => {
    useFixture();
    const names = async (km?: number) => (await (km == null ? data.agenciesNear('Fixture Transit') : data.agenciesNear('Fixture Transit', km)))!.agencies.map(a => [a.name, a.km]);
    expect(await names()).toEqual([['Fixture Transit', 0], ['Near Transit', 28]]);
    expect(await names(10)).toEqual([['Fixture Transit', 0]]);
    expect(await names(300)).toEqual([['Fixture Transit', 0], ['Near Transit', 28], ['Far Transit', 206]]);
    expect((await data.agenciesNear('Fixture Transit'))!.km).toBe(60);
  });
});

describe('the schedule-end map and the ended-long test (toolHelpers)', () => {
  it('scheduleEnds is each public agency\'s end date by slug; endedLongEntry needs every feed over ninety days ended', async () => {
    data.useStore(memoryStore({ catalog: [{ slug: 'old', name: 'Old Transit', region: 'Ontario', lastFeedExpiry: '20200101' }, { slug: 'new', name: 'New Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: {}, files: { old: [], new: [] } as never }));
    const ends = await scheduleEnds();
    expect([...ends]).toEqual([['old', '2020-01-01'], ['new', '2027-12-31']]);
    expect(endedLongEntry([{ slug: 'old' }], ends)).toBe(true);
    expect(endedLongEntry([{ slug: 'old' }, { slug: 'new' }], ends)).toBe(false);
    expect(endedLongEntry([{ slug: 'new' }], ends)).toBe(false);
    expect(endedLongEntry([{ slug: 'missing' }], ends)).toBe(false);
    expect(endedLongEntry([], ends)).toBe(true);
  });
});

describe('a yyyymmdd date and the public grade are the shared ones', () => {
  it('isoDate writes the dashed date a History snapshot\'s refDate was cut into', () => {
    expect(['20261012', '20140301', '20200229'].map(d => isoDate(d))).toEqual(['2026-10-12', '2014-03-01', '2020-02-29']);
  });
  it('publicTierOf is the first public tier at or above, for every kind of number', () => {
    expect([NaN, Infinity, -1, 0, 10.5, 10, 11, 60, 61].map(publicTierOf)).toEqual([null, null, 10, 10, 15, 10, 15, 60, null]);
  });
  it('the waits beside the shown text grade as before', () => {
    expect([['every 10 min', 13], ['every 45 min', 50], ['every 23–62 min', 66], ['every 23–62 min', 70], ['every 30 min, with one 60 min gap', 45], ['every 30 min, with one 60 min gap', 61], ['every 10 min', null], [null, 12], ['every 10 min', 5], ['every 15 min', 15]]
      .map(([s, w]) => waitAboveShown(s as string | null, w as number | null))).toEqual([true, false, true, true, false, true, false, false, false, false]);
    expect([['every 60 min', 10], ['every 37 min', 36], ['every 10 min', 5], ['every 10 min', 12], ['every 90 min', 61], ['every 45 min', 61], ['every 15 min', null], [null, 3]]
      .map(([s, w]) => waitBelowShown(s as string | null, w as number | null))).toEqual([true, false, false, false, false, false, false, false]);
  });
  it("today's History cell names the tier the map keeps a route at, as before", () => {
    const cell = (f: object) => todayHistoryCell({ period: 'x', hours: 'y', ...f } as never);
    const bit = (g: number) => edgeWaitBit(g)!;
    expect(cell({ waitMinutes: null, shown: 'no service' })).toBe('no service');
    expect(cell({ waitMinutes: null, shown: 'irregular' })).toBeNull();
    expect(cell({ waitMinutes: 12, shown: 'every 12 min' })).toBe('every 12 min');
    expect(cell({ waitMinutes: 61, shown: 'every 61 min' })).toBe('every 61 min');
    expect(cell({ waitMinutes: 15, shown: 'every 15 min', filter: { wait: 15, breaks: bit(15) | bit(20) | bit(30) } })).toBe("every 15 min (the map's frequency filter keeps it at ≤60 min)");
    expect(cell({ waitMinutes: 8, shown: 'every 8 min', filter: { wait: 8, breaks: 0 } })).toBe('every 8 min');
    expect(cell({ waitMinutes: 70, shown: 'every 70 min', filter: { wait: 70, breaks: 0 } })).toBe('every 70 min');
  });
});

describe('the regex escape and the whole-word test are the catalog\'s', () => {
  it('escapeRegExp escapes every character a pattern reads as syntax', () => {
    expect(escapeRegExp('a.b*c+d?e^f${g}(h)|i[j]k\\l')).toBe('a\\.b\\*c\\+d\\?e\\^f\\$\\{g\\}\\(h\\)\\|i\\[j\\]k\\\\l');
    expect(escapeRegExp('plain words-1')).toBe('plain words-1');
  });
  it('findRoute breaks a name tie by the whole-word match, as before', () => {
    const route = (shortName: string, longName: string) => ({ shortName, name: shortName, longName, mode: 'bus' });
    const routes = [route('BL', 'METRO Blue Line'), route('EL', 'The E Line')];
    expect(['e line', 'E LINE', 'blue line', 'line'].map(q => findRoute(routes, q)?.shortName)).toEqual(['EL', 'EL', 'BL', 'BL']);
    const more = [route('E', 'E Line'), route('B', 'Blue Line'), route('X1', 'bluE LINE express'), route('P', 'Park (Loop)')];
    expect(['E Line', 'blue line', 'line e', 'e li', 'park (loop)', 'park (', 'x1', 'nothing'].map(q => findRoute(more, q)?.shortName ?? null)).toEqual(['E', 'B', 'E', null, 'P', null, 'X1', null]); // a cut-off name no longer matches (main's #1663 fix), the same on main
  });
  it('a corner is still two streets as whole words within the stops\' names', () => {
    const stops = [
      { id: 's1', name: 'Finch Ave West', lat: 43.78, lon: -79.41 }, { id: 's2', name: 'Yonge Street Stop 4', lat: 43.7803, lon: -79.4102 },
      { id: 's3', name: 'FINCH GO BUS TERMINAL', lat: 43.8, lon: -79.5 }, { id: 's4', name: 'Yonge Stn', lat: 43.8001, lon: -79.5001 }, { id: 's5', name: 'Far Yonge Street', lat: 44.5, lon: -80 },
    ] as never[];
    const corner = (parts: string[]) => { const c = data.cornerSeeds(stops, parts) as { stops: Array<{ id: string }>; apart: number } | null; return c ? [c.stops.map(s => s.id), c.apart] : null; };
    expect(corner(['finch ave', 'yonge street'])).toEqual([['s1', 's2'], 37]);
    expect(corner(['finch', 'yonge'])).toEqual([['s1', 's2', 's3', 's4'], 14]);
    expect(corner(['finch', 'yonge street'])).toEqual([['s1', 's2'], 37]);
    expect(corner(['x'])).toBeNull();
    expect(corner(['a.b', 'c+d'])).toBeNull();
  });
});

// Not folded: destinationCase.test.ts (src/, outside this change) pins towardsOfDeparture's own source text, so the two stay two functions.
// This pins that they still give the same words for the same headsign.
describe('a departure\'s destination is the branch\'s destination', () => {
  const cases: Array<[string | null, string, string | null, string | null]> = [
    [null, 'A', null, null], ['  ', 'A', null, null], ['Route O - BBOE', 'O', 'Route O - BBOE', null], ['Capehart', 'A', 'Route A - Capehart', 'Capehart'],
    ['WEST: DOWNTOWN LOS ANGELES', '36', null, 'Downtown Los Angeles'], ['36 Finch West Station', '36', null, 'Finch West Station'], ['Finch West Station', '36', null, 'Finch West Station'],
    ['36', '36', null, '36'], ['EAST TO UNION STATION', '', 'Route 9 - Union', 'Union'], ['  Kipling  ', '7', null, 'Kipling'],
  ];
  it('towardsName gives null where towardsOfDeparture gives an empty text, and the same words otherwise', () => {
    expect(cases.map(([h, s, l]) => towardsName(h, s, l))).toEqual(cases.map(c => c[3]));
    expect(cases.map(([h, s, l]) => towardsOfDeparture(h, s, l))).toEqual(cases.map(c => c[3] ?? ''));
    expect([towardsOfDeparture('Finch West Station', null), towardsOfDeparture('36', null), towardsOfDeparture('  ', null, 'x')]).toEqual(['Finch West Station', '36', '']);
  });
});

describe('a stop\'s readings by part of the day, and a period\'s minutes', () => {
  it('allRoutesReading lists each part of the day with departures, full and counts only', () => {
    const sides = [{ towards: ['Union'], starts: [300, 330, 360, 361, 600, 610, 1000, 1500, 1560, 120] }, { towards: ['Empty'], starts: [] as number[] }];
    const full = allRoutesReading(sides);
    expect(full.stops.map(s => s.towards)).toEqual([['Union'], ['Empty']]);
    expect(full.stops[0].periods).toEqual({
      'AM peak (6–9 AM)': { trips: 2, departures: 2, every: 'too few trips for a regular frequency', longestWaitMinutes: 1 },
      'Midday (9 AM–3 PM)': { trips: 2, departures: 2, every: 'too few trips for a regular frequency', longestWaitMinutes: 10 },
      'PM peak (3–7 PM)': { trips: 1, departures: 1, every: 'too few trips for a regular frequency' },
      'Late (11 PM–2 AM)': { trips: 1, departures: 1, every: 'too few trips for a regular frequency' },
      'Overnight (2–6 AM)': { trips: 4, departures: 3, every: 'too few trips for a regular frequency', nightBreak: expect.stringContaining('No trips between 2 AM and 5 AM.') },
    });
    expect(full.stops[1].periods).toEqual({});
    const counts = allRoutesReading(sides, true, true);
    expect(counts.stops[0].periods).toEqual({
      'AM peak (6–9 AM)': { trips: 2, departures: 2 }, 'Midday (9 AM–3 PM)': { trips: 2, departures: 2 }, 'PM peak (3–7 PM)': { trips: 1, departures: 1 },
      'Late (11 PM–2 AM)': { trips: 1, departures: 1 }, 'Overnight (2–6 AM)': { trips: 4, departures: 3 },
    });
    expect(counts.stops[1].periods).toEqual({});
  });
  it('a side that runs in a part of the day is read from its first and last trip (studio comparison)', () => {
    const file = { changes: [{ route: '1', name: 'One', before: { headway: { amPeak: 10, midday: 30 }, first: 360, last: 1200 }, after: { headway: { amPeak: 20, midday: 30 }, first: 400, last: 1300 } }], unchanged: [] };
    expect(frequencyChanges(file as never).map(c => [c.period, c.before, c.after, c.beforeRuns, c.afterRuns])).toEqual([['AM peak', 10, 20, true, true]]);
  });
  it('an early window is read both ways, from the first part of the day\'s start', () => {
    expect(startsInWindow([60, 120, 1500, 1560, 400, 200, 1620], { start: 0, end: 180 })).toEqual([60, 120, 60, 120]);
    expect(startsInWindow([400, 1500, 350, 600], { start: 360, end: 600 })).toEqual([400]);
    expect(startsInWindow([300, 1740, 1800], { start: 300, end: 360 })).toEqual([300, 300]);
  });
});

describe('a span\'s first and last trips from the timetable', () => {
  const spans = [
    { first: 'during the 5 AM hour', last: 'during the 11 PM hour' }, { first: '4:30 AM', last: '9:00 PM' },
    { first: 'during the 12 AM hour after midnight', last: 'during the 1 AM hour after midnight' }, { first: '5:10 AM', last: '12:17 AM (after midnight)' },
    { first: 'bogus', last: 'bogus' }, { first: null, last: null },
  ];
  it('exactFirstMinutes reads an exact first only', () => {
    expect([...spans, null, undefined].map(s => exactFirstMinutes(s))).toEqual([null, 270, null, 310, null, null, null, null]);
  });
  it('withTimetableFirst reads an hour span, with and without the night before\'s tail', () => {
    const first = (s: { first: string | null }, f: number | null, tail = false, day: number | null = null) => withTimetableFirst({ ...s }, f, tail, day)?.first ?? null;
    expect([[270, false, null], [null, false, null], [0, true, 300], [0, true, 400], [330, false, null], [200, false, null], [310, true, null], [1500, false, null]]
      .map(([f, t, d]) => first(spans[0], f as number | null, t as boolean, d as number | null))).toEqual(['4:30 AM', 'during the 5 AM hour', '5 AM', '12 AM', '5:30 AM', '3:20 AM', '5:10 AM', '1 AM (after midnight)']);
    expect([[270, false, null], [null, false, null], [0, true, 300], [0, true, 400], [330, false, null], [200, false, null], [310, true, null], [1500, false, null]]
      .map(([f, t, d]) => first(spans[2], f as number | null, t as boolean, d as number | null))).toEqual(['4:30 AM', 'during the 12 AM hour after midnight', '5 AM', '6:40 AM', '5:30 AM', '3:20 AM', '5:10 AM', '1 AM (after midnight)']);
    expect([270, null, 330, 200, 1500].map(f => first(spans[1], f))).toEqual(['4:30 AM', '4:30 AM', '4:30 AM', '3:20 AM', '4:30 AM']);
    expect([270, null, 330, 1500].map(f => first(spans[4], f))).toEqual(['bogus', 'bogus', 'bogus', 'bogus']);
    expect([270, null, 330].map(f => first(spans[5], f))).toEqual(['4:30 AM', null, '5:30 AM']);
    expect(withTimetableFirst(null, 100)).toBeNull();
  });
  it('withTimetableLast replaces a later last, by hour or exact', () => {
    const last = (s: { last: string | null }, l: number | null) => withTimetableLast({ ...s }, l)?.last ?? null;
    const lasts = [null, 100, 1260, 1261, 1440, 1500, 1700, 1380, 60];
    expect(lasts.map(l => last(spans[0], l))).toEqual(['during the 11 PM hour', 'during the 11 PM hour', 'during the 11 PM hour', 'during the 11 PM hour', '12 AM (after midnight)', '1 AM (after midnight)', '4:20 AM (after midnight)', '11 PM', 'during the 11 PM hour']);
    expect(lasts.map(l => last(spans[1], l))).toEqual(['9:00 PM', '9:00 PM', '9:00 PM', '9:01 PM', '12 AM (after midnight)', '1 AM (after midnight)', '4:20 AM (after midnight)', '11 PM', '9:00 PM']);
    expect(lasts.map(l => last(spans[2], l))).toEqual(['during the 1 AM hour after midnight', 'during the 1 AM hour after midnight', 'during the 1 AM hour after midnight', 'during the 1 AM hour after midnight', 'during the 1 AM hour after midnight', '1 AM (after midnight)', '4:20 AM (after midnight)', 'during the 1 AM hour after midnight', 'during the 1 AM hour after midnight']);
    expect(lasts.map(l => last(spans[3], l))).toEqual(['12:17 AM (after midnight)', '12:17 AM (after midnight)', '12:17 AM (after midnight)', '12:17 AM (after midnight)', '12:17 AM (after midnight)', '1 AM (after midnight)', '4:20 AM (after midnight)', '12:17 AM (after midnight)', '12:17 AM (after midnight)']);
    expect(lasts.map(l => last(spans[4], l))).toEqual(Array(9).fill('bogus'));
    expect(lasts.map(l => last(spans[5], l))).toEqual(Array(9).fill(null));
    expect(withTimetableLast(null, 100)).toBeNull();
  });
});

describe('routes grouped by name, card rows and a row\'s whole-day trips', () => {
  it('routesByName groups route ids under their name, first name first', () => {
    const grouped = routesByName(new Map([['r1', { name: '36', longName: 'Finch West', mode: 'bus' }], ['r2', { name: '7', longName: null, mode: 'bus' }], ['r3', { name: '36', longName: 'Other', mode: 'bus' }]]));
    expect([...grouped.values()]).toEqual([
      { shortName: '36', name: '36', longName: 'Finch West', mode: 'bus', routeIds: ['r1', 'r3'] },
      { shortName: '7', name: '7', longName: null, mode: 'bus', routeIds: ['r2'] },
    ]);
    expect([...grouped.keys()]).toEqual(['36', '7']);
    expect([...routesByName(new Map()).keys()]).toEqual([]);
  });
  it('cardRows keeps the rows with a route id that are not corridors', () => {
    const rows = [{ routeId: 'a' }, null, { routeId: null }, { routeId: 'b', isCorridor: true }, { routeId: 'c', isCorridor: false }, { isCorridor: false }, { routeId: 0 }] as unknown as ShapeProperties[];
    expect(cardRows(rows)).toEqual([{ routeId: 'a' }, { routeId: 'c', isCorridor: false }, { routeId: 0 }]);
  });
  it('rowDayTrips is the release\'s count where a number, else the hours\' total', () => {
    const rows = [{ departuresInDay: 30, departuresByHour: { 6: 5 } }, { departuresByHour: { 6: 5, 7: 4 } }, {}, { departuresInDay: '9', departuresByHour: { 8: 2 } }, { departuresInDay: 0, departuresByHour: { 8: 2 } }] as unknown as ShapeProperties[];
    expect(rows.map(rowDayTrips)).toEqual([30, 9, 0, 2, 0]);
  });
});

describe('buses needed for a route and for the agency read the same file the same way', () => {
  const file = { feed: 'f.zip', referenceDate: '20261202', periods: { midday: [group(['029'], 15, { 10: 13, 15: 9 }), group(['2'], 4, { 10: 4, 15: 3 })] }, days: { Saturday: { midday: [group(['029'], 6, { 10: 5, 15: 4 })] }, Sunday: undefined } };
  const head = { cached: true, feed: 'f.zip', olderSchedule: false, referenceDate: '20261202' };
  it('no file says so', async () => {
    useFixture();
    expect(await data.busesNeeded('fixture', '29', 'midday')).toEqual({ cached: false });
    expect(await data.agencyBusesNeeded('fixture', 'midday')).toEqual({ cached: false });
  });
  it('a route, by day', async () => {
    useFixture(file);
    expect(await data.busesNeeded('fixture', '29', 'midday')).toEqual({ ...head, groups: [group(['029'], 15, { 10: 13, 15: 9 })] });
    expect(await data.busesNeeded('fixture', '29', 'midday', 'Saturday')).toEqual({ ...head, groups: [group(['029'], 6, { 10: 5, 15: 4 })] });
    expect(await data.busesNeeded('fixture', '29', 'midday', 'Sunday')).toEqual({ ...head, groups: [], noDayFigure: true });
    expect(await data.busesNeeded('fixture', '77', 'midday')).toEqual({ ...head, groups: [], notInFile: true });
    // CIV-7155: a route the file has on weekdays only is not one it lacks.
    expect(await data.busesNeeded('fixture', '2', 'midday', 'Saturday')).toEqual({ ...head, groups: [] });
    expect(await data.busesNeeded('fixture', '2', 'amPeak')).toEqual({ ...head, groups: [] });
  });
  it('the agency, by day', async () => {
    useFixture(file);
    expect(await data.agencyBusesNeeded('fixture', 'midday')).toEqual({ ...head, groups: [group(['029'], 15, { 10: 13, 15: 9 }), group(['2'], 4, { 10: 4, 15: 3 })] });
    expect(await data.agencyBusesNeeded('fixture', 'midday', 'Saturday')).toEqual({ ...head, groups: [group(['029'], 6, { 10: 5, 15: 4 })] });
    expect(await data.agencyBusesNeeded('fixture', 'midday', 'Sunday')).toEqual({ ...head, groups: [], noDayFigure: true });
    expect(await data.agencyBusesNeeded('fixture', 'amPeak')).toEqual({ ...head, groups: [] });
  });
});
