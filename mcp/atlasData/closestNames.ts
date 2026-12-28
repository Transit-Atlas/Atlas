/**
 * Transit-Atlas/Atlas-Internal#1671 (CIV-5360): a name that matches no route or stop gets the closest few names to try,
 * from the same matcher "no agency matching" uses (shared/agencyNameMatch.ts closestByName), so the next call can succeed
 * instead of the answer stopping with no figures.
 */
import { closestByName } from '../../shared/agencyNameMatch';
import { type DayType } from '../../shared/rules/days';
import { stopsOf } from './branches';
import type { McpAgency as CatalogAgency } from '../../shared/mcpStore';
import { agencyNamedAsRoute, agencyOwnNameNote, routeInOtherFileNote, routeList } from './routes';
import { stoppedRouteNote } from './stoppedRoutes';
import { DAY_TYPES } from '../../shared/rules/days';
import { agencyTodayIso } from '../nowClock';
import { routeName } from '../routeName';
import { findRouteOn, similarRouteOn } from './routeThatDay';
import { holidayWeekRead } from './holidayWeek';
import { noAgencyServiceThatDay, noServiceThatDay } from './noServiceDay';
import { MCP_ANSWER_NOTES } from '../answerNotes';

/** How many closest names a not-found answer lists. */
export const CLOSEST_NAMES_SHOWN = 3;

/** The routes closest to a name that matched none on a day, named as the answers name routes ("504 — King"), best first. */
export async function closestRouteNames(agency: CatalogAgency, query: string, day: DayType): Promise<string[]> {
  const routes = await routeList(agency, day);
  return closestByName(routes, r => [r.shortName, r.name, r.longName ?? ''].filter(Boolean), r => r.name, query, CLOSEST_NAMES_SHOWN)
    .map(r => routeName(agency, r.shortName, r.longName));
}

/** The names closest to a name that matched none, among names already loaded, best first, each once. */
export function closestNamesIn(names: readonly string[], query: string): string[] {
  return closestByName([...new Set(names)], n => [n], n => n, query, CLOSEST_NAMES_SHOWN);
}

/** The stop names closest to a name that matched none, best first, each name once. */
export async function closestStopNames(agency: CatalogAgency, query: string): Promise<string[]> {
  return closestNamesIn((await stopsOf(agency)).map(s => s.name), query);
}

/** A stop name that matched no stop: the closest stop names to try, or, with none close, the plain no-match note. */
export async function noStopAnswer<E extends object>(agency: CatalogAgency, stop: string, extra?: E) {
  const closest = await closestStopNames(agency, stop);
  return closest.length
    ? { agency: agency.name, stop, matched: null, closest, note: MCP_ANSWER_NOTES.noStopMatchClosest, ...extra }
    : { agency: agency.name, stop, matched: null, note: MCP_ANSWER_NOTES.noStopMatch, ...extra };
}

/**
 * CIV-7155: the days Atlas lists the line with these route IDs, each with the IDs it goes by that day. A line can go by another ID on another
 * day (Hamilton's 10: 5829 on weekdays and Saturdays, 5934 on Sundays), so every ID of a row that shares one counts.
 */
export async function daysOfRoute(agency: CatalogAgency, routeIds: readonly string[]): Promise<Map<DayType, string[]>> {
  const lists = await Promise.all(DAY_TYPES.map(async day => [day, await routeList(agency, day)] as const));
  const keys = new Set(lists.flatMap(([, rows]) => rows.filter(r => r.routeIds.some(id => routeIds.includes(id))).map(r => r.key)));
  return new Map(lists.map(([day, rows]) => [day, rows.filter(r => keys.has(r.key)).flatMap(r => r.routeIds)] as const).filter(([, ids]) => ids.length));
}

/** CIV-7293: what a list tool says where the agency has no route at all that day (Belleville on Saturday, December 26); null where Atlas can't tell why. */
export async function agencyNoServiceNote(agency: CatalogAgency, day: DayType): Promise<string | null> {
  const none = await noAgencyServiceThatDay(agency, day);
  return none && MCP_ANSWER_NOTES.agencyNoServiceThatDay(agency.name, day, none.never ? null : none.date);
}

/** CIV-7293: what an answer says of a route with no service at all that day, by its ids and the days Atlas has it on; null where Atlas can't tell. */
export async function routeNoServiceNote(agency: CatalogAgency, route: string, routeIds: readonly string[], day: DayType, days: readonly DayType[]): Promise<string | null> {
  const none = routeIds.length ? await noServiceThatDay(agency, routeIds, day) : null;
  return none && MCP_ANSWER_NOTES.routeNoServiceThatDay(route, agency.name, day, days, none.never ? null : none.date);
}

/** The words for a route Atlas has no figures for on the day asked but has on others (`has`), or null where it has none on those either. */
export async function otherDaysNote(agency: CatalogAgency, route: string, day: DayType, has: (day: DayType) => boolean | Promise<boolean>): Promise<string | null> {
  const days: DayType[] = [];
  for (const d of DAY_TYPES) if (d !== day && await has(d)) days.push(d);
  return days.length ? MCP_ANSWER_NOTES.routeOnOtherDays(route, agency.name, day, days, day === 'Weekday' ? await holidayWeekRead(agency) : null) : null;
}

/** CIV-5280 (Atlas-Internal#1639): a schedule that has ended is not "current" (Simi Valley Transit, ended 2025-06-01). */
const scheduleEnded = (agency: CatalogAgency, validThrough: string | null): boolean => !!validThrough && /^\d{4}-\d{2}-\d{2}$/.test(validThrough) && validThrough < agencyTodayIso(agency.slug, agency.timezone);

/** CIV-7723: what is said of a name that matches no route where the week read has a public holiday and the schedule still runs; null otherwise. */
export async function notInHolidayWeekNote(agency: CatalogAgency, route: string, validThrough: string | null): Promise<string | null> {
  const week = scheduleEnded(agency, validThrough) ? null : await holidayWeekRead(agency);
  return week && MCP_ANSWER_NOTES.routeNotInHolidayWeek(route, agency.name, week);
}

/**
 * #2273 (CIV-4431): the answer when a route isn't found on the day asked. A route Atlas has on other days says which,
 * and never that those are the only days it runs (#2216: in a week with a public holiday, a route that runs on one weekday can be missing); one on no day of the current schedule says so with its end date, as a seasonal route (CCRTA's WHOOSH Trolley, summer only)
 * or an ended one isn't in it, rather than reading as a route that doesn't exist.
 * CIV-6292: a route out for a break says so first, with the day it's back.
 * CIV-7293: a route the schedule shows has no trip that day says so, for good or for the date read.
 * CIV-7723: in a holiday week, a route on no day read may be back after it, so nothing is said of the schedule as a whole.
 * CIV-5614: kept here, beside closestRouteNames, so routes.ts and closestNames.ts don't import each other.
 */
export async function routeNotFoundNote(agency: CatalogAgency, route: string, day: DayType, validThrough: string | null): Promise<string> {
  const stopped = await stoppedRouteNote(agency, route);
  if (stopped) return stopped;
  const other = await routeInOtherFileNote(agency, route, day);
  if (other) return other;
  const ownAgency = await agencyNamedAsRoute(agency, route);
  if (ownAgency) return MCP_ANSWER_NOTES.routeIsAgency(route, agency.name, ownAgency.name);
  const ownName = await agencyOwnNameNote(agency, route);
  if (ownName) return ownName;
  const ids: string[] = [], days: DayType[] = [], matched = new Map<string, boolean>(), q = route.trim().toLowerCase();
  for (const d of DAY_TYPES) {
    const r = d === day ? null : await findRouteOn(agency, route, d);
    if (!r) continue;
    ids.push(...r.routeIds); days.push(d);
    matched.set(routeName(agency, r.shortName, r.longName), [r.shortName, r.name, r.longName ?? '', ...r.routeIds].some(n => n.toLowerCase() === q));
  }
  // "Doesn't run on Saturdays" is said of the route it was read from: the words typed where they are its own name, number or id, else the name of
  // the one route they matched. Words that match different routes on different days get the careful answer below.
  const exact = [...matched.values()].every(Boolean);
  // CIV-7331: another route its name also fits that day is named as its own, never as the one asked for.
  const similar = MCP_ANSWER_NOTES.similarRoute(route, day, await similarRouteOn(agency, route, day));
  const none = !exact && matched.size > 1 ? null : await routeNoServiceNote(agency, exact ? route : [...matched.keys()][0], ids, day, days);
  if (none) return none + similar;
  const otherDays = await otherDaysNote(agency, route, day, async d => await findRouteOn(agency, route, d) != null);
  if (otherDays) return otherDays + similar;
  const near = await closestRouteNames(agency, route, day);
  const inHolidayWeek = await notInHolidayWeekNote(agency, route, validThrough);
  if (inHolidayWeek) return inHolidayWeek + MCP_ANSWER_NOTES.closestNames(near);
  const ended = scheduleEnded(agency, validThrough), holidayWeek = ended ? await holidayWeekRead(agency) : null;
  const through = validThrough ? ` (valid through ${validThrough})` : '';
  return `${agency.name}'s ${ended ? `latest schedule, which ended on ${validThrough},` : `current schedule${through}`} has no route matching "${route}" on any day.${near.length ? `${MCP_ANSWER_NOTES.closestNames(near)} Otherwise, a` : ' A'} route that runs only in another season, or has ended, isn't in it, so Atlas has no figure for it now.${holidayWeek ? MCP_ANSWER_NOTES.routeMayBeMissing(holidayWeek) : ''}`;
}
