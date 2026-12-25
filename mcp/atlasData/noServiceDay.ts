/**
 * CIV-7293 (Atlas-Internal#2299): whether a route, or a whole agency, really has no service on a day type, so an answer can say so instead of
 * "Atlas has no figures" (Valley Transit 11 on Saturdays). Two things decide it, both from the agency's own file: the timetable of the week Atlas
 * reads, and the day types each line runs on in the file's ordinary weeks (pipeline/ordinaryService.ts), since the week read can be a holiday's
 * (Belleville runs nothing on Saturday, December 26, and 46 trips of its 1 on an ordinary Saturday). With either unknown, nothing is claimed.
 */
import { dayIndex, dayNumber, ymdOf } from '../../shared/dayNumbers';
import { isoDate, weekdayDate } from '../../shared/dateText';
import { DAY_TYPES, WEEKDAYS, type DayType } from '../../shared/rules/days';
import { dayStartsOf } from '../../shared/timetable';
import type { McpAgency as CatalogAgency } from '../../shared/mcpStore';
import { store } from './state';

/** "never": no trip in the week read or in an ordinary one. `date`: none on that date, though ordinary weeks have some ("Sat, Dec 26"). */
export type NoServiceDay = { never: true } | { never: false; date: string };

/** The date a weekend day was read on, in the Monday to Sunday week holding the timetable's reference date. */
function weekendDate(referenceDate: string, day: 'Saturday' | 'Sunday'): string {
  const n = dayNumber(referenceDate), offset = day === 'Saturday' ? WEEKDAYS.length : WEEKDAYS.length + 1;
  return weekdayDate(isoDate(ymdOf(n - dayIndex(n) + offset)))!;
}

/** What the ordinary weeks of these lines say of a day none of them has a trip on; null where they aren't known, or for a weekday, which is no one date. */
function readingOf(ordinary: ReadonlyArray<readonly DayType[] | undefined>, referenceDate: string, day: DayType): NoServiceDay | null {
  if (!ordinary.length || ordinary.some(days => !days?.length)) return null;
  if (!ordinary.some(days => days!.includes(day))) return { never: true };
  return day === 'Weekday' ? null : { never: false, date: weekendDate(referenceDate, day) };
}

/**
 * A route's reading, or null where Atlas can't tell: no timetable, no trips of it on any day, a trip that day after all (under any of its ids
 * or another route of the same name: Hamilton's 10 has its own id on Sundays), no ordinary week, or a route out for a break (CIV-6292).
 */
export async function noServiceThatDay(agency: Pick<CatalogAgency, 'slug'>, routeIds: readonly string[], day: DayType): Promise<NoServiceDay | null> {
  const index = await store.timetableIndex?.(agency.slug).catch(() => null);
  const ordinary = await store.ordinaryDays?.(agency.slug).catch(() => null);
  if (!index?.trips || !index.referenceDate || !ordinary) return null;
  const names = new Set(index.routes.filter(([id]) => routeIds.includes(id)).map(([, name]) => name));
  const ids = [...new Set([...routeIds, ...index.routes.filter(([, name]) => names.has(name)).map(([id]) => id)])];
  const runs = (on: DayType) => dayStartsOf(index, ids, on).length > 0;
  if (runs(day) || !DAY_TYPES.some(d => d !== day && runs(d))) return null;
  if (((await store.stoppedRoutes?.(agency.slug)) ?? []).some(r => ids.includes(r.routeId) || names.has(r.shortName.trim() || r.longName.trim()))) return null;
  // A line is filed by its short name, else its route id (lineKeyOf), so each id is looked up by its name first.
  const nameOf = new Map(index.routes);
  return readingOf(ids.map(id => ordinary[nameOf.get(id) ?? ''] ?? ordinary[id]), index.referenceDate, day);
}

/** The same for the whole agency, where its timetable has no trip that day at all. */
export async function noAgencyServiceThatDay(agency: Pick<CatalogAgency, 'slug'>, day: DayType): Promise<NoServiceDay | null> {
  const index = await store.timetableIndex?.(agency.slug).catch(() => null);
  const ordinary = await store.ordinaryDays?.(agency.slug).catch(() => null);
  if (!index?.trips?.length || !index.referenceDate || !ordinary || dayStartsOf(index, index.routes.map(([id]) => id), day).length) return null;
  return readingOf(Object.values(ordinary), index.referenceDate, day);
}
