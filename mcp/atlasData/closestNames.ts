/**
 * Transit-Atlas/Atlas-Internal#1671 (CIV-5360): a name that matches no route or stop gets the closest few names to try,
 * from the same matcher "no agency matching" uses (shared/agencyNameMatch.ts closestByName), so the next call can succeed
 * instead of the answer stopping with no figures.
 */
import { closestByName } from '../../shared/agencyNameMatch';
import { type DayType } from '../../shared/rules/days';
import { stopsOf } from './branches';
import type { McpAgency as CatalogAgency } from '../../shared/mcpStore';
import { routeList } from './routes';
import { routeName } from '../routeName';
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
