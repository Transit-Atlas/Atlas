/**
 * CIV-6069: the routes on a temporary schedule this week (a holiday week, a school break, a short shutdown), so the route
 * card can say so and until when. Read from the agency's own file: the day the card shows against the same weekday in the weeks
 * around it, so a Wednesday is never compared with a Monday.
 */
import type { DayType } from '../types/gtfs.js';
import { DAY_TYPES, WEEKDAYS } from '../shared/rules/days.js';
import { lineKeyOf } from './dropGuard.js';
import { pickRepresentativeWeekday, ROUTE_FULL_WEEK_MIN_WEEKDAYS } from './representativeWeekday.js';
import { dayNumber, HOLIDAY_WEEK_TRIP_SHARE, MIN_NEW_PERIOD_WEEKS, WINDOW_WEEKS_AFTER, ymdOf } from './service-days/days.js';
import type { TemporaryWeekend } from '../shared/feedAvailability.js';
import { isHolidayWeekday, isPublicHoliday, weekHasHoliday } from '../shared/publicHolidays.js';
import { lineTripsByDay, mondayOf, type LineService, type LineServiceInput } from './ordinaryService.js';

/** A smaller change than this share of the ordinary trips isn't marked (a trip or two either way: Spokane's 4, 125 and 123). */
export const TEMPORARY_MIN_CHANGE = 0.1;

/** Each day of the week it returns in runs at least this share of its ordinary trips, or the usual service isn't back yet. */
const BACK_MIN_SHARE = 0.9;

/** `until`: the last day (YYYY-MM-DD) before the ordinary service is back. */
export interface TemporaryService { until: string; now: number; ordinary: number }

/**
 * Each line's temporary day types. A day type is temporary when its trips on the day shown differ from the same weekday's ordinary
 * trips, and only for a while:
 * - ordinary service is a count that holds MIN_NEW_PERIOD_WEEKS ordinary weeks in a row (no public holiday in them), the length at
 *   which a change is a timetable of its own; and
 * - fewer ordinary weeks than that lie between it and its return; and
 * - the file itself shows the ordinary service back for a full week: every day of the seven from the return that has service in an
 *   ordinary week has it again, with its ordinary trips or nearly (Ryan, 2026-12-16: where the file ends with the different schedule,
 *   "we don't know what is happening", so nothing is marked; one ordinary day at the end of a file isn't a return either).
 * Where the file starts inside the break, nothing in it tells a break from an old timetable about to be replaced (SEPTA's file from
 * December 20), so it isn't marked. A line with no weekday trips all week, or none on the Saturday or Sunday read, is in it too, with
 * `now` 0: no row to mark, but the agency's own note counts it (CIV-7694: London's Boxing Day leaves out 5 of its 29 Saturday routes). Pure.
 */
export function temporaryServiceByLine(input: LineServiceInput): Record<string, Partial<Record<DayType, TemporaryService>>> {
  const { tripsOn, lines } = lineTripsByDay(input);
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
  /**
   * Whether the seven days from `back` are an ordinary week: each has service where the same weekday of the ordinary week that starts
   * on `usualMonday` (the last one before the break) had it, and the line's own days run their ordinary trips, or nearly
   * (`share`: the returning timetable's trips against the earlier one's, where it is a new one). A public holiday says nothing either way.
   */
  const backForAWeek = (line: string, type: DayType, back: number, usualMonday: number, share: number): boolean => {
    for (let d = back; d < back + 7; d++) {
      const usual = valueOn(line, usualMonday + d - dayNumber(mondayOf(ymdOf(d)))), now = valueOn(line, d);
      if (usual == null || (weekend(d) ? isPublicHoliday(ymdOf(d), input.region) : isHolidayWeekday(ymdOf(d), input.region))) continue;
      if (now == null) return false;
      if ((type === 'Weekday' ? !weekend(d) : d === back) && now < usual * share * BACK_MIN_SHARE) return false;
    }
    return true;
  };
  /** Whether the file has any service on this weekday in the weeks before. */
  const hasEarlier = (day: number) => Array.from({ length: WINDOW_WEEKS_AFTER }, (_, w) => tripsOn(day - 7 * (w + 1)).size).some(n => n > 0);
  const days = input.weekDates.map(d => (d ? dayNumber(d) : null));
  const out: Record<string, Partial<Record<DayType, TemporaryService>>> = {};
  for (const line of lines) {
    const counts = WEEKDAYS.map((_, i) => (days[i] == null ? 0 : tripsOn(days[i]!).get(line) ?? 0));
    const shown = pickRepresentativeWeekday(counts, counts.filter(n => n > 0).length >= ROUTE_FULL_WEEK_MIN_WEEKDAYS);
    // A line out all week (`now` 0) is read on each weekday with service, until one shows it: some run on Fridays only.
    const outAllWeek = counts.every(n => n === 0);
    // CIV-6870: a file that starts part-way through the week before the break has no earlier date for the weekday shown (Kingston's, from
    // Wednesday December 16). Another weekday of the week with the shown day's trips stands in, read against its own earlier date.
    const shownDay = shown == null ? null : days[shown];
    const standIns = shownDay == null || hasEarlier(shownDay) ? [] : days.slice(0, 5).filter((d, i) => d != null && counts[i] === counts[shown!] && hasEarlier(d));
    const weekdays = outAllWeek ? days.slice(0, 5).filter(d => d != null && valueOn(line, d) != null) : [shownDay, ...standIns];
    for (const [type, day] of [...weekdays.map(d => ['Weekday', d]), ['Saturday', days[5]], ['Sunday', days[6]]] as Array<[DayType, number | null | undefined]>) {
      if (day == null || out[line]?.[type]) continue;
      const now = tripsOn(day).get(line) ?? 0;
      if (now === 0 && type === 'Weekday' && !outAllWeek) continue;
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
      if (!before || !after) continue;
      let between = 0;
      for (let w = before.week + 1; w < after.week; w++) if (valueOn(line, day + 7 * w) != null && !inHolidayWeek(day + 7 * w)) between++;
      if (between >= MIN_NEW_PERIOD_WEEKS) continue;
      const ordinary = after.trips;
      if (ordinary === 0 || Math.abs(now - ordinary) < ordinary * TEMPORARY_MIN_CHANGE) continue;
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
      }
      if (!backForAWeek(line, type, back, dayNumber(mondayOf(ymdOf(day + 7 * before.week))), after.trips / before.trips)) continue;
      // A public holiday at the start of the week it returns in is no day of the temporary schedule.
      if (type === 'Weekday') while (!weekend(back - 1) && valueOn(line, back - 1) == null && mondayOf(ymdOf(back - 1)) === mondayOf(ymdOf(back))) back--;
      const last = ymdOf(type === 'Weekday' ? back - 1 : back - 7 + (type === 'Saturday' ? 1 : 0));
      (out[line] ??= {})[type] = { until: `${last.slice(0, 4)}-${last.slice(4, 6)}-${last.slice(6)}`, now, ordinary };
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
    // A Saturday or Sunday the line is out has no trips of its own: a row there was read from another date (CIV-7694).
    if (!found || (found.now === 0 && p.day !== 'Weekday')) continue;
    p.temporaryService = true;
    p.temporaryUntil = found.until;
    marked.add(line);
  }
  return marked.size;
}

/** At least this share of the lines an agency usually runs that day affected, and the agency itself says it is on a temporary schedule. */
export const AGENCY_TEMPORARY_SHARE = 0.5;

/**
 * CIV-6069: the agency-wide note for one day type: at least half of the lines it usually runs that day are on a temporary schedule or
 * out for it (`lines`: each such line's last day). Saturday and Sunday follow the weekday rule (CIV-7694). A line out for a season or for good isn't one. Null when too few lines are affected, or no last day is
 * shared by at least half of them: the note always has its date.
 */
export function agencyTemporaryService(
  lines: Readonly<Record<string, string>>,
  ordinaryService: Readonly<Record<string, LineService>>,
  day: DayType = 'Weekday',
): { until: string } | null {
  const usual = Object.keys(ordinaryService).filter(line => ordinaryService[line].ordinary[DAY_TYPES.indexOf(day)] > 0);
  const ends = usual.filter(line => line in lines).map(line => lines[line]);
  if (ends.length === 0 || ends.length < usual.length * AGENCY_TEMPORARY_SHARE) return null;
  const counts = new Map<string, number>();
  for (const end of ends) counts.set(end, (counts.get(end) ?? 0) + 1);
  const [until, n] = [...counts].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0];
  return n * 2 >= ends.length ? { until } : null;
}

/** Each day type's lines from temporaryServiceByLine with their last day, as agencyTemporaryService reads them. */
export type TemporaryLines = Partial<Record<DayType, Record<string, string>>>;
export function temporaryLinesByDay(temporary: Readonly<Record<string, Partial<Record<DayType, TemporaryService>>>>): TemporaryLines {
  const out: TemporaryLines = {};
  for (const [line, days] of Object.entries(temporary)) for (const [day, found] of Object.entries(days) as Array<[DayType, TemporaryService]>) (out[day] ??= {})[line] = found.until;
  return out;
}

/** CIV-7694: the last day of the agency's temporary Saturday and Sunday schedules, each by agencyTemporaryService's rule; null when neither is on one. */
export function agencyTemporaryWeekend(lines: TemporaryLines, ordinaryService: Readonly<Record<string, LineService>>): TemporaryWeekend | null {
  const found = (['Saturday', 'Sunday'] as const).flatMap(day => {
    const on = agencyTemporaryService(lines[day] ?? {}, ordinaryService, day);
    return on ? [[day, on.until] as const] : [];
  });
  return found.length ? Object.fromEntries(found) : null;
}
