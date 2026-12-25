/**
 * CIV-7507: what each of the next weeks' dates runs at each agency, so a question about "now" on a holiday isn't answered with
 * the ordinary weekday. Made each morning from the agency's own timetable file (pipeline/serviceDateTable.ts) and served beside
 * the MCP's other files (service-dates.json). Read from the file's own dates, never from a list of holidays. Pure.
 */
import { DAY_TYPES, dayTypeOfDate, type DayType } from './rules/days.js';
import { dayNumber } from './dayNumbers.js';
import { isoDate } from './dateText.js';

/** A route whose trips on a date differ from the day it is set against: its place in `routes`, then [trips, first, last] on the date and on that day (minutes; null with no trips). `halves`: the file writes this route's trips in two parts, so its counts aren't trips. */
export type RouteDiffers = [route: number, trips: number, first: number | null, last: number | null, dayTrips: number, dayFirst: number | null, dayLast: number | null, halves?: 1];
/** One timetable a date can run: nothing (null), or the day type closest to it (its place in DAY_TYPES) and the routes that differ. `other`: more than half its routes differ from every day type. */
export type DatePattern = null | { day: number; differs?: RouteDiffers[]; other?: true };
export interface AgencyServiceDates {
  /** The timetable and read dates it was made from, so a new release keeps the entries that still hold. */
  madeFrom?: string;
  /** The agency's first and last date with a trip, where they fall inside or before the weeks read (YYYYMMDD); absent when the file goes on past them. */
  start?: string; end?: string;
  /** The routes any pattern names: [name, route ids]. */
  routes: Array<[name: string, ids: string[]]>;
  /** Route ids Atlas gives that the file doesn't have, so whether one differs on a date isn't known. */
  unmatched?: string[];
  patterns: DatePattern[];
  /** Each date's place in `patterns`, from the table's first date; -1 where the file has no service on dates both before and after it. */
  dates: number[];
}
export interface ServiceDateTable { from: string; days: number; agencies: Record<string, AgencyServiceDates> }

/** What an agency runs on a date. `unknown`: Atlas can't tell, with the date its timetable ended or starts, or `holiday`, where that is why. */
export type DateService =
  | { kind: 'unknown'; date: string; own: DayType; ended?: string; starts?: string; holiday?: true }
  | { kind: 'none'; date: string; own: DayType }
  | { kind: 'runs'; date: string; own: DayType; day: DayType; other: boolean; unmatched?: readonly string[]; differs: Array<{ name: string; ids: readonly string[] } & Trips & { ordinary: Trips; countsUnsure?: true }> };
interface Trips { trips: number; first: number | null; last: number | null }

/** What the agency runs on `ymd` (YYYYMMDD), from the table; a missing table, agency or date is `unknown`, never the ordinary day. */
export function dateServiceOf(table: ServiceDateTable | null, slug: string, ymd: string): DateService {
  const own = dayTypeOfDate(isoDate(ymd)!);
  const a = table?.agencies[slug];
  const i = table ? dayNumber(ymd) - dayNumber(table.from) : -1;
  const at = a && i >= 0 && i < a.dates.length ? a.dates[i] : -1;
  if (!a || at < 0) return { kind: 'unknown', date: ymd, own, ...(a?.end && a.end < ymd ? { ended: a.end } : {}), ...(a?.start && a.start > ymd ? { starts: a.start } : {}) };
  const p = a.patterns[at];
  if (!p) return { kind: 'none', date: ymd, own };
  return {
    kind: 'runs', date: ymd, own, day: DAY_TYPES[p.day], other: !!p.other, ...(a.unmatched ? { unmatched: a.unmatched } : {}),
    differs: (p.differs ?? []).map(([r, trips, first, last, dayTrips, dayFirst, dayLast, halves]) => ({ name: a.routes[r][0], ids: a.routes[r][1], trips, first, last, ordinary: { trips: dayTrips, first: dayFirst, last: dayLast }, ...(halves ? { countsUnsure: true as const } : {}) })),
  };
}

/**
 * A public holiday the file lists as just its ordinary day may only be missing from the file: Votran, Winston-Salem and Davenport
 * run nothing on December 25, 2026, and their files don't say so. Atlas can't tell then (Strategy, 2026-12-25). Anything else the file lists for the date is the answer.
 */
export const heldOnHoliday = (s: DateService, isHoliday: (ymd: string) => boolean): DateService =>
  s.kind === 'runs' && s.day === s.own && !s.other && !s.differs.length && isHoliday(s.date) ? { kind: 'unknown', date: s.date, own: s.own, holiday: true } : s;

/** An agency's entry in a table that starts `by` days later: the days gone by dropped, nothing made up at the end (a date past it can't be told). */
export const datesFrom = (a: AgencyServiceDates, by: number): AgencyServiceDates => ({ ...a, dates: by >= 0 ? a.dates.slice(by) : [...Array.from({ length: -by }, () => -1), ...a.dates] });
