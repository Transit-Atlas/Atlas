/**
 * CIV-7084 (Atlas-Internal#2216): the week an agency's figures are read from, where one of its weekdays is a public holiday. The
 * map leaves the holiday out of "Weekday" (CIV-6050), so a route whose one weekday it is has no weekday row that week: seven routes
 * that run on Fridays, Galveston's Downtown among them, had only their weekend rows in the week of December 21, 2026.
 */
import { dayIndex, dayNumber, ymdOf } from '../../shared/dayNumbers';
import { isHolidayWeekday } from '../../shared/publicHolidays';
import { dateRange, isoDate } from '../../shared/dateText';
import { WEEKDAYS } from '../../shared/rules/days';
import type { McpAgency } from '../../shared/mcpStore';
import { store } from './state';

/** "Dec 21–27", the Monday to Sunday holding the date (YYYYMMDD), where a weekday of it is a public holiday in the region; else null. */
export function holidayWeekOf(referenceDate: string, region: string | null | undefined): string | null {
  const day = dayNumber(referenceDate);
  const monday = day - dayIndex(day);
  if (!WEEKDAYS.some((_, i) => isHolidayWeekday(ymdOf(monday + i), region))) return null;
  return dateRange(isoDate(ymdOf(monday))!, isoDate(ymdOf(monday + DAYS_TO_SUNDAY))!);
}
const DAYS_TO_SUNDAY = 6;

/** The date (YYYYMMDD) the agency's timetable was read on; null with no timetable. */
export async function weekReadOn(agency: Pick<McpAgency, 'slug'>): Promise<string | null> {
  return (await store.timetableIndex?.(agency.slug).catch(() => null))?.referenceDate ?? null;
}

/** The agency's own holiday week, from the date its timetable was read on; null in an ordinary week or with no timetable. */
export async function holidayWeekRead(agency: Pick<McpAgency, 'slug' | 'region'>): Promise<string | null> {
  const readOn = await weekReadOn(agency);
  return readOn ? holidayWeekOf(readOn, agency.region) : null;
}
