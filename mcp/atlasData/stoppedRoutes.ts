/**
 * CIV-6292 (Ryan, 2026-12-16: search says "MiWay · Not running, back Jan 4"): a route out for a holiday week or a break, asked
 * for by name. Read from the list the website's search reads (each agency file's stoppedRoutes, pipeline/stoppedRoutes.ts), which
 * holds a route only where the agency's own file shows it back for a full week. It ends on the day the route is back.
 */
import { stoppedRouteText } from '../../shared/noticeCopy';
import { effectiveMode, modeLabel } from '../../shared/modes';
import type { McpAgency as CatalogAgency, McpStoppedRoute } from '../../shared/mcpStore';
import { MCP_ANSWER_NOTES } from '../answerNotes';
import { agencyTodayIso } from '../nowClock';
import { routeName } from '../routeName';
import { availableAgencies } from './catalog';
import { routeNameAsked } from './ranking';
import { findRoute, routeAskedByOwnName, routesHoldingWords, type RouteRows } from './routes';
import { store } from './state';

type Named = Pick<RouteRows, 'shortName' | 'name' | 'longName' | 'mode'> & { routeIds: string[]; backOn: string };

/** An agency's stopped routes that aren't back yet, named as its running routes are. */
async function stoppedNow(agency: CatalogAgency): Promise<Named[]> {
  const today = agencyTodayIso(agency.slug, agency.timezone);
  return ((await store.stoppedRoutes?.(agency.slug)) ?? []).filter(r => r.backOn > today).map((r: McpStoppedRoute) => ({
    shortName: r.shortName.trim(), longName: r.longName.trim() || null, name: r.shortName.trim() || r.longName.trim() || r.routeId, routeIds: [r.routeId], backOn: r.backOn,
    mode: modeLabel(effectiveMode({ routeType: r.routeType, routeLongName: r.longName, routeShortName: r.shortName, agencySlug: agency.slug })),
  }));
}

/** CIV-7235 (Atlas-Internal#2278): an agency's stopped routes by route id, as routeIdNames gives its running ones, so Live's limits name every route it records. */
export const stoppedRouteIdNames = async (agency: CatalogAgency): Promise<Array<[string, { name: string; longName: string | null }]>> =>
  (await stoppedNow(agency)).map(({ routeIds: [id], name, longName }) => [id, { name, longName }]);

/**
 * What to say for a route that is out for a break, or null when the name isn't one's. `found` is the running route the name was
 * matched to, if any: a stopped route takes its place only where the name is the stopped route's own and not the running one's.
 */
export async function stoppedRouteNote(agency: CatalogAgency, route: string, found: RouteRowsName | null = null): Promise<string | null> {
  if (found && routeAskedByOwnName(found, route)) return null;
  const out = await stoppedNow(agency);
  const r = out.length ? findRoute(out, route) : null;
  if (!r || (found && !routeAskedByOwnName(r, route))) return null;
  return MCP_ANSWER_NOTES.routeStopped(agency.name, routeName(agency, r.shortName || r.name, r.longName), stoppedRouteText(r.backOn));
}
type RouteRowsName = Pick<RouteRows, 'shortName' | 'name' | 'longName'>;

/** A stopped route as find_route lists it, beside the running ones. */
export interface StoppedMatch { route: string; name: string; mode: string; status: string }

/** The stopped routes a name asked for may mean: the one it names, and any whose name holds its words. */
export async function stoppedRouteMatches(agency: CatalogAgency, route: string): Promise<StoppedMatch[]> {
  const out = await stoppedNow(agency);
  if (!out.length || !route.trim()) return [];
  const best = findRoute(out, route);
  return [...new Set([...(best ? [best] : []), ...routesHoldingWords(out, route)])]
    .map(r => ({ route: r.shortName || r.name, name: routeName(agency, r.shortName || r.name, r.longName), mode: r.mode, status: stoppedRouteText(r.backOn) }));
}

/** Every agency with a stopped route of exactly this number or name, or with the name asked in its own (CIV-7392), for a route asked with no agency. */
export async function agenciesWithStoppedRoute(route: string): Promise<Array<{ agency: string; region: string | null } & Omit<StoppedMatch, 'route' | 'mode'>>> {
  const q = route.trim().toLowerCase(), named = routeNameAsked(route);
  const slugs = q ? await store.agenciesWithStopped?.() : null;
  if (!slugs) return [];
  const rows = await Promise.all((await availableAgencies()).filter(a => slugs.has(a.slug)).map(async a => (await stoppedNow(a))
    .filter((r, _, all) => [r.shortName, r.longName ?? ''].some(n => n.toLowerCase() === q) || (named != null && routesHoldingWords(all, named).includes(r)))
    .map(r => ({ agency: a.name, region: a.region ?? null, name: routeName(a, r.shortName || r.name, r.longName), status: stoppedRouteText(r.backOn) }))));
  return rows.flat();
}
