/**
 * CIV-6069: the routes on a temporary schedule this week (a holiday week, a school break, a short shutdown), so the route
 * card can say so and until when. Read from the agency's own file: the day the card shows against the same weekday in the weeks
 * around it, so a Wednesday is never compared with a Monday.
 */
import type { GtfsCalendar, GtfsCalendarDate, DayType } from '../types/gtfs.js';
import { WEEKDAYS } from '../shared/rules/days.js';
import { lineKeyOf } from './dropGuard.js';
import { pickRepresentativeWeekday, ROUTE_FULL_WEEK_MIN_WEEKDAYS } from './representativeWeekday.js';
import { calendarRowsAndChanges, dayNumber, HOLIDAY_WEEK_TRIP_SHARE, MIN_NEW_PERIOD_WEEKS, runningServices, WINDOW_WEEKS_AFTER, ymdOf } from './service-days/days.js';
import { isHolidayWeekday, isPublicHoliday, weekHasHoliday } from './service-days/publicHolidays.js';
import { mondayOf, type LineService } from './ordinaryService.js';

/** A smaller change than this share of the ordinary trips isn't marked (a trip or two either way: Spokane's 4, 125 and 123). */
export const TEMPORARY_MIN_CHANGE = 0.1;

/** `until`: the last day (YYYY-MM-DD) before the ordinary service is back; left out where the file doesn't show it coming back. */
export interface TemporaryService { until?: string; now: number; ordinary: number }

/**
 * Each line's temporary day types. A day type is temporary when its trips on the day shown differ from the same weekday's ordinary
 * trips, and only for a while:
 * - ordinary service is a count that holds MIN_NEW_PERIOD_WEEKS ordinary weeks in a row (no public holiday in them), the length at
 *   which a change is a timetable of its own; and
 * - fewer ordinary weeks than that lie between it and its return (or the file's end, where it doesn't return).
 * Where the file starts inside the break, nothing in it tells a break from an old timetable about to be replaced (SEPTA's file from
 * December 20), so it isn't marked. A line with no weekday trips all week is in it too, with `now` 0: no row to mark, but the
 * agency's own note counts it. Pure.
 */
export function temporaryServiceByLine(input: {
  calendar: readonly GtfsCalendar[];
  calendarDates: readonly GtfsCalendarDate[];
  trips: ReadonlyArray<{ route_id: string; service_id: string }>;
  routes: ReadonlyArray<{ route_id: string; route_short_name?: string }>;
  /** The read week: Monday first, null for a day left out. */
  weekDates: readonly (string | null)[];
  region?: string | null;
}): Record<string, Partial<Record<DayType, TemporaryService>>> {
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
  const holidayWeek = new Map<number, boolean>();
  const inHolidayWeek = (day: number): boolean => {
    const monday = dayNumber(mondayOf(ymdOf(day)));
    return holidayWeek.get(monday) ?? (holidayWeek.set(monday, weekHasHoliday(ymdOf(monday), input.region)), holidayWeek.get(monday)!);
  };
  const weekend = (day: number) => [0, 6].includes(new Date(Date.UTC(+ymdOf(day).slice(0, 4), +ymdOf(day).slice(4, 6) - 1, +ymdOf(day).slice(6, 8))).getUTCDay());
  /** A line's trips on a date; null for a public holiday, or a day the file has no service at all. */
  const valueOn = (line: string, day: number): number | null => {
    const ymd = ymdOf(day);
    if (weekend(day) ? isPublicHoliday(ymd, input.region) : isHolidayWeekday(ymd, input.region)) return null;
    const trips = tripsOn(day);
    return trips.size ? trips.get(line) ?? 0 : null;
  };
  const days = input.weekDates.map(d => (d ? dayNumber(d) : null));
  const lines = new Set([...perService.values()].flatMap(l => [...l.keys()]));
  const out: Record<string, Partial<Record<DayType, TemporaryService>>> = {};
  for (const line of lines) {
    const counts = WEEKDAYS.map((_, i) => (days[i] == null ? 0 : tripsOn(days[i]!).get(line) ?? 0));
    const shown = pickRepresentativeWeekday(counts, counts.filter(n => n > 0).length >= ROUTE_FULL_WEEK_MIN_WEEKDAYS);
    // A line out all week (`now` 0) is read on each weekday with service, until one shows it: some run on Fridays only.
    const outAllWeek = counts.every(n => n === 0);
    const weekdays = outAllWeek ? days.slice(0, 5).filter(d => d != null && valueOn(line, d) != null) : [shown == null ? null : days[shown]];
    for (const [type, day] of [...weekdays.map(d => ['Weekday', d]), ['Saturday', days[5]], ['Sunday', days[6]]] as Array<[DayType, number | null | undefined]>) {
      if (day == null || out[line]?.[type]) continue;
      const now = tripsOn(day).get(line) ?? 0;
      if (now === 0 && !(type === 'Weekday' && outAllWeek)) continue;
      /** The nearest count other than now's that holds long enough, from the day shown outwards: its first week, or null. */
      const settled = (step: 1 | -1, same?: number): { week: number; trips: number } | null => {
        for (let w = step; Math.abs(w) <= WINDOW_WEEKS_AFTER; w += step) {
          const v = valueOn(line, day + 7 * w);
          if (v == null || v === now) continue;
          let held = 0;
          for (let x = w; Math.abs(x) <= 2 * WINDOW_WEEKS_AFTER; x += step) {
            const n = valueOn(line, day + 7 * x);
            if (n != null && n !== v) break;
            if (n != null && !inHolidayWeek(day + 7 * x)) held++;
          }
          if (held >= MIN_NEW_PERIOD_WEEKS || (v === same && held > 0)) return { week: w, trips: v };
        }
        return null;
      };
      const first = settled(-1), next = settled(1, first?.trips);
      // What comes after is the ordinary service back only where it's about as much: a file's last leftover trips aren't.
      const after = first && next && next.trips < first.trips * HOLIDAY_WEEK_TRIP_SHARE ? null : next;
      // A file that starts a week or two before the break still proves it, where those weeks run the count that comes back.
      const before = first ?? (after && settled(-1, after.trips));
      if (!before) continue;
      let between = 0;
      for (let w = before.week + 1; w < (after?.week ?? WINDOW_WEEKS_AFTER + 1); w++) if (valueOn(line, day + 7 * w) != null && !inHolidayWeek(day + 7 * w)) between++;
      if (between >= MIN_NEW_PERIOD_WEEKS) continue;
      const ordinary = (after ?? before)!.trips;
      if (ordinary === 0 || Math.abs(now - ordinary) < ordinary * TEMPORARY_MIN_CHANGE) continue;
      let until: string | undefined;
      if (after) {
        let back = day + 7 * after.week;
        if (type === 'Weekday') {
          // The return can fall on an earlier weekday than the one shown: back to the first day that runs its ordinary trips.
          for (let d = back - 1; d > day; d--) {
            if (weekend(d)) continue;
            const v = valueOn(line, d);
            // The same weekday a week on, or the week after where that one is a public holiday.
            if (v == null || v !== (valueOn(line, d + 7) ?? valueOn(line, d + 14))) break;
            back = d;
          }
          // A public holiday at the start of the week it returns in is no day of the temporary schedule.
          while (!weekend(back - 1) && valueOn(line, back - 1) == null && mondayOf(ymdOf(back - 1)) === mondayOf(ymdOf(back))) back--;
          until = ymdOf(back - 1);
        } else until = ymdOf(back - 7 + (type === 'Saturday' ? 1 : 0));
        until = `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6)}`;
      }
      (out[line] ??= {})[type] = { ...(until ? { until } : {}), now, ordinary };
    }
  }
  return out;
}

/** CIV-6069: marks each route row of a temporary day type; the card and the map's tiles read the two flat fields. Returns how many lines. */
export function markTemporaryRoutes(
  features: ReadonlyArray<{ properties: Record<string, unknown> }>,
  temporary: Readonly<Record<string, Partial<Record<DayType, TemporaryService>>>>,
): number {
  const marked = new Set<string>();
  for (const { properties: p } of features) {
    if (p.stopId != null) continue;
    const line = lineKeyOf({ routeId: String(p.routeId ?? ''), routeShortName: p.routeShortName as string | undefined });
    const found = temporary[line]?.[p.day as DayType];
    if (!found) continue;
    p.temporaryService = true;
    if (found.until) p.temporaryUntil = found.until;
    marked.add(line);
  }
  return marked.size;
}

/** At least this share of an agency's usual weekday lines affected, and the agency itself says it is on a temporary schedule. */
export const AGENCY_TEMPORARY_SHARE = 0.5;

/**
 * CIV-6069: the agency-wide note: at least half of its usual weekday lines are on a temporary schedule or out for it (`weekday`: each
 * such line's last day, null where the file doesn't show it). A line out for a season or for good isn't one. `until` only where at
 * least half of those lines share that last day. Null when too few lines are affected.
 */
export function agencyTemporaryService(
  weekday: Readonly<Record<string, string | null>>,
  ordinaryService: Readonly<Record<string, LineService>>,
): { until: string | null } | null {
  const usual = Object.keys(ordinaryService).filter(line => ordinaryService[line].ordinary[0] > 0);
  const ends = usual.filter(line => line in weekday).map(line => weekday[line]);
  if (ends.length === 0 || ends.length < usual.length * AGENCY_TEMPORARY_SHARE) return null;
  const counts = new Map<string, number>();
  for (const end of ends) if (end) counts.set(end, (counts.get(end) ?? 0) + 1);
  const [until, n] = [...counts].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0] ?? [null, 0];
  return { until: n * 2 >= ends.length ? until : null };
}

/** The weekday half of temporaryServiceByLine, as agencyTemporaryService reads it. */
export const temporaryWeekdays = (temporary: Readonly<Record<string, Partial<Record<DayType, TemporaryService>>>>): Record<string, string | null> =>
  Object.fromEntries(Object.entries(temporary).flatMap(([line, days]) => (days.Weekday ? [[line, days.Weekday.until ?? null]] : [])));
