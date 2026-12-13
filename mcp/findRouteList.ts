/**
 * find_route's routes for one agency: the route matching the name asked, every route holding its words and the closest
 * names; split from tools.ts (CIV-5283, line-count limit).
 */
import { closestByName } from '../shared/agencyNameMatch';
import { FIND_ROUTE_FAMILY_MAX, FIND_ROUTE_SHOWN } from '../shared/rules/limits';
import { compareRouteNumber } from '../shared/sortCompare';
import { MCP_ANSWER_NOTES } from './answerNotes';
import * as data from './atlasData';
import { routesHoldingWords } from './atlasData/routes';
import { routeName } from './routeName';

type FoundRoute = { route: string; name: string; mode: string };

export function findRouteList(a: { slug: string; name: string }, all: data.RouteSummary[], r: string): { routes: FoundRoute[]; routesNote?: string; routesMore?: string } {
  const shown = (x: data.RouteSummary): FoundRoute => ({ route: x.shortName || x.name, name: routeName(a, x.shortName || x.name, x.longName), mode: x.mode });
  const best = data.findRoute(all, r);
  const near = closestByName(all, x => [x.shortName, x.longName ?? ''], x => x.shortName, r, FIND_ROUTE_SHOWN);
  // CIV-4980 (#1535): every route holding the words typed is listed (Brampton's five Zum routes), not only the first three.
  const family = routesHoldingWords(all, r);
  const matched = [...new Set([...(best ? [best] : []), ...family, ...near])];
  const cap = Math.max(FIND_ROUTE_SHOWN, Math.min(family.length, FIND_ROUTE_FAMILY_MAX));
  const routes = matched.slice(0, cap).map(shown);
  // CIV-5508 (D13): the routes past the cap are counted (a family of more than FIND_ROUTE_FAMILY_MAX, or more near names than FIND_ROUTE_SHOWN).
  // Only the routes that hold the words asked count as left out: the closest names past the cap are guesses.
  const heldCut = family.filter(f => !matched.slice(0, cap).includes(f)).length;
  const more = heldCut ? { routesMore: MCP_ANSWER_NOTES.shownOf(routes.length, routes.length + heldCut, 'ask with more of the route\'s name to read one of the rest') } : {};
  if (routes.length || !all.length) return { routes, ...more };
  // CIV-5283 (Atlas-Internal#1642): no route close to the name asked never reads as an agency with no routes ("REM" at
  // REM (Montréal), whose lines are A1, A3-A1 and A4-A1): a small network lists all its routes, a big one says how many.
  if (all.length > FIND_ROUTE_FAMILY_MAX) return { routes, routesNote: MCP_ANSWER_NOTES.findRouteNoneClose(r, a.name, all.length) };
  const every = [...all].sort((x, y) => compareRouteNumber(x.shortName || x.name, y.shortName || y.name)).map(shown);
  return { routes: every, routesNote: MCP_ANSWER_NOTES.findRouteNoneMatch(r, a.name) };
}
