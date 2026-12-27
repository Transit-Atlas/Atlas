/**
 * CIV-7293 (Atlas-Internal#2299): whether a route, or a whole agency, really has no service on a day type, so an answer can say so instead of
 * "Atlas has no figures" (Valley Transit 11 on Saturdays). Three things decide it, all from the agency's own file: the timetable of the week
 * Atlas reads, the date it read that day on, and the day types each line runs on in the file's ordinary weeks (pipeline/ordinaryService.ts),
 * since the date read can be a holiday's (Belleville runs nothing on Saturday, December 26, and 46 trips of its 1 on other Saturdays). With any
 * of them unknown, nothing is claimed.
 */
import { isoDate, weekdayDate } from '../../shared/dateText';
import { DAY_TYPES, type DayType } from '../../shared/rules/days';
import { dayStartsOf, type TimetableIndex } from '../../shared/timetable';
import type { McpAgency as CatalogAgency } from '../../shared/mcpStore';
import { dayNamedRoute } from './routeThatDay';
import { store } from './state';

/** "never": no trip on the date read or in an ordinary week. `date`: none on that date, though other weeks have some ("Sat, Dec 26"). */
export type NoServiceDay = { never: true } | { never: false; date: string };

/**
 * The one date these feeds (0 the main one) read the day on, or null when it isn't known to be one date. `read` says the day was read in all of
 * them. An index built before the dates were recorded has none to name: there, a trip that day on another route of the same feed shows it was read.
 */
function dayRead(index: TimetableIndex, feeds: readonly number[], day: DayType): { read: boolean; date: string | null } {
  if (index.datesRead) {
    const dates = feeds.map(f => index.datesRead![f]?.[day] ?? null);
    return { read: dates.every(d => d != null), date: new Set(dates).size === 1 ? dates[0] : null };
  }
  const feedOf = feedsOf(index);
  return { read: feeds.every(f => dayStartsOf(index, index.routes.filter((_, i) => feedOf(i) === f).map(([id]) => id), day).length > 0), date: null };
}

/** Which feed each route of the index came from. A route id is one feed's only: a build with the same id in two is refused (agencyFeeds.ts). */
const feedsOf = (index: TimetableIndex) => (route: number): number => index.routeFeeds?.[route] ?? 0;

/** What the ordinary weeks of these lines say of a day none of them has a trip on; null where they aren't known, or for a weekday, which is no one date. */
function readingOf(ordinary: ReadonlyArray<readonly DayType[] | undefined>, { read, date }: { read: boolean; date: string | null }, day: DayType): NoServiceDay | null {
  if (!read || !ordinary.length || ordinary.some(days => !days?.length)) return null;
  if (!ordinary.some(days => days!.includes(day))) return { never: true };
  return day === 'Weekday' || !date ? null : { never: false, date: weekdayDate(isoDate(date))! };
}

/**
 * A route's reading, or null where Atlas can't tell: no timetable, no trips of it on any day, a trip that day after all (under any of its ids
 * or another route of the same name: Hamilton's 10 has its own id on Sundays), no ordinary week, a day not
 * known to have been read, a route out for a break (CIV-6292), or one that runs that day under the day's own name (Votran's "61X SATURDAY").
 */
export async function noServiceThatDay(agency: CatalogAgency, routeIds: readonly string[], day: DayType): Promise<NoServiceDay | null> {
  const index = await store.timetableIndex?.(agency.slug).catch(() => null);
  const ordinary = await store.ordinaryDays?.(agency.slug).catch(() => null);
  if (!index?.trips || !ordinary) return null;
  const names = new Set(index.routes.filter(([id]) => routeIds.includes(id)).map(([, name]) => name));
  const ids = [...new Set([...routeIds, ...index.routes.filter(([, name]) => names.has(name)).map(([id]) => id)])];
  const runs = (on: DayType) => dayStartsOf(index, ids, on).length > 0;
  if (runs(day) || !DAY_TYPES.some(d => d !== day && runs(d))) return null;
  if (((await store.stoppedRoutes?.(agency.slug)) ?? []).some(r => ids.includes(r.routeId) || names.has(r.shortName.trim() || r.longName.trim()))) return null;
  if (await dayNamedRoute(agency, [...names], day)) return null;
  // A line is filed by its short name, else its route id (lineKeyOf), so each id is looked up by its name first.
  const nameOf = new Map(index.routes), feedOf = feedsOf(index);
  const feeds = [...new Set(index.routes.flatMap(([id], i) => (ids.includes(id) ? [feedOf(i)] : [])))];
  return readingOf(ids.map(id => ordinary[nameOf.get(id) ?? ''] ?? ordinary[id]), dayRead(index, feeds, day), day);
}

/** The same for the whole agency, where its timetable has no trip that day at all. Only a recorded date shows the day was read, so an older index says nothing. */
export async function noAgencyServiceThatDay(agency: Pick<CatalogAgency, 'slug'>, day: DayType): Promise<NoServiceDay | null> {
  const index = await store.timetableIndex?.(agency.slug).catch(() => null);
  const ordinary = await store.ordinaryDays?.(agency.slug).catch(() => null);
  if (!index?.trips?.length || !ordinary || dayStartsOf(index, index.routes.map(([id]) => id), day).length) return null;
  const feedOf = feedsOf(index), feeds = [...new Set(index.routes.map((_, i) => feedOf(i)))];
  const running = index.routes.map(([id, name]) => ordinary[name] ?? ordinary[id]);
  return readingOf([...running, ...Object.values(ordinary)], dayRead(index, feeds, day), day);
}
