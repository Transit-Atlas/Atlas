// CIV-6069: which routes are on a temporary schedule, and its last day, read from real calendars (December 2026, a few lines each).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DAY_NAMES, pickRiderWeek } from '../serviceDays.js';
import { stampFeedMeta, type FeedMetaFields } from '../refreshMeta.js';
import { agencyTemporaryService, agencyTemporaryWeekend, markTemporaryRoutes, temporaryLinesByDay, temporaryServiceByLine } from '../temporaryService.js';
import { ordinaryServiceByLine } from '../ordinaryService.js';
import { TILE_ROUTE_SCALAR_KEYS } from '../../shared/pmtilesProps.js';

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
type Feed = { region: string; calendar: [string, string, string, string][]; dates: [string, string, string][]; routes: Record<string, string>; counts: [string, string, number][] };
const feeds = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/temporary-service-6069.json'), 'utf8')) as Record<string, Feed>;

function temporary(slug: string, anchor: string) {
  const f = feeds[slug];
  const input = {
    calendar: f.calendar.map(([service_id, start_date, end_date, on]) => ({ service_id, start_date, end_date, ...Object.fromEntries(DAYS.map((d, i) => [d, on[i]])) })),
    calendarDates: f.dates.map(([service_id, date, exception_type]) => ({ service_id, date, exception_type })),
    trips: f.counts.flatMap(([service_id, route_id, n]) => Array.from({ length: n }, () => ({ service_id, route_id }))),
    region: f.region,
  };
  const { week } = pickRiderWeek({ ...input, anchor, runningWeek: true } as never);
  return temporaryServiceByLine({ ...input, routes: Object.entries(f.routes).map(([route_id, route_short_name]) => ({ route_id, route_short_name })), weekDates: DAY_NAMES.map(d => week.dates[d]) } as never);
}

describe('routes on a temporary schedule (CIV-6069)', () => {
  it('Spokane 66 runs 24 trips for 46 until January 3; the 1 runs its usual trips and the 4 only two fewer', () => {
    expect(temporary('spokane', '20261221')).toEqual({ 66: { Weekday: { until: '2027-01-03', now: 24, ordinary: 46 } } });
    expect(temporary('spokane', '20261207')).toEqual({});
    expect(temporary('spokane', '20270104')).toEqual({});
  });
  it('NC State 30 runs its break schedule until January 10, and is back the day after', () => {
    for (const anchor of ['20261221', '20270104']) expect(temporary('ncsu-wolfline', anchor)['30']?.Weekday, anchor).toEqual({ until: '2027-01-10', now: 50, ordinary: 107 });
    expect(temporary('ncsu-wolfline', '20270111')).toEqual({});
  });
  it('Albany 286 changes on Wednesday December 23, mid-week, until January 10 on weekdays and Saturdays', () => {
    expect(temporary('cdta', '20261228')['286']).toMatchObject({ Weekday: { until: '2027-01-10', now: 29, ordinary: 33 }, Saturday: { until: '2027-01-10', now: 23, ordinary: 31 } });
    expect(temporary('cdta', '20261214')).toEqual({});
  });
  // Ryan, 2026-12-16: where the different schedule ends with the file, "we don't know what is happening".
  it("UM Transit CN: the file ends before the usual service is back, so it isn't marked", () => {
    expect(temporary('um-transit', '20261221')).toEqual({});
  });
  it('the usual service has to be back for a full week: a file that ends on its first or fourth day back marks nothing', () => {
    // Invented calendar: 20 trips a weekday, 8 from December 21, 20 again from January 4 to the file's last day.
    const until = (last: string) => {
      const week = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0' };
      const calendar = [
        { service_id: 'before', start_date: '20261101', end_date: '20261220', ...week }, { service_id: 'break', start_date: '20261221', end_date: '20270103', ...week },
        { service_id: 'after', start_date: '20270104', end_date: last, ...week },
      ];
      const trips = [['before', 20], ['break', 8], ['after', 20]].flatMap(([service_id, n]) => Array.from({ length: n as number }, () => ({ service_id, route_id: 'r' })));
      return temporaryServiceByLine({ calendar, calendarDates: [], trips, routes: [{ route_id: 'r', route_short_name: 'r' }], region: 'Washington', weekDates: ['20261221', '20261222', '20261223', '20261224', null, null, null] } as never);
    };
    expect(until('20270104')).toEqual({});
    expect(until('20270107')).toEqual({});
    expect(until('20270108')).toEqual({ r: { Weekday: { until: '2027-01-03', now: 8, ordinary: 20 } } });
  });
  it("Unitrans K: the file starts inside the break, so nothing shows which timetable is the temporary one, and it isn't marked", () => {
    expect(temporary('unitrans', '20261221')).toEqual({});
  });
  // CIV-6870: Kingston's file starts on Wednesday December 16, so the Tuesday the card reads has no earlier Tuesday in it.
  it('a file that starts part-way through the week before the break is read on the weekdays it does have', () => {
    const kingston = (lines: Record<string, [before: number, now: number, after: number]>, starts = 16) => {
      const range = (from: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(+from.slice(0, 4), +from.slice(4, 6) - 1, +from.slice(6) + i)))
        .filter(d => d.getUTCDay() % 6 !== 0).map(d => d.toISOString().slice(0, 10).replaceAll('-', ''));
      const dates = { before: starts > 18 ? [] : range(`202612${starts}`, 19 - starts), now: range('20261221', 11).filter(d => d !== '20261225'), after: range('20270104', 60) };
      const calendarDates = Object.entries(dates).flatMap(([service_id, ds]) => ds.map(date => ({ service_id, date, exception_type: '1' })));
      const trips = Object.entries(lines).flatMap(([route_id, n]) => ['before', 'now', 'after'].flatMap((service_id, i) => Array.from({ length: n[i] }, () => ({ service_id, route_id }))));
      return temporaryServiceByLine({ calendar: [], calendarDates, trips, routes: Object.keys(lines).map(r => ({ route_id: r, route_short_name: r })), region: 'Ontario', weekDates: ['20261221', '20261222', '20261223', '20261224', null, null, null] } as never);
    };
    // The 1 runs its usual trips; an 8 whose trips before the break aren't the ones that come back proves nothing.
    expect(kingston({ 12: [48, 26, 48], 1: [71, 71, 71], 8: [30, 20, 48] })).toEqual({ 12: { Weekday: { until: '2027-01-03', now: 26, ordinary: 48 } } });
    expect(kingston({ 12: [48, 26, 48] }, 19)).toEqual({});
  });
  it('marks the rows of that day type only, never a stop, and both fields reach the map tiles', () => {
    const row = (day: string, more = {}) => ({ properties: { routeId: 'r66', routeShortName: '66', day, ...more } as Record<string, unknown> });
    const rows = [row('Weekday'), row('Saturday'), row('Weekday', { stopId: 's' }), row('Weekday', { routeId: 'r1', routeShortName: '1' })];
    expect(markTemporaryRoutes(rows, temporary('spokane', '20261221'))).toBe(1);
    expect(rows[0].properties).toMatchObject({ temporaryService: true, temporaryUntil: '2027-01-03' });
    for (const r of rows.slice(1)) expect(r.properties).not.toHaveProperty('temporaryService');
    expect(TILE_ROUTE_SCALAR_KEYS).toEqual(expect.arrayContaining(['temporaryService', 'temporaryUntil']));
  });
});

describe('an agency on a temporary schedule (CIV-6069)', () => {
  // Invented figures: the half and the shared date.
  const runs = { now: [20, 0, 0], ordinary: [20, 0, 0] } as never;
  it('says so when half its usual weekday lines are, with the day most of them share', () => {
    expect(agencyTemporaryService({ 1: '2027-01-03', 2: '2027-01-03' }, { 1: runs, 2: runs, 3: runs, 4: runs })).toEqual({ until: '2027-01-03' });
    expect(agencyTemporaryService({ 1: '2027-01-03' }, { 1: runs, 3: runs, 4: runs })).toBeNull();
    expect(agencyTemporaryService({ 1: '2027-01-03' }, { 1: runs, n1: { now: [0, 9, 0], ordinary: [0, 9, 0] } as never })).toEqual({ until: '2027-01-03' });
  });
  it('says nothing when no last day is shared by half of the lines', () => {
    expect(agencyTemporaryService({ 1: '2027-01-03', 2: '2027-01-10', 3: '2027-01-17' }, { 1: runs, 2: runs, 3: runs })).toBeNull();
  });
  it('counts a line out for the break, never one out for a season or for good', () => {
    const week = (from: string, to: string) => ({ start_date: from, end_date: to, monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0' });
    const calendar = [
      { service_id: 'all', ...week('20261101', '20270801') },
      { service_id: 'school', ...week('20261101', '20261218') }, { service_id: 'school2', ...week('20270104', '20270801') },
      { service_id: 'summer', ...week('20261101', '20261120') }, { service_id: 'summer2', ...week('20270621', '20270801') },
      { service_id: 'gone', ...week('20261101', '20261218') },
    ];
    const routes = ['all', 'school', 'summer', 'gone'].map(id => ({ route_id: id, route_short_name: id }));
    const trips = calendar.flatMap(c => Array.from({ length: 20 }, () => ({ service_id: c.service_id, route_id: c.service_id.replace('2', '') })));
    const temporary = temporaryServiceByLine({ calendar, calendarDates: [], trips, routes, region: 'Washington', weekDates: ['20261221', '20261222', '20261223', '20261224', null, null, null] } as never);
    expect(temporaryLinesByDay(temporary).Weekday).toMatchObject({ school: '2027-01-03' });
    expect(Object.keys(temporary)).not.toContain('summer');
    expect(Object.keys(temporary)).not.toContain('all');
  });
  // CIV-7694: London's Saturday is read from Boxing Day: 24 of its 29 Saturday routes, most with fewer trips. Invented figures, real dates.
  describe('on a Saturday or Sunday', () => {
    const on = (day: 'saturday' | 'sunday', from: string, to: string) => ({ start_date: from, end_date: to, ...Object.fromEntries(DAYS.map(d => [d, d === day ? '1' : '0'])) });
    const boxingDay = (lines: Record<string, [usual: number, now: number]>, last = '20270228', weekDates: (string | null)[] = [null, null, null, null, null, '20261226', '20261227']) => {
      const calendar = [
        { service_id: 'before', ...on('saturday', '20261101', '20261225') }, { service_id: 'boxing', ...on('saturday', '20261226', '20261226') },
        { service_id: 'after', ...on('saturday', '20270102', last) }, { service_id: 'sun', ...on('sunday', '20261101', last) },
      ];
      const trips = Object.entries(lines).flatMap(([route_id, [usual, now]]) => [['before', usual], ['boxing', now], ['after', usual], ['sun', 12]]
        .flatMap(([service_id, n]) => Array.from({ length: n as number }, () => ({ service_id, route_id }))));
      const input = { calendar, calendarDates: [], trips, routes: Object.keys(lines).map(r => ({ route_id: r, route_short_name: r })), region: 'Ontario', weekDates } as never;
      return { temporary: temporaryServiceByLine(input), weekend: agencyTemporaryWeekend(temporaryLinesByDay(temporaryServiceByLine(input)), ordinaryServiceByLine(input)) };
    };
    it('says so for the Saturday alone, a route out that day counted with the ones that run less', () => {
      const { temporary, weekend } = boxingDay({ 2: [40, 25], 5: [30, 0], 1: [20, 20], 3: [20, 20] });
      expect(temporary).toEqual({ 2: { Saturday: { until: '2026-12-27', now: 25, ordinary: 40 } }, 5: { Saturday: { until: '2026-12-27', now: 0, ordinary: 30 } } });
      expect(weekend).toEqual({ Saturday: '2026-12-27' });
    });
    it('says nothing where fewer than half are, on an ordinary Saturday, or where the file never shows the usual one back', () => {
      expect(boxingDay({ 2: [40, 25], 1: [20, 20], 3: [20, 20] }).weekend).toBeNull();
      expect(boxingDay({ 2: [40, 25], 5: [30, 0] }, '20270228', [null, null, null, null, null, '20270116', '20270117']).weekend).toBeNull();
      expect(boxingDay({ 2: [40, 25], 5: [30, 0] }, '20261227').weekend).toBeNull();
    });
    it('puts no mark on a row of a route that is out that day', () => {
      const row = (routeId: string) => ({ properties: { routeId, routeShortName: routeId, day: 'Saturday' } as Record<string, unknown> });
      const rows = [row('2'), row('5')];
      expect(markTemporaryRoutes(rows, boxingDay({ 2: [40, 25], 5: [30, 0] }).temporary)).toBe(1);
      expect(rows.map(r => r.properties.temporaryUntil)).toEqual(['2026-12-27', undefined]);
    });
    it("goes on the agency's entry beside the weekday note, and comes off by itself", () => {
      const agency: FeedMetaFields = {};
      const stamp = (more: object) => stampFeedMeta(agency, { feedExpiry: '20270301', peekedExpiry: '20270301', todayYmd: '2026-12-26', ...more } as never);
      stamp({ temporaryService: null, temporaryWeekend: { Saturday: '2026-12-27' } });
      expect(agency.temporaryWeekend).toEqual({ Saturday: '2026-12-27' });
      expect(agency).not.toHaveProperty('temporaryService');
      stamp({});
      expect(agency).toHaveProperty('temporaryWeekend');
      stamp({ temporaryWeekend: null });
      expect(agency).not.toHaveProperty('temporaryWeekend');
    });
  });
  it("goes on the agency's entry, and comes off at the next ordinary week", () => {
    const agency: FeedMetaFields = {};
    const stamp = (temporaryService?: { until: string } | null) => stampFeedMeta(agency, { feedExpiry: '20270301', peekedExpiry: '20270301', todayYmd: '2026-12-21', temporaryService } as never);
    stamp({ until: '2027-01-03' });
    expect(agency).toMatchObject({ temporaryService: true, temporaryUntil: '2027-01-03' });
    stamp(null);
    expect(agency).not.toHaveProperty('temporaryUntil');
    expect(agency).not.toHaveProperty('temporaryService');
  });
});
