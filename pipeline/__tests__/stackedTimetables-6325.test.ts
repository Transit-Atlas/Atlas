/** CIV-6325: timetables that normally replace each other, all running on the same dates. */
import { describe, expect, it } from 'vitest';
import type { GtfsCalendar, GtfsCalendarDate } from '../../types/gtfs.js';
import { stackedHold } from '../releaseDiffStacked.js';
import { evaluateAgency, type ArtifactSummary } from '../releaseDiff.js';
import { ordinaryServiceByLine } from '../ordinaryService.js';
import { stackedTimetables } from '../stackedTimetables.js';
import { dayIndex, dayNumber, ymdOf } from '../service-days/days.js';

const row = (id: string, days: string): GtfsCalendar => ({
  service_id: id, monday: days[0], tuesday: days[1], wednesday: days[2], thursday: days[3], friday: days[4], saturday: days[5], sunday: days[6],
  start_date: '20261101', end_date: '20270331',
} as GtfsCalendar);
const trips = (service: string, route: string, n: number) => Array.from({ length: n }, () => ({ service_id: service, route_id: route }));
const routes = ['1', '2', '15'].map(id => ({ route_id: id, route_short_name: id }));
/** Every weekday from one date to another. */
const weekdays = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let n = dayNumber(from); n <= dayNumber(to); n++) if (dayIndex(n) < 5) out.push(ymdOf(n));
  return out;
};
const off = (service_id: string, dates: string[]): GtfsCalendarDate[] => dates.map(date => ({ service_id, date, exception_type: '2' }) as GtfsCalendarDate);
const on = (service_id: string, dates: string[]): GtfsCalendarDate[] => dates.map(date => ({ service_id, date, exception_type: '1' }) as GtfsCalendarDate);
const DEC_28 = ['20261228', '20261229', '20261230', '20261231', null, '20270102', '20270103'];
const JAN_4 = ['20270104', '20270105', '20270106', '20270107', '20270108', '20270109', '20270110'];

// The COMET's shape: the college's full weekday, and the reduced one that replaces it in the break, with December 28 to 30 forgotten.
const comet = {
  calendar: [row('full', '1111100'), row('reduced', '1111100')],
  calendarDates: [
    ...off('reduced', [...weekdays('20261101', '20261214'), ...weekdays('20270111', '20270331')]),
    ...off('full', [...weekdays('20261215', '20261225'), '20261231', ...weekdays('20270101', '20270108')]),
  ],
  trips: [...trips('full', '1', 60), ...trips('full', '15', 30), ...trips('reduced', '1', 60)],
  routes,
};

describe('stackedTimetables', () => {
  it('finds a reduced and a full weekday both running (The COMET, December 28 to 30)', () => {
    expect(stackedTimetables({ ...comet, weekDates: DEC_28 })).toEqual([{
      dates: ['20261228', '20261229', '20261230'], timetables: [{ id: 'full', trips: 90, days: [0, 1, 2, 3, 4] }, { id: 'reduced', trips: 60, days: [0, 1, 2, 3, 4] }], trips: 150, lines: ['1', '15'],
    }]);
  });

  it('finds nothing in a week where only one of them runs', () => {
    expect(stackedTimetables({ ...comet, weekDates: JAN_4 })).toEqual([]);
  });

  it('finds Saturday\'s trips on top of the weekday\'s, where a break normally swaps them (Boulder\'s HOP, January 4 to 6)', () => {
    const swapped = weekdays('20261221', '20261231');
    const hop = {
      calendar: [row('weekday', '1111100'), row('saturday', '0000010')],
      calendarDates: [...off('weekday', swapped), ...on('saturday', [...swapped, '20270104', '20270105', '20270106'])],
      trips: [...trips('weekday', '1', 134), ...trips('saturday', '1', 112)], routes,
    };
    expect(stackedTimetables({ ...hop, weekDates: JAN_4 }).map(s => [s.dates, s.trips])).toEqual([[['20270104', '20270105', '20270106'], 246]]);
    // CIV-6366: the hold names them by the days they normally run, not by service_id ("66637.183319").
    expect(stackedHold(null, { stackedTimetables: stackedTimetables({ ...hop, weekDates: JAN_4 }) } as unknown as ArtifactSummary, ['HOP'])!.message)
      .toContain('(the Mon–Fri timetable with 134 trips and the Sat timetable with 112 trips)');
    // Nor are those days the line's ordinary service: read as it, the right week after them would look like a cut from 246 and be held.
    expect(ordinaryServiceByLine({ ...hop, weekDates: DEC_28, region: 'Colorado' })['1'].ordinary).toEqual([134, 112, 0]);
  });

  it('finds two Saturday timetables that normally take turns', () => {
    const saturdays = (from: string, to: string) => { const out: string[] = []; for (let n = dayNumber(from); n <= dayNumber(to); n++) if (dayIndex(n) === 5) out.push(ymdOf(n)); return out; };
    const two = {
      calendar: [row('old', '0000010'), row('new', '0000010')],
      calendarDates: [...off('new', saturdays('20261101', '20261231')), ...off('old', saturdays('20270103', '20270331'))],
      trips: [...trips('old', '1', 30), ...trips('new', '1', 40)], routes,
    };
    expect(stackedTimetables({ ...two, weekDates: DEC_28 }).map(s => s.dates)).toEqual([['20270102']]);
  });

  it('leaves ordinary overlaps alone', () => {
    const base = { calendarDates: [], routes, weekDates: JAN_4 };
    // School days on top of a base that always runs: the extra never runs alone.
    expect(stackedTimetables({ ...base, calendar: [row('base', '1111100'), row('school', '1111000')], trips: [...trips('base', '1', 60), ...trips('school', '1', 40)] })).toEqual([]);
    // Two timetables for different lines.
    expect(stackedTimetables({ ...base, calendar: [row('a', '1111000'), row('b', '1001111')], trips: [...trips('a', '1', 60), ...trips('b', '2', 60)] })).toEqual([]);
    // Monday to Thursday and Thursday to Sunday, sharing every Thursday by design.
    expect(stackedTimetables({ ...base, calendar: [row('a', '1111000'), row('b', '0001000')], trips: [...trips('a', '1', 60), ...trips('b', '1', 60)] })).toEqual([]);
    // A handful of trips that share a date now and then.
    expect(stackedTimetables({ ...base, calendar: [row('main', '1111100'), row('few', '0000011')], calendarDates: [...off('main', ['20270111', '20270112', '20270113']), ...on('few', ['20270104'])], trips: [...trips('main', '1', 200), ...trips('few', '1', 4)] })).toEqual([]);
  });
});

describe('the stacked-timetables hold', () => {
  const summary = (figures: Record<string, number>, stacked = false): ArtifactSummary => ({
    counts: { routes: 2, lines: 2, stops: 10, stopPoints: 10 }, schemaVersion: 1, modes: ['bus'], contentHash: JSON.stringify(figures), routeSignatures: [], weekdayHeadways: {}, weekdayTiers: {},
    // The figures are keyed by line, never by the feed's own route ids.
    lineRouteIds: { 1: ['2801'], 15: ['2815'] },
    weekdayDirectionHeadway: {}, filterHeadways: figures, centroid: null,
    ...(stacked ? { stackedTimetables: stackedTimetables({ ...comet, weekDates: DEC_28 }) } : {}),
  } as unknown as ArtifactSummary);
  const live = summary({ 'Weekday|midday|1': 20 });

  it('names two timetables that run the same days by their ids (CIV-6366)', () => {
    // The COMET's full and reduced weekdays both run Mon–Fri, so the days can't tell them apart.
    expect(stackedHold(null, summary({}, true))!.message).toContain('(timetable full with 90 trips and timetable reduced with 60 trips)');
  });

  it('holds when a line reads more frequent, or appears, and says so in words with the full name', () => {
    const hold = stackedHold(live, summary({ 'Weekday|midday|1': 2, 'Weekday|midday|15': 20 }, true), ['The COMET', 'COMET'])!;
    expect(hold.level).toBe('red');
    expect(hold.message).toBe('the file from The COMET runs 2 timetables that normally replace each other (timetable full with 90 trips and timetable reduced with 60 trips) on December 28, 29 and 30, 2026, up to 150 trips a day in all, so service is counted twice. 2 lines would read wrong (1, every 20 to every 2 min; 15, not running live)');
  });

  it('only lists it when no figure moves, or nothing is live', () => {
    expect(stackedHold(live, summary({ 'Weekday|midday|1': 20 }, true))!.level).toBe('yellow');
    expect(stackedHold(null, summary({ 'Weekday|midday|1': 2 }, true))!.level).toBe('yellow');
    expect(stackedHold(live, summary({ 'Weekday|midday|1': 2 }))).toBeNull();
  });

  it('goes to the publisher, since the file contradicts itself', () => {
    const flags = evaluateAgency({ slug: 'comet', live, next: summary({ 'Weekday|midday|1': 2 }, true), allowMissingLive: false, home: { names: ['The COMET'] } }, [], '20261228');
    expect(flags.find(f => f.flag === 'stacked-timetables')).toMatchObject({ level: 'red', sort: 'publisher' });
    // Over a holiday map the other holds say to clear them first; clearing this one would put the doubled service up.
    const holiday = evaluateAgency({ slug: 'comet', live: { ...live, unusualWeek: 'holiday' }, next: { ...summary({ 'Weekday|midday|1': 2 }, true), ordinaryService: {} }, allowMissingLive: false }, [], '20261228');
    expect(holiday.find(f => f.flag === 'stacked-timetables')!.message).not.toContain('CLEAR FIRST');
  });
});
