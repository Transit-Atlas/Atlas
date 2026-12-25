import { groupAgencies } from '../agencyGroups';
import { BETA_BUILD } from '../config';
import { AREA_INDEX } from '../areaIndex';
import { agencyPagePath, parentAgencyPagePath, regionPagePath } from '../pagePaths';
import { parentMembers, parentRoutes, parentSummary } from '../parentSummary';
import { countryForRegion } from '../regionCountry';
import { hasMiddayService, noMiddayServiceAgency, rushHourOnlyAgency } from './bands';
import { agencyPlaces } from './places';
import type { AgencyPageSummary } from './types';
import { agencyPagesWhere, agencyShowsOf } from '../agencyShows';

/** The rush-hour-only agencies (rushHourOnlyAgency) whose routes stop in a state or province, by the state pages' rule (agencyPlaces). */
export function regionRushHourOnly<T extends Pick<AgencyPageSummary, 'region' | 'routes'>>(country: string, region: string, all: readonly T[]): T[] {
  if (countryForRegion(region) !== country) return [];
  return all.filter(a => rushHourOnlyAgency(a) && agencyPlaces(a).regions.some(r => r.name === region));
}

/**
 * The agencies a state or province page lists (CIV-976), with the area pages' rule (hasMiddayService): every agency
 * whose routes stop in it (agencyPlaces, #1283), each with only the routes counted there, as on the area pages.
 * The one place this rule is written; a state or province with none has no page.
 */
export function regionMembers<T extends Pick<AgencyPageSummary, 'region' | 'routes' | 'routeCount'>>(country: string, region: string, all: readonly T[]): T[] {
  if (countryForRegion(region) !== country) return [];
  const out: T[] = [];
  for (const a of all) {
    if (!hasMiddayService(a)) continue;
    const here = agencyPlaces(a).regions.find(r => r.name === region);
    if (here) out.push(here.routes.length === a.routes.length ? a : { ...a, routes: here.routes, routeCount: here.routes.length });
  }
  return withParents(out as unknown as AgencyPageSummary[], all as unknown as AgencyPageSummary[]) as unknown as T[];
}

/**
 * Ryan (2026-11-02): area and state pages show a parent agency once in place of its members, as the agency list does,
 * with the routes its members have there counted once (parentRoutes). Its members stay on its page's Services list.
 * Members come first in the order given; the parent takes the place of its first member.
 */
export function withParents(members: readonly AgencyPageSummary[], all: Iterable<AgencyPageSummary>): AgencyPageSummary[] {
  const groups = groupAgencies(members);
  if (!groups.some(g => g.parent)) return [...members];
  const everyone = [...all];
  return groups.map(g => {
    if (!g.parent) return g.members[0];
    const here = parentMembers(g.parent, members);
    const routes = parentRoutes(here);
    return { ...parentSummary(g.parent, parentMembers(g.parent, everyone)), routes, routeCount: routes.length, members: here.map(x => x.slug) };
  });
}

/** The agency's state or province page, or undefined when it has no country and region or the place has no page. */
export function regionPageHref(a: Pick<AgencyPageSummary, 'country' | 'region'>, all: readonly Pick<AgencyPageSummary, 'region' | 'routes' | 'routeCount'>[]): string | undefined {
  return a.country && a.region && regionMembers(a.country, a.region, all).length > 0 ? regionPagePath(a.region) : undefined;
}

/**
 * The agencies counted on an area page (they have a page: weekday midday service), each with only the
 * routes counted there. CIV-274: a route counts in every area where it stops at two places (more than
 * AREA_SAME_PLACE_METERS apart) inside the official boundary (`areas`, from build-agency-page-summaries), whichever
 * agency runs it; an agency is listed when one of its routes counts. Summaries without area tags
 * (older files) fall back to the area's own agency list.
 */
export function areaAgencySummaries(area: { slug: string; agencies: readonly string[] }, all: ReadonlyMap<string, AgencyPageSummary>, betaBuild: boolean = BETA_BUILD): AgencyPageSummary[] {
  const hasPage = hasMiddayService;
  const tagged = [...all.values()].some(a => a.routes.some(r => r.areas !== undefined));
  if (!tagged) return withParents(area.agencies.map(s => all.get(s)).filter((a): a is AgencyPageSummary => !!a && hasPage(a)), all.values());
  const out: AgencyPageSummary[] = [];
  for (const a of all.values()) {
    if (!agencyShowsOf(a, 'agencyPages', agencyPagesWhere(betaBuild)) || !hasPage(a)) continue;
    const routes = agencyPlaces(a).areas.find(x => x.slug === area.slug)?.routes ?? [];
    if (routes.length > 0) out.push({ ...a, routes, routeCount: routes.length });
  }
  return withParents(out, all.values());
}

/** The agencies with no regular midday service (noMiddayServiceAgency) whose routes stop in a state or province, by the state pages' rule (agencyPlaces). */
export function regionNoMiddayService<T extends Pick<AgencyPageSummary, 'region' | 'routes'>>(country: string, region: string, all: readonly T[]): T[] {
  if (countryForRegion(region) !== country) return [];
  return all.filter(a => noMiddayServiceAgency(a) && agencyPlaces(a).regions.some(r => r.name === region));
}

/** The rush-hour-only agencies (rushHourOnlyAgency) in an area, by the area pages' rule (areaAgencySummaries). */
export function areaRushHourOnly(area: { slug: string; agencies: readonly string[] }, all: ReadonlyMap<string, AgencyPageSummary>, betaBuild: boolean = BETA_BUILD): AgencyPageSummary[] {
  const tagged = [...all.values()].some(a => a.routes.some(r => r.areas !== undefined));
  return [...all.values()].filter(a => agencyShowsOf(a, 'agencyPages', agencyPagesWhere(betaBuild)) && rushHourOnlyAgency(a)
    && (tagged ? agencyPlaces(a).areas.some(x => x.slug === area.slug) : area.agencies.includes(a.slug)));
}

/** The agencies with no regular midday service (noMiddayServiceAgency) in an area, by the area pages' rule (areaAgencySummaries). */
export function areaNoMiddayService(area: { slug: string; agencies: readonly string[] }, all: ReadonlyMap<string, AgencyPageSummary>, betaBuild: boolean = BETA_BUILD): AgencyPageSummary[] {
  const tagged = [...all.values()].some(a => a.routes.some(r => r.areas !== undefined));
  return [...all.values()].filter(a => agencyShowsOf(a, 'agencyPages', agencyPagesWhere(betaBuild)) && noMiddayServiceAgency(a)
    && (tagged ? agencyPlaces(a).areas.some(x => x.slug === area.slug) : area.agencies.includes(a.slug)));
}

/** Ryan (2026-11-01): an area page needs at least two agencies; with one, its URL redirects to that agency's page. */
export const AREA_PAGE_MIN_AGENCIES = 2;

/**
 * Which areas get a page, and the page a paged area with one agency sends its URL to: counted with areaAgencySummaries on the
 * public catalog, so every build and vercel.json agree. The one place this rule is written.
 */
export function areaPageStatus(
  all: readonly AgencyPageSummary[],
  /** The area configs; default the committed area index (memoized per list). */
  areas?: ReadonlyArray<{ slug: string; agencies: readonly string[]; page?: boolean }>,
): { pages: Set<string>; redirects: Map<string, string> } {
  const cached = areas ? undefined : AREA_STATUS.get(all);
  if (cached) return cached;
  const bySlug = new Map(all.map(a => [a.slug, a]));
  const status = { pages: new Set<string>(), redirects: new Map<string, string>() };
  const list = areas ?? Object.entries(AREA_INDEX).map(([slug, e]) => ({ slug, agencies: e.agencies, page: e.page }));
  for (const area of [...list].sort((x, y) => x.slug.localeCompare(y.slug))) {
    if (!area.page) continue;
    const members = areaAgencySummaries(area, bySlug, false);
    if (members.length >= AREA_PAGE_MIN_AGENCIES) status.pages.add(area.slug);
    // The one agency's page: a parent agency's own page when the area's only agency is a parent (withParents).
    else if (members.length === 1) status.redirects.set(area.slug, members[0].members ? parentAgencyPagePath(members[0].slug) : agencyPagePath(members[0].slug));
  }
  if (!areas) AREA_STATUS.set(all, status);
  return status;
}
const AREA_STATUS = new WeakMap<object, { pages: Set<string>; redirects: Map<string, string> }>();
