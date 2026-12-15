// CIV-6050: a school break long enough to be its own timetable (a university's December), and whether the map shows it.
import { DAY_NAMES, dayNumber, dayIndex, ymdOf } from './days.js';
import { neverUsual } from './publicHolidays.js';
import { buildServiceDayTable } from './table.js';
import { tripsOf } from './anchorWeek.js';
import { median } from '../../shared/segmentStats.js';
import { type ServiceDayTableInput } from './types.js';
import { type ServiceWeek } from './serviceWeek.js';

/**
 * Ryan's pick on CIV-6050, the one line to change. true: the normal week at Christmas, and a school break as it runs.
 * false: always the normal week, so a break is read from the last week before it.
 */
export const SCHOOL_BREAKS_READ_AS_THEY_RUN: boolean = false;

/** A week is a break when its usual weekday has at most this share of the trips of the weeks on both sides of it. */
const BREAK_TRIP_SHARE = 0.95;
/** The longest a break may last, in weeks from the last normal week to the first one after; a summer timetable is longer. */
const MAX_BREAK_WEEKS = 8;

/**
 * The Friday of the last normal week before the break the picked week belongs to, or null when it isn't in one. The
 * feed itself has to show the fuller weeks on both sides: a feed that starts during the break can't be judged.
 */
export function weekBeforeBreak(input: Pick<ServiceDayTableInput, 'calendar' | 'calendarDates' | 'trips' | 'anchor'>, week: ServiceWeek): string | null {
  const weekdays = DAY_NAMES.slice(0, 5).map(day => week.dates[day]).filter((d): d is string => d != null);
  if (weekdays.length === 0) return null;
  const table = buildServiceDayTable({ ...input, daysBefore: 7 * MAX_BREAK_WEEKS });
  const byDate = new Map(table.days.map(d => [d.date, tripsOf(d)]));
  const read = median(weekdays.map(d => byDate.get(d)).filter((n): n is number => n != null));
  if (!read) return null;
  const fuller = (monday: number): boolean => {
    const trips = [0, 1, 2, 3, 4].map(i => ymdOf(monday + i)).filter(d => !neverUsual(d)).map(d => byDate.get(d)).filter((n): n is number => n != null);
    const usual = trips.length >= 3 ? median(trips) : null;
    return usual != null && read <= usual * BREAK_TRIP_SHARE;
  };
  const anchor = dayNumber(input.anchor);
  const monday = anchor - dayIndex(anchor);
  if (fuller(monday)) return null;
  const weeks = Array.from({ length: MAX_BREAK_WEEKS }, (_, i) => i + 1);
  const before = weeks.find(i => fuller(monday - 7 * i));
  const after = weeks.find(i => fuller(monday + 7 * i));
  return before == null || after == null || before + after > MAX_BREAK_WEEKS ? null : ymdOf(monday - 7 * before + 4);
}
