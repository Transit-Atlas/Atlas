// CIV-6050: whether the running week is a break (school, campus, a short shutdown), so History saves nothing from it.
import { WEEKDAYS } from '../../shared/rules/days.js';
import { calendarRowsAndChanges, dayNumber, HOLIDAY_WEEK_TRIP_SHARE, MIN_NEW_PERIOD_WEEKS, runningServices, WINDOW_WEEKS_AFTER, ymdOf } from './days.js';
import { lineKeyOf } from '../dropGuard.js';
import type { ListingRoutes } from './listingEnd.js';
import { weekHasHoliday } from '../../shared/publicHolidays.js';
import type { ServiceWeek } from './serviceWeek.js';
import type { ServiceDayTableInput } from './types.js';

/**
 * A week is a break when a weekday line is out, or thin (under HOLIDAY_WEEK_TRIP_SHARE of its trips), only for a while:
 * - the gap around this week holds no MIN_NEW_PERIOD_WEEKS ordinary weeks in a row, the length at which a change counts as a
 *   timetable of its own (a summer is a season, and is saved), or, where the file has no full week on one side, that many in
 *   all (a line that only starts later is on no break); and
 * - the full service on one side of the gap holds that long itself, so a line that keeps coming and going can't hold History
 *   back for months: every break is next to ordinary weeks that are saved.
 * Ordinary weeks are those with no public holiday of the region that the file covers Monday to Friday. Lines, not route ids: a
 * new timetable can give new ids. No vote is read: after two weeks or more of a break, the vote picks the break (NC State).
 * Known miss: a file that starts inside a break of three ordinary weeks or more can't be told from a line that starts later,
 * so that break is saved.
 */
export function isBreakWeek(running: ServiceWeek, input: Pick<ServiceDayTableInput, 'calendar' | 'calendarDates' | 'trips'> & { routes?: ListingRoutes; region?: string | null }): boolean {
  const lineOf = new Map((input.routes ?? []).map(r => [r.route_id, lineKeyOf({ routeId: r.route_id, routeShortName: r.route_short_name })]));
  const perService = new Map<string, Map<string, number>>();
  for (const t of input.trips) {
    const routes = perService.get(t.service_id) ?? perService.set(t.service_id, new Map<string, number>()).get(t.service_id)!;
    const line = lineOf.get(t.route_id) ?? t.route_id;
    routes.set(line, (routes.get(line) ?? 0) + 1);
  }
  /** Each route's trips on its busiest of some days. */
  const busiest = (days: ReadonlyArray<readonly string[]>): Map<string, number> => {
    const out = new Map<string, number>();
    for (const services of days) {
      const day = new Map<string, number>();
      for (const id of services) for (const [route, n] of perService.get(id) ?? []) day.set(route, (day.get(route) ?? 0) + n);
      for (const [route, n] of day) out.set(route, Math.max(out.get(route) ?? 0, n));
    }
    return out;
  };
  const { rows, changesByDay } = calendarRowsAndChanges([...input.calendar], [...input.calendarDates]);
  const monday = dayNumber(running.weekStart!);
  // Week by week around this one: each route's trips, or null for a week that says nothing (a holiday in it, or not covered).
  const weeks = new Map<number, Map<string, number> | null>();
  for (let w = -WINDOW_WEEKS_AFTER; w <= WINDOW_WEEKS_AFTER; w++) {
    const start = monday + 7 * w;
    const days = WEEKDAYS.map((_, d) => runningServices(rows, changesByDay, start + d));
    weeks.set(w, w !== 0 && (weekHasHoliday(ymdOf(start), input.region) || days.some(s => s.length === 0)) ? null : busiest(days));
  }
  const now = busiest(WEEKDAYS.map(day => running.services[day]));
  const routes = new Set([...weeks.values()].flatMap(week => [...week?.keys() ?? []]));
  return [...routes].some(route => {
    const full = (w: number) => { const n = weeks.get(w)?.get(route) ?? 0; return n > 0 && (now.get(route) ?? 0) < n * HOLIDAY_WEEK_TRIP_SHARE; };
    let row = 0, longest = 0, all = 0;
    let from = 0, to = 0;
    while (weeks.has(from - 1) && !full(from - 1)) from--;
    while (weeks.has(to + 1) && !full(to + 1)) to++;
    for (let w = from; w <= to; w++) { row = weeks.get(w) ? row + 1 : 0; longest = Math.max(longest, row); all += weeks.get(w) ? 1 : 0; }
    // Ordinary weeks in a row with full service, from a gap's edge outwards (a holiday week says nothing either way).
    const held = (edge: number, step: 1 | -1) => { let n = 0; for (let w = edge; weeks.has(w) && (full(w) || weeks.get(w) == null); w += step) n += full(w) ? 1 : 0; return n; };
    if (Math.max(held(from - 1, -1), held(to + 1, 1)) < MIN_NEW_PERIOD_WEEKS) return false;
    const bothSides = weeks.has(from - 1) && weeks.has(to + 1);
    return (bothSides ? longest : all) < MIN_NEW_PERIOD_WEEKS;
  });
}
