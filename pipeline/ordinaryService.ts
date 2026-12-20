/**
 * CIV-6050: how much each line runs in the week read and in the file's ordinary weeks. The map shows the week that is
 * running, so a route can be out for a holiday or a break with nothing lost; the release gate needs to see from the new
 * file itself that the ordinary service is still in it. Carried in the agency's own file, like resumingRoutes, so the
 * refresh, a rebuild and the publish all read the same proof.
 */
import type { GtfsCalendar, GtfsCalendarDate } from '../types/gtfs.js';
import { WEEKDAYS } from '../shared/rules/days.js';
import { lineKeyOf } from './dropGuard.js';
import { addDaysYmd } from './serviceDates.js';
import { calendarRowsAndChanges, dayNumber, runningServices } from './service-days/days.js';
import { isHolidayWeekday, WINDOW_WEEKS_AFTER } from './serviceDays.js';
import { stackedTimetables } from './stackedTimetables.js';

/** Trips on a weekday (the busiest of the week's), a Saturday and a Sunday. */
export type DayTrips = [weekday: number, saturday: number, sunday: number];

/**
 * A line's trips in the week read and in the file's ordinary weeks: the most of any in the WINDOW_WEEKS_AFTER, or, for a line
 * that runs in none of them (a summer route), its first ordinary week after. `back`: where it has no trips in the week read,
 * the first date after it that it runs.
 */
export interface LineService { now: DayTrips; ordinary: DayTrips; back?: string }

/** A feed with a placeholder end (2099) is read for a year at most. */
const MAX_WEEKS = 53;

/** Monday (YYYYMMDD) of the week holding a date. */
export function mondayOf(ymd: string): string {
  const day = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8))).getUTCDay();
  return addDaysYmd(ymd, -((day + 6) % 7));
}

/** A feed's calendar and trips, and the week read. */
export interface LineServiceInput {
  calendar: readonly GtfsCalendar[];
  calendarDates: readonly GtfsCalendarDate[];
  trips: ReadonlyArray<{ route_id: string; service_id: string }>;
  routes: ReadonlyArray<{ route_id: string; route_short_name?: string }>;
  /** The read week: Monday first, null for a day left out. */
  weekDates: readonly (string | null)[];
  region?: string | null;
}

/** Every line's trips on a date (a day number), each trip of the file once: what the gate (below) and the temporary note (CIV-6069) count. */
export function lineTripsByDay(input: LineServiceInput): { tripsOn: (day: number) => Map<string, number>; lines: Set<string> } {
  const lineOf = new Map(input.routes.map(r => [r.route_id, lineKeyOf({ routeId: r.route_id, routeShortName: r.route_short_name })]));
  const perService = new Map<string, Map<string, number>>();
  for (const t of input.trips) {
    const lines = perService.get(t.service_id) ?? perService.set(t.service_id, new Map()).get(t.service_id)!;
    const line = lineOf.get(t.route_id) ?? t.route_id;
    lines.set(line, (lines.get(line) ?? 0) + 1);
  }
  const { rows, changesByDay } = calendarRowsAndChanges(input.calendar, input.calendarDates);
  const memo = new Map<number, Map<string, number>>();
  const tripsOn = (day: number): Map<string, number> => {
    let found = memo.get(day);
    if (!found) {
      found = new Map();
      for (const s of runningServices(rows, changesByDay, day)) for (const [line, n] of perService.get(s) ?? []) found.set(line, (found.get(line) ?? 0) + n);
      memo.set(day, found);
    }
    return found;
  };
  return { tripsOn, lines: new Set([...perService.values()].flatMap(l => [...l.keys()])) };
}

/**
 * Every line's service in the week read (`weekDates`, the date each day was read from) and in the file's ordinary weeks from
 * then on: a Monday-Friday with no public holiday of the region that the file still covers (a trip runs on its Friday or
 * later). Keyed by line (short name, else route id), as the release gate compares them, so a new file's new route ids
 * still match. A line with no ordinary service has zeros there: the file doesn't show what its ordinary service is. Pure.
 */
export function ordinaryServiceByLine(input: LineServiceInput): Record<string, LineService> {
  const anyDate = input.weekDates.find((d): d is string => !!d);
  if (!anyDate) return {};
  const byDay = lineTripsByDay(input);
  const tripsOn = (date: string) => byDay.tripsOn(dayNumber(date));
  const weekOf = (dates: readonly (string | null)[]): Map<string, DayTrips> => {
    const out = new Map<string, DayTrips>();
    dates.forEach((date, i) => {
      if (!date) return;
      const slot = i < WEEKDAYS.length ? 0 : i - WEEKDAYS.length + 1;
      for (const [line, n] of tripsOn(date)) {
        const row = out.get(line) ?? out.set(line, [0, 0, 0]).get(line)!;
        row[slot] = Math.max(row[slot], n);
      }
    });
    return out;
  };
  const first = mondayOf(anyDate);
  const lastDate = [...input.calendar.map(c => c.end_date), ...input.calendarDates.map(c => c.date)].reduce((a, b) => (b > a ? b : a), '');
  const weeks: string[][] = [];
  for (let monday = first; monday <= lastDate && weeks.length < MAX_WEEKS; monday = addDaysYmd(monday, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDaysYmd(monday, i)));
  // CIV-6325: a date that runs two timetables meant to replace each other counts service twice, so it is no ordinary day.
  const stacked = new Set(stackedTimetables({ ...input, weekDates: weeks.slice(0, WINDOW_WEEKS_AFTER + 1).flat() }).flatMap(s => s.dates));
  let lastRun = '';
  for (const week of weeks) for (const d of week) if (tripsOn(d).size > 0) lastRun = d;
  const out: Record<string, LineService> = {};
  const row = (line: string) => (out[line] ??= { now: [0, 0, 0], ordinary: [0, 0, 0] });
  for (const [line, trips] of weekOf(input.weekDates)) row(line).now = trips;
  weeks.forEach((week, w) => {
    if (week[WEEKDAYS.length - 1] > lastRun || week.slice(0, WEEKDAYS.length).some(d => isHolidayWeekday(d, input.region))) return;
    // A file that ends on the Friday or Saturday has no weekend left in its last week: the weekend before stands for it.
    const days = week.map(d => (d > lastRun && addDaysYmd(d, -7) >= first ? addDaysYmd(d, -7) : d));
    for (const [line, trips] of weekOf(days.map(d => (stacked.has(d) ? null : d)))) {
      const most = row(line).ordinary;
      if (w > WINDOW_WEEKS_AFTER && most.some(n => n > 0)) continue;
      trips.forEach((n, i) => { most[i] = Math.max(most[i], n); });
    }
  });
  const readEnd = addDaysYmd(first, 6);
  const out0 = new Set(Object.keys(out).filter(line => out[line].now.every(n => n === 0)));
  for (const week of weeks) for (const d of week) {
    if (d <= readEnd || out0.size === 0) continue;
    for (const line of tripsOn(d).keys()) if (out0.delete(line)) out[line].back = d;
  }
  return out;
}

/** One line run by two of an agency's feeds: their trips together, and back when the first of them is. */
export function addLineService(a: LineService, b: LineService): LineService {
  const add = (x: DayTrips, y: DayTrips): DayTrips => [x[0] + y[0], x[1] + y[1], x[2] + y[2]];
  const now = add(a.now, b.now);
  const back = now.every(n => n === 0) ? [a.back, b.back].filter((d): d is string => !!d).sort()[0] : undefined;
  return { now, ordinary: add(a.ordinary, b.ordinary), ...(back ? { back } : {}) };
}
