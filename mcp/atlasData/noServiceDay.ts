/**
 * CIV-7293 (Atlas-Internal#2299): whether a route really has no service on a day type, so an answer can say so instead of "Atlas has no
 * figures" (Valley Transit 11 on Saturdays). Said only on the timetable's own evidence; anything less keeps the careful words.
 */
import { dayIndex, dayNumber, ymdOf } from '../../shared/dayNumbers';
import { weekHasHoliday } from '../../shared/publicHolidays';
import { DAY_TYPES, type DayType } from '../../shared/rules/days';
import { dayStartsOf } from '../../shared/timetable';
import type { McpAgency as CatalogAgency } from '../../shared/mcpStore';
import { store } from './state';

/**
 * Whether the week a timetable was read from (any date in it, YYYYMMDD) can hide a day's ordinary service: any week with a public holiday
 * in the agency's region, weekends included. This is the one place that decides it, for every day type alike.
 */
export function holidayMayHideService(referenceDate: string, region: string | null | undefined): boolean {
  const day = dayNumber(referenceDate);
  return weekHasHoliday(ymdOf(day - dayIndex(day)), region);
}

/**
 * True only where the agency's timetable shows it: it has the route's trips on another day type, other routes' trips on this one, and none of
 * this route's, under any of its ids or any route of the same name (a line can go by another id on another day: Hamilton's 10). False with no
 * timetable, in a week a holiday may have changed, and for a route out for a break (CIV-6292).
 */
export async function noServiceThatDay(agency: Pick<CatalogAgency, 'slug' | 'region'>, routeIds: readonly string[], day: DayType): Promise<boolean> {
  const index = await store.timetableIndex?.(agency.slug).catch(() => null);
  if (!index?.trips || !index.referenceDate || holidayMayHideService(index.referenceDate, agency.region)) return false;
  const names = new Set(index.routes.filter(([id]) => routeIds.includes(id)).map(([, name]) => name));
  const ids = [...new Set([...routeIds, ...index.routes.filter(([, name]) => names.has(name)).map(([id]) => id)])];
  const runs = (on: DayType) => dayStartsOf(index, ids, on).length > 0;
  if (runs(day) || !DAY_TYPES.some(d => d !== day && runs(d)) || !dayStartsOf(index, index.routes.map(([id]) => id), day).length) return false;
  return !((await store.stoppedRoutes?.(agency.slug)) ?? []).some(r => ids.includes(r.routeId) || names.has(r.shortName.trim() || r.longName.trim()));
}
