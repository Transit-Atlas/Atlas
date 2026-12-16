// CIV-6050: the week that is running on the anchor, as it runs. No vote between weeks.
import { MIN_WEEK_TRIP_SHARE, signatureTrips } from './anchors.js';
import { WEEKDAYS } from '../../shared/rules/days.js';
import { DAY_NAMES, dayIndex, dayNumber, ymdOf } from './days.js';
import { changeWeeks, weekGrid } from './periods.js';
import { isHolidayWeekday } from './publicHolidays.js';
import { type ServiceWeek, type SkippedDate } from './serviceWeek.js';
import { type ServiceDay, type ServiceDayTable } from './types.js';

/** Trips on a table day. */
export const tripsOf = (c: ServiceDay): number => signatureTrips(c.signature);

/**
 * The Monday-Sunday week holding the table's anchor, each day as the feed runs it (Ryan, 2026-12-15: "Show what's running
 * that week"), or null when nothing runs in it (a pause between seasons, or a feed that starts later or has ended): the
 * caller then reads the nearest service, as before. Three kinds of day are not read as they stand:
 *
 * 1. A weekday that is a public holiday in the agency's region is left out (Ryan, 2026-12-15: "No it should count as a
 *    holiday"), and the weekday is the week's other days. One the feed runs as an ordinary same weekday stays in: its
 *    service is no holiday's, and a Monday-only route keeps its day. Saturday and Sunday are read as they run.
 * 2. A day the file doesn't cover (it starts or ends within the week) reads the nearest same weekday it does cover.
 * 3. A day on the other side of a timetable change within the week (one that lasts, by the period split's own test) reads
 *    the nearest same weekday of the timetable running on the anchor.
 */
export function runningWeekOf(table: ServiceDayTable, region?: string | null): ServiceWeek | null {
  const all = [...(table.history ?? []), ...table.days];
  if (all.length === 0) return null;
  const anchor = dayNumber(table.anchor);
  const anchorDay = dayIndex(anchor);
  const monday = anchor - anchorDay;
  const byNumber = new Map(all.map(c => [dayNumber(c.date), c]));
  const own = DAY_NAMES.map((_, i) => byNumber.get(monday + i) ?? null);
  if (!own.some(c => c && c.signature !== '')) return null;

  const holiday = (c: ServiceDay): boolean => {
    const n = dayNumber(c.date);
    if (dayIndex(n) >= WEEKDAYS.length || !isHolidayWeekday(c.date, region)) return false;
    return !all.some(o => o !== c && dayIndex(dayNumber(o.date)) === dayIndex(n) && o.signature === c.signature && o.signature !== '' && !isHolidayWeekday(o.date, region));
  };

  // A file can list a sliver of service before its timetable starts, so its first day is the first at MIN_WEEK_TRIP_SHARE of the busiest.
  const floor = Math.max(...all.map(tripsOf)) * MIN_WEEK_TRIP_SHARE;
  const first = dayNumber(all.find(c => tripsOf(c) >= floor)!.date);
  const covered = (n: number) => byNumber.has(n) && !(first > n && first > monday && first < monday + 7);

  // The week each day of the week changes timetable for good, if it does this week or next.
  const grid = weekGrid({ ...table, days: all });
  const w = (monday - grid.mondays[0]) / 7;
  const changes = DAY_NAMES.map((_, d) => changeWeeks(grid, d));
  const same = (n: number) => { const a = byNumber.get(n), b = byNumber.get(n - 7); return !!a && !!b && a.signature === b.signature && a.services.join() === b.services.join(); };
  // The anchor's own timetable started before this week when every day up to it runs as it did a week earlier.
  const notStarted = !changes[anchorDay].has(w) && Array.from({ length: anchorDay + 1 }, (_, i) => monday + i).every(n => same(n));

  const substituted: ServiceWeek['substituted'] = [];
  const skipped: SkippedDate[] = [];
  const cells = DAY_NAMES.map((day, d): ServiceDay | null => {
    const n = monday + d;
    const c = own[d];
    if (c && holiday(c)) {
      skipped.push({ date: c.date, day, reason: 'holiday', detail: `a public holiday with ${tripsOf(c)} trips, left out of the weekday` });
      return null;
    }
    const later = d > anchorDay && notStarted && changes[d].has(w);
    const earlier = d < anchorDay && changes[anchorDay].has(w) && changes[d].has(w + 1);
    if (covered(n) && !later && !earlier) return c;
    // Before the anchor's timetable ended, or after it started; a day the file doesn't cover can read either way.
    const options = all.filter(o => {
      const k = dayNumber(o.date);
      if (dayIndex(k) !== d || k === n || !covered(k) || isHolidayWeekday(o.date, region)) return false;
      return later ? k < n : earlier ? k > n : true;
    }).sort((a, b) => Math.abs(dayNumber(a.date) - n) - Math.abs(dayNumber(b.date) - n) || dayNumber(b.date) - dayNumber(a.date));
    if (!options[0]) return c;
    substituted.push(day);
    skipped.push({ date: ymdOf(n), day, reason: later || earlier ? 'period-change' : 'not-covered', detail: `${later || earlier ? 'another timetable' : 'outside the file'}; read ${options[0].date} instead` });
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
