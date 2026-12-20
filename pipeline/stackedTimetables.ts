/**
 * CIV-6325: timetables that normally replace each other, all switched on for the same dates. A feed swaps one for another by
 * removing the old one in calendar_dates (a college's reduced weekday for its full one); where it forgets to, both run and
 * every trip they share, or nearly share, is counted twice (The COMET on December 28 to 30, 2026: three weekday timetables,
 * 3,288 trips, where one runs 1,037; Boulder's HOP on January 4 to 6, 2027: its Saturday trips on top of its weekday's).
 * The refresh writes what it finds into the agency's own file; the release gate (stackedHold) holds it when a figure moves.
 */
import type { GtfsCalendar, GtfsCalendarDate } from '../types/gtfs.js';
import { totalDepartures } from '../shared/combinedService.js';
import { lineKeyOf } from './dropGuard.js';
import { calendarRowsAndChanges, dayIndex, dayNumber, runningServices, ymdOf } from './service-days/days.js';

/** Dates (YYYYMMDD) on which two or more timetables that replace each other all run, and what they add up to. */
export interface StackedTimetables {
  dates: string[];
  /** The service_ids and each one's trips, largest first; `days`, the days of the week it normally runs (0 = Monday, CIV-6366). */
  timetables: Array<{ id: string; trips: number; days?: number[] }>;
  /** Every trip the file runs on one of those dates, these timetables' and any other's; the most of any. */
  trips: number;
  /** The lines these timetables run, as the gate compares them. */
  lines: string[];
}

/** How far either side of the read week to look at how the timetables normally run. */
const LOOK_DAYS = 120;
/**
 * A timetable counts only with at least this share of the date's trips. Small services that share a date now and then are
 * ordinary: over 630 feeds in six weeks, the largest such pair had 3%, and the two real stacks had 32% and 42%.
 */
const MIN_TRIP_SHARE = 0.1;
/** Each must run without the other on at least this many dates, and on more dates than they share. */
const MIN_DATES_APART = 3;
/** At least this share of the smaller one's trips is on lines the larger runs too. */
const MIN_SHARED_LINES = 0.5;
/** CIV-6366: a day of the week a timetable normally runs is one it runs on at least this share of its most-run day's dates. */
const NORMAL_DAY_SHARE = 0.5;

/** The stacks on the read week's dates, one entry per set of timetables. A base service with an extra on top is none: the extra never runs alone. Pure. */
export function stackedTimetables(input: {
  calendar: readonly GtfsCalendar[];
  calendarDates: readonly GtfsCalendarDate[];
  trips: ReadonlyArray<{ route_id: string; service_id: string }>;
  routes: ReadonlyArray<{ route_id: string; route_short_name?: string }>;
  /** The dates the week was read from (null for a day left out). */
  weekDates: readonly (string | null)[];
}): StackedTimetables[] {
  const week = [...new Set(input.weekDates.filter((d): d is string => !!d))].sort().map(dayNumber);
  if (week.length === 0) return [];
  const lineOf = new Map(input.routes.map(r => [r.route_id, lineKeyOf({ routeId: r.route_id, routeShortName: r.route_short_name })]));
  const linesOf = new Map<string, Map<string, number>>();
  const tripsOf = new Map<string, number>();
  for (const t of input.trips) {
    const lines = linesOf.get(t.service_id) ?? linesOf.set(t.service_id, new Map()).get(t.service_id)!;
    const line = lineOf.get(t.route_id) ?? t.route_id;
    lines.set(line, (lines.get(line) ?? 0) + 1);
    tripsOf.set(t.service_id, (tripsOf.get(t.service_id) ?? 0) + 1);
  }
  const { rows, changesByDay } = calendarRowsAndChanges(input.calendar, input.calendarDates);
  const trips = (id: string) => tripsOf.get(id) ?? 0;
  const runningOn = (n: number) => runningServices(rows, changesByDay, n).filter(id => trips(id) > 0);
  const totalOf = (ids: readonly string[]) => totalDepartures(ids.map(trips));
  const largeOn = new Map(week.map(n => {
    const ids = runningOn(n);
    const floor = totalOf(ids) * MIN_TRIP_SHARE;
    return [n, ids.filter(id => trips(id) >= floor)] as const;
  }));
  if (![...largeOn.values()].some(ids => ids.length > 1)) return [];

  const around: Array<Set<string>> = [];
  const firstAround = week[0] - LOOK_DAYS;
  for (let n = firstAround; n <= week[week.length - 1] + LOOK_DAYS; n++) around.push(new Set(runningOn(n)));
  /** The days of the week a timetable normally runs over the look-around dates (CIV-6366: the hold names it by them). */
  const usualDays = (id: string): number[] => {
    const byDay = [0, 0, 0, 0, 0, 0, 0];
    around.forEach((on, i) => { if (on.has(id)) byDay[dayIndex(firstAround + i)]++; });
    const most = Math.max(...byDay);
    return byDay.flatMap((n, day) => (most > 0 && n >= most * NORMAL_DAY_SHARE ? [day] : []));
  };
  const memo = new Map<string, boolean>();
  const replaceEachOther = (a: string, b: string): boolean => {
    const key = `${a}\t${b}`;
    const known = memo.get(key);
    if (known != null) return known;
    const [small, large] = trips(a) < trips(b) ? [a, b] : [b, a];
    const shared = totalDepartures([...linesOf.get(small)!].map(([line, n]) => (linesOf.get(large)!.has(line) ? n : 0)));
    let together = 0, onlyA = 0, onlyB = 0;
    for (const on of around) {
      if (on.has(a) && on.has(b)) together++;
      else if (on.has(a)) onlyA++;
      else if (on.has(b)) onlyB++;
    }
    const apart = Math.min(onlyA, onlyB);
    const result = shared >= trips(small) * MIN_SHARED_LINES && apart >= MIN_DATES_APART && apart > together;
    memo.set(key, result);
    return result;
  };

  const found = new Map<string, StackedTimetables>();
  for (const [n, ids] of largeOn) {
    const stacked = ids.filter(a => ids.some(b => a !== b && replaceEachOther(...([a, b].sort() as [string, string]))));
    if (stacked.length === 0) continue;
    const total = totalOf(runningOn(n));
    const key = stacked.join('\t');
    const entry = found.get(key);
    if (entry) {
      entry.dates.push(ymdOf(n));
      entry.trips = Math.max(entry.trips, total);
      continue;
    }
    found.set(key, {
      dates: [ymdOf(n)],
      timetables: stacked.map(id => ({ id, trips: trips(id), days: usualDays(id) })).sort((a, b) => b.trips - a.trips || a.id.localeCompare(b.id)),
      trips: total,
      lines: [...new Set(stacked.flatMap(id => [...linesOf.get(id)!.keys()]))].sort(),
    });
  }
  return [...found.values()];
}
