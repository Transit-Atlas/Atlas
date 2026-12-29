/**
 * How well a typed route matches a route's number and name (CIV-1864): the one rule the map's route search and the
 * Atlas Studio MCP's route lookup both use. Lower is better; 8 is no match.
 *   0 the number exactly ("504", or "04" for 4; separators aside, so "50U" and "50-U" are "50 U")   1 the number starts with it   2 the visible route ID exactly
 *   3 the visible ID starts with it   4 the number contains it   5 the visible ID contains it
 *   6 the name contains it (two letters or more), or "number name" starts with it ("38 Geary", CIV-1048)
 * The number is the one in the name ("Route 2") where the agency leaves the number itself blank (publishedRouteNumber, CIV-7896).
 * The route ID counts only where riders see it (no number or name of its own, #1183); the caller passes it only then.
 */
import { publishedRouteNumber } from './publishedRouteNumber';
import { compactRouteNumber, searchFold } from './searchFold';

export const stripLeadingZeros = (s: string) => s.replace(/^0+/, '') || '0';

export interface RouteMatchFields { shortName: string | null | undefined; longName: string | null | undefined; visibleId?: string | null }

const numberOf = (r: RouteMatchFields): string => publishedRouteNumber({ route_short_name: r.shortName, route_long_name: r.longName });

export function routeTextMatchRank(r: RouteMatchFields, query: string): number {
  const q = searchFold(query);
  if (!q) return 99;
  const qNorm = stripLeadingZeros(q);
  const number = numberOf(r), shortName = searchFold(number);
  const shortNorm = shortName && stripLeadingZeros(shortName); // no number is not the number 0
  const routeId = searchFold(r.visibleId ?? '');
  const longName = searchFold(r.longName ?? '');
  // #1774: a number written with or without its spaces or hyphens is the same number ("50U" and "50-U" are Guelph's "50 U").
  const qCompact = stripLeadingZeros(compactRouteNumber(query)), shortCompact = number && stripLeadingZeros(compactRouteNumber(number));
  if (shortName === q || shortNorm === qNorm || (qCompact !== '' && shortCompact === qCompact)) return 0;
  if (shortName.startsWith(q) || shortNorm.startsWith(qNorm) || (qCompact !== '' && shortCompact.startsWith(qCompact))) return 1;
  if (routeId === q) return 2;
  if (routeId.startsWith(q)) return 3;
  if (shortName.includes(q) || shortNorm.includes(qNorm)) return 4;
  if (routeId.includes(q)) return 5;
  if (q.length >= 2 && longName.includes(q)) return 6;
  if (r.shortName && longName && `${shortName} ${longName}`.startsWith(q)) return 6;
  return 8;
}

/**
 * The texts routeTextMatchRank looks for a query in, and the forms of the query it looks for (CIV-6264): a route matches only
 * where one of the query's forms is inside one of its texts. The search index files routes by these, so a search downloads
 * only the routes it can match. Kept beside the rule; searchRouteSplits.test.ts holds the two together.
 */
export function routeMatchTexts(r: RouteMatchFields): { number: string[]; name: string[] } {
  const own = numberOf(r), short = searchFold(own), long = searchFold(r.longName ?? '');
  const number = [short, stripLeadingZeros(short), stripLeadingZeros(compactRouteNumber(own)), searchFold(r.visibleId ?? '')];
  return { number: number.filter(Boolean), name: [long, r.shortName && long ? `${short} ${long}` : ''].filter(Boolean) };
}
export function routeQueryForms(query: string): string[] {
  const q = searchFold(query);
  return q ? [...new Set([q, stripLeadingZeros(q), stripLeadingZeros(compactRouteNumber(query))])] : [];
}

/** The best match's rank a route list keeps (number, ID or name; 7 and up are not route-text matches). */
export const ROUTE_TEXT_MATCH_MAX = 6;
/** The worst rank that is still a start of the route's number or visible ID (0-3); 4 and up only contain what was typed. */
export const ROUTE_TEXT_STARTS_MAX = 3;
