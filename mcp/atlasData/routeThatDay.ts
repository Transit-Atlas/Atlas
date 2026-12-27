/**
 * CIV-7331 (Transit-Atlas/Atlas-Internal#2306): the route a name asks for on one day. findRoute reads one day's routes, so a route that doesn't
 * run that day could be answered with another one the name also fits: Galveston's 1 on a Saturday got "1-3-4-2", and NJ Transit's 65 on a
 * Sunday the 178, whose route id is 65. A name that is some other route's own on another day is that route, so nothing is found that day.
 */
import { nameWords } from '../../shared/agencyNameMatch';
import type { McpAgency as CatalogAgency, RouteSummary } from '../../shared/mcpStore';
import { DAY_TYPES, type DayType } from '../../shared/rules/days';
import { routeName } from '../routeName';
import { findRoute, numberWord, ROUTE_FILLER, routeList, type RouteRows } from './routes';

type Named = Pick<RouteRows, 'shortName' | 'name' | 'longName'>;

/** The words asked for, without the ones people put around a name ("Route 1", "the 1 bus"), unless it has no others. */
function askedWords(query: string): string {
  const words = nameWords(query).map(numberWord), own = words.filter(w => !ROUTE_FILLER.has(w));
  return (own.length ? own : words).join(' ');
}

/** A route's own name in words, without "Route" before it or "Line" after it ("Line/Linwood" keeps its "Line"). */
function ownWords(name: string): string {
  const words = nameWords(name).map(numberWord);
  if (words.length > 1 && words[0] === 'route') words.shift();
  if (words.length > 1 && ROUTE_FILLER.has(words[words.length - 1])) words.pop();
  return words.join(' ');
}

/** Whether the words asked for are the whole of a route's number, name or both ("1", "via Ball", "1 via Ball"), never a part of one. */
export function isNamed(r: Named, query: string): boolean {
  const asked = [askedWords(query), ownWords(query)].filter(Boolean);
  return [r.shortName, r.name, r.longName ?? '', `${r.shortName} ${r.longName ?? ''}`].some(n => asked.includes(ownWords(n)));
}

/** The words a route's name uses for the days it runs on ("61X Saturday", "Shell/Pow Sat"). */
const DAY_WORDS: Record<DayType, readonly string[]> = { Weekday: ['weekday', 'weekdays'], Saturday: ['saturday', 'saturdays', 'sat', 'weekend', 'weekends'], Sunday: ['sunday', 'sundays', 'sun', 'weekend', 'weekends'] };
const EVERY_DAY_WORD = new Set(Object.values(DAY_WORDS).flat());

/** Whether a route is the one asked for with the day added to its name ("61X Saturday" for "61X" on a Saturday); a name for another day isn't. */
function isNamedForDay(r: Named, query: string, day: DayType): boolean {
  const q = askedWords(query);
  return !!q && [r.shortName, r.name, r.longName ?? ''].some(n => {
    const words = ownWords(n).split(' ');
    return words.some(w => DAY_WORDS[day].includes(w)) && words.filter(w => !EVERY_DAY_WORD.has(w)).join(' ') === q;
  });
}

/** The route a name asks for on a day, or null where it is another route's own name and that one isn't in the day's routes. */
export async function findRouteOn(agency: CatalogAgency, query: string, day: DayType): Promise<RouteSummary | null> {
  const list = await routeList(agency, day), found = findRoute(list, query);
  if (!found || isNamed(found, query)) return found;
  // A route in the day's own list comes first, and a route id only gives way to a name ("B46+" is the B46-SBS's id, never the B46).
  const today = list.find(r => isNamed(r, query));
  if (today) return found.routeIds.some(id => id.toLowerCase() === query.trim().toLowerCase()) ? found : today;
  const forDay = list.find(r => isNamedForDay(r, query, day));
  if (forDay) return forDay;
  for (const d of DAY_TYPES) {
    const own = d === day ? undefined : (await routeList(agency, d)).find(r => isNamed(r, query));
    if (own) return own.routeIds.some(id => found.routeIds.includes(id)) ? found : null;
  }
  return found;
}

/** The version of a route that Atlas lists under the day's own name ("61X SATURDAY" for the 61X), which runs that day as a route of its own. */
export async function dayNamedRoute(agency: CatalogAgency, names: readonly string[], day: DayType): Promise<string | null> {
  const r = (await routeList(agency, day)).find(x => names.some(n => isNamedForDay(x, n, day)));
  return r ? routeName(agency, r.shortName, r.longName) : null;
}

/** Whether a route's number holds the one asked for: as a word of it ("1-3-4-2" for "1"), or a number with letters after it ("4D" for "4", never "10" for "1"). */
export function holdsNumber(shortName: string, query: string): boolean {
  const words = ownWords(shortName), q = askedWords(query);
  return !!q && (` ${words} `.includes(` ${q} `) || (/\d$/.test(q) && words.startsWith(q) && !/^\d/.test(words.slice(q.length))));
}

/** The route findRouteOn passed over, where its number holds the one asked for, as answers name it. */
export async function similarRouteOn(agency: CatalogAgency, query: string, day: DayType): Promise<string | null> {
  const found = findRoute(await routeList(agency, day), query);
  if (!found || !holdsNumber(found.shortName || found.name, query) || await findRouteOn(agency, query, day)) return null;
  return routeName(agency, found.shortName, found.longName);
}
