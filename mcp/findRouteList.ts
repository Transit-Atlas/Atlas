/**
 * find_route's routes for one agency: the route matching the name asked, every route holding its words and the closest
 * names; split from tools.ts (CIV-5283, line-count limit).
 */
import { closestByName } from '../shared/agencyNameMatch';
import { routeByNickname } from '../shared/routeNicknames';
import { FIND_ROUTE_FAMILY_MAX, FIND_ROUTE_SHOWN } from '../shared/rules/limits';
import { compareRouteNumber } from '../shared/sortCompare';
import { MCP_ANSWER_NOTES } from './answerNotes';
import * as data from './atlasData';
import { routesHoldingWords } from './atlasData/routes';
import { routeName } from './routeName';
import { cutList, validThrough } from './toolHelpers.js';

type FoundRoute = { route: string; name: string; mode: string; status?: string };

/**
 * The routes for the name asked, with the stopped ones that match it (CIV-6292): after a running route of exactly that name and
 * before the rest, as the website's search lists them.
 */
export function findRouteList(a: { slug: string; name: string }, all: data.RouteSummary[], r: string, stopped: readonly data.StoppedMatch[] = []): ReturnType<typeof runningRouteList> {
  // CIV-5279: a line's everyday name ("Confederation Line") lists the route it means.
  const number = routeByNickname(a.slug, r);
  if (number) return { routes: cutList(runningRouteList(a, all, number).routes, 1).rows, routesNote: MCP_ANSWER_NOTES.routeNickname(r, a.name, number) };
  if (!stopped.length) return runningRouteList(a, all, r);
  const best = data.findRoute(all, r), own = best && data.routeAskedByOwnName(best, r) ? best.shortName || best.name : null;
  const { routes, routesNote, routesMore } = runningRouteList(a, all, r);
  // With a stopped route found, "no route has that name" beside a list of every route would be wrong.
  const close = best || routesHoldingWords(all, r).length || closestByName(all, x => [x.shortName, x.longName ?? ''], x => x.shortName, r, 1).length;
  return { routes: [...routes.filter(x => x.route === own), ...stopped, ...(close ? routes.filter(x => x.route !== own) : [])], routesNote: [MCP_ANSWER_NOTES.notRunningNow, ...(close && routesNote ? [routesNote] : [])].join(' '), ...(routesMore ? { routesMore } : {}) };
}

/** The same, where a name none of the routes matches may only be missing from the holiday week Atlas reads (CIV-7723). */
export async function findRouteListRead(a: Awaited<ReturnType<typeof data.publicAgencies>>[number], all: data.RouteSummary[], r: string, stopped: readonly data.StoppedMatch[] = []): Promise<ReturnType<typeof runningRouteList>> {
  const list = findRouteList(a, all, r, stopped), every = list.routesNote === MCP_ANSWER_NOTES.findRouteNoneMatch(r, a.name);
  if (!every && list.routesNote !== MCP_ANSWER_NOTES.findRouteNoneClose(r, a.name, all.length)) return list;
  const missing = await data.notInHolidayWeekNote(a, r, validThrough(a));
  return missing ? { ...list, routesNote: every ? `${missing} ${MCP_ANSWER_NOTES.findRouteAllThatWeek}` : missing } : list;
}

function runningRouteList(a: { slug: string; name: string }, all: data.RouteSummary[], r: string): { routes: FoundRoute[]; routesNote?: string; routesMore?: string } {
  const shown = (x: data.RouteSummary): FoundRoute => ({ route: x.shortName || x.name, name: routeName(a, x.shortName || x.name, x.longName), mode: x.mode });
  const best = data.findRoute(all, r);
  const near = closestByName(all, x => [x.shortName, x.longName ?? ''], x => x.shortName, r, FIND_ROUTE_SHOWN);
  // CIV-4980 (#1535): every route holding the words typed is listed (Brampton's five Zum routes), not only the first three.
  const family = routesHoldingWords(all, r);
  const found = [...new Set([...(best ? [best] : []), ...family, ...near])];
  const routes = cutList(found, Math.max(FIND_ROUTE_SHOWN, Math.min(family.length, FIND_ROUTE_FAMILY_MAX))).rows.map(shown);
  // #1710 (D13): routes holding the words beyond those shown are counted, not dropped silently.
  const left = family.length - routes.length;
  if (routes.length || !all.length) return { routes, ...(left > 0 ? { routesNote: MCP_ANSWER_NOTES.moreLeftOut(left, 'routes with that name', 'ask with more of the name or the route number') } : {}) };
  // CIV-5283 (Atlas-Internal#1642): no route close to the name asked never reads as an agency with no routes ("REM" at
  // REM (Montréal), whose lines are A1, A3-A1 and A4-A1): a small network lists all its routes, a big one says how many.
  if (all.length > FIND_ROUTE_FAMILY_MAX) return { routes, routesNote: MCP_ANSWER_NOTES.findRouteNoneClose(r, a.name, all.length) };
  const every = [...all].sort((x, y) => compareRouteNumber(x.shortName || x.name, y.shortName || y.name)).map(shown);
  return { routes: every, routesNote: MCP_ANSWER_NOTES.findRouteNoneMatch(r, a.name) };
}
