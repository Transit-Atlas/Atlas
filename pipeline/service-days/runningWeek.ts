// CIV-6050: the week that is running on the anchor, as it runs. No vote between weeks.
import { MIN_WEEK_TRIP_SHARE, signatureTrips } from './anchors.js';
import { WEEKDAYS } from '../../shared/rules/days.js';
import { DAY_NAMES, dayIndex, dayNumber, ymdOf } from './days.js';
import { isHolidayWeekday } from '../../shared/publicHolidays.js';
import { type ServiceWeek, type SkippedDate } from './serviceWeek.js';
import { type ServiceDay, type ServiceDayTable } from './types.js';

/** Trips on a table day. */
export const tripsOf = (c: ServiceDay): number => signatureTrips(c.signature);

/**
 * The Monday-Sunday week holding the table's anchor, each day as the feed runs it (Ryan, 2026-12-15: "Show what's running
 * that week"), or null when nothing runs in it (a pause between seasons, or a feed that starts later or has ended): the
 * caller then reads the nearest service, as before. A timetable that changes inside the
 * week is read as it runs too, the old one's days and the new one's. Two kinds of day are not read as they stand:
 *
 * 1. A weekday that is a public holiday in the agency's region is left out (Ryan, 2026-12-15: "No it should count as a
 *    holiday"), and the weekday is the week's other days. One the feed runs as an ordinary same weekday stays in: its
 *    service is no holiday's, and a Monday-only route keeps its day. So does one that runs as two or more of this week's own
 *    ordinary weekdays do (St-Lévis, Monday December 28: the break's weekday, not a Boxing Day service); one alone could be
 *    Christmas Eve's short day. One the file doesn't reach is left out too (a file ending
 *    December 31 read January 1 from December 18, and Lafayette's routes out for the break came back on Friday). Saturday and
 *    Sunday are read as they run.
 * 2. A day the file doesn't cover (it starts or ends within the week) reads the nearest same weekday of a week that runs as
 *    this one does on every weekday both have, else, for a weekday, this week's own nearest: never a week with other service.
 */
export function runningWeekOf(table: ServiceDayTable, region?: string | null): ServiceWeek | null {
  const all = [...(table.history ?? []), ...table.days];
  if (all.length === 0) return null;
  const anchor = dayNumber(table.anchor);
  const monday = anchor - dayIndex(anchor);
  const byNumber = new Map(all.map(c => [dayNumber(c.date), c]));
  const own = DAY_NAMES.map((_, i) => byNumber.get(monday + i) ?? null);
  if (!own.some(c => c && c.signature !== '')) return null;

  const holiday = (c: ServiceDay): boolean => {
    const n = dayNumber(c.date);
    if (dayIndex(n) >= WEEKDAYS.length || !isHolidayWeekday(c.date, region)) return false;
    if (c.signature === '') return true;
    const runsAs = (o: ServiceDay | null): boolean => !!o && o !== c && o.signature === c.signature && !isHolidayWeekday(o.date, region);
    if (own.slice(0, WEEKDAYS.length).filter(runsAs).length >= 2) return false;
    return !all.some(o => dayIndex(dayNumber(o.date)) === dayIndex(n) && runsAs(o));
  };

  // A file can list a sliver of service before its timetable starts, so its first day is the first at MIN_WEEK_TRIP_SHARE of the busiest.
  const floor = Math.max(...all.map(tripsOf)) * MIN_WEEK_TRIP_SHARE;
  const first = dayNumber(all.find(c => tripsOf(c) >= floor)!.date);
  const covered = (n: number) => byNumber.has(n) && !(first > n && first > monday && first < monday + 7);

  // This week's own ordinary weekdays, and whether another week runs the same on each of them it has.
  const ownWeekdays = WEEKDAYS.map((_, d) => monday + d).filter(n => covered(n) && byNumber.get(n)!.signature !== '' && !isHolidayWeekday(ymdOf(n), region));
  const sameWeek = (start: number): boolean => {
    const both = ownWeekdays.filter(n => { const o = start + (n - monday); return covered(o) && !isHolidayWeekday(ymdOf(o), region); });
    return both.length > 0 && both.every(n => byNumber.get(n)!.signature === byNumber.get(start + (n - monday))!.signature);
  };

  const substituted: ServiceWeek['substituted'] = [];
  const skipped: SkippedDate[] = [];
  const cells = DAY_NAMES.map((day, d): ServiceDay | null => {
    const n = monday + d;
    const c = own[d];
    const outside = !covered(n);
    if (outside ? d < WEEKDAYS.length && isHolidayWeekday(ymdOf(n), region) : c && holiday(c)) {
      skipped.push({ date: ymdOf(n), day, reason: 'holiday', detail: `a public holiday ${outside ? 'outside the file' : `with ${tripsOf(c!)} trips`}, left out of the weekday` });
      return null;
    }
    if (!outside) return c;
    const options = all.filter(o => {
      const k = dayNumber(o.date);
      return dayIndex(k) === d && k !== n && covered(k) && !isHolidayWeekday(o.date, region);
    }).sort((a, b) => Math.abs(dayNumber(a.date) - n) - Math.abs(dayNumber(b.date) - n) || dayNumber(b.date) - dayNumber(a.date));
    if (d < WEEKDAYS.length) {
      const alike = options.find(o => sameWeek(dayNumber(o.date) - d));
      const nearest = ownWeekdays.length ? ownWeekdays.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a)) : null;
      const stand = alike ?? (nearest == null ? options[0] : byNumber.get(nearest)!);
      if (!stand) return c;
      substituted.push(day);
      skipped.push({ date: ymdOf(n), day, reason: 'not-covered', detail: `outside the file; read ${stand.date} instead` });
      return stand;
    }
    if (!options[0]) return c;
    substituted.push(day);
    skipped.push({ date: ymdOf(n), day, reason: 'not-covered', detail: `outside the file; read ${options[0].date} instead` });
    return options[0];
  });
  const entries = <T>(f: (c: ServiceDay | null) => T) => Object.fromEntries(DAY_NAMES.map((day, i) => [day, f(cells[i])])) as Record<(typeof DAY_NAMES)[number], T>;
  const dated = own.filter((c): c is ServiceDay => c != null);
  return {
    weekStart: ymdOf(monday),
    dates: entries(c => c?.date ?? null),
    services: entries(c => c?.services ?? []),
    substituted,
    period: { start: dated[0].date, end: dated[dated.length - 1].date },
    votes: entries(c => (c ? { signature: c.signature, weeks: 1, of: 1 } : null)),
    skipped,
  };
}
