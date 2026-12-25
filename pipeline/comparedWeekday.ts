/**
 * CIV-6866: the weekday a schedule comparison counts a route's trips on. It counted one Wednesday on each side, so a route that runs
 * part of the week (YRT 360, Fridays) read 0 trips. Strategy's rule (2026-12-25): Wednesday, where the route runs then in both weeks
 * read; else a weekday it runs on in both; else each side on its own day, named and never compared.
 */
import { WEEKDAYS, type DayName } from '../shared/rules/days.js';
import type { CountedOn } from '../shared/comparedWeekday.js';
import { representativeIndexByCount } from './representativeWeekday.js';

/** The parts of a route's weekday figures this reads and sets. */
export interface CountedWeekday extends CountedOn {
  trips: number;
  /** Trips on each weekday of the week read that has any. */
  tripsByWeekday?: Partial<Record<DayName, number>>;
}
export interface CountedWeek {
  /** The weekday the side counts trips on. */
  counted: DayName;
  /** Weekdays that say nothing about which days routes run: a public holiday, or a day the pipeline doesn't read as listed. */
  leftOut: readonly DayName[];
}

const daysRun = (d: CountedWeekday | null): DayName[] => WEEKDAYS.filter(day => (d?.tripsByWeekday?.[day] ?? 0) > 0);

/** The usual day of several: the one whose trips are nearest the middle count, ordinary days before left-out ones. */
function usualWeekday(days: readonly DayName[], trips: Partial<Record<DayName, number>>, leftOut: readonly DayName[]): DayName {
  const ordinary = days.filter(day => !leftOut.includes(day));
  const from = ordinary.length ? ordinary : days;
  return from[representativeIndexByCount(from.map(day => trips[day] ?? 0))];
}

/** One route's weekday on both sides, counted on the day the rule picks. A side with no weekday trip in its week is left as it is. */
export function countOnComparedWeekday<D extends CountedWeekday>(before: D | null, after: D | null, weeks: { before: CountedWeek; after: CountedWeek }): { before: D | null; after: D | null } {
  const ranBefore = daysRun(before), ranAfter = daysRun(after);
  const on = (d: D, day: DayName, runsOn?: DayName[]): D => ({ ...d, trips: d.tripsByWeekday![day]!, countedOn: day, ...(runsOn ? { runsOn } : {}) });
  if (!before || !after) {
    const alone = (d: D | null, ran: DayName[], week: CountedWeek) =>
      (!d || !ran.length || ran.includes(week.counted) ? d : on(d, usualWeekday(ran, d.tripsByWeekday!, week.leftOut), ran));
    return { before: alone(before, ranBefore, weeks.before), after: alone(after, ranAfter, weeks.after) };
  }
  if (!ranBefore.length || !ranAfter.length) return { before, after };
  const leftOut = [...weeks.before.leftOut, ...weeks.after.leftOut];
  const ordinary = (days: DayName[]) => days.filter(day => !leftOut.includes(day));
  const differ = ordinary(ranBefore).join() !== ordinary(ranAfter).join();
  if (!differ && ranBefore.includes(weeks.before.counted) && ranAfter.includes(weeks.after.counted)) return { before, after };
  const shared = ranBefore.filter(day => ranAfter.includes(day));
  const day = [weeks.after.counted, weeks.before.counted].find(d => shared.includes(d)) ?? (shared.length ? usualWeekday(shared, after.tripsByWeekday!, leftOut) : null);
  // A week whose only days are left-out ones names them: there is nothing else to say.
  const named = (ran: DayName[]) => (!differ ? undefined : ordinary(ran).length ? ordinary(ran) : ran);
  return {
    before: on(before, day ?? usualWeekday(ranBefore, before.tripsByWeekday!, leftOut), named(ranBefore)),
    after: on(after, day ?? usualWeekday(ranAfter, after.tripsByWeekday!, leftOut), named(ranAfter)),
  };
}
