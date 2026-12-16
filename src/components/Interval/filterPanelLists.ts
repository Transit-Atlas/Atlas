/**
 * CIV-4270: the settings panel's route and feed lists as pure functions (moved out of FilterPanel's useMemo bodies, which
 * now call them). Same filtering and order as before; no markup lives here.
 */
import type { Agency } from '../../App';
import type { HiddenRoute } from './FilterPanel';
import { feedQualityListItems, presentFeedQualityReason } from '../../../shared/feedQuality';
import { OTHER_REGION_LABEL } from '../../../shared/noticeCopy';
import { compareAgencyName, compareRegion, compareRouteNumber } from '../../utils/sortCompare';
import { searchFold } from '../../../shared/searchFold';

/** The listed routes matching the search text (route names, agency, region) and the picked regions (none picked = all). */
export function filterHiddenRoutes(listRoutes: readonly HiddenRoute[], query: string, regions: ReadonlySet<string>): HiddenRoute[] {
  const q = searchFold(query);
  return listRoutes.filter(route => (q !== ''
    ? [
      route.routeShortName,
      route.routeLongName ?? '',
      route.agencyName,
      route.region ?? '',
    ].some(value => searchFold(value).includes(q))
    : !query.trim())
    && (regions.size === 0 || regions.has(route.region ?? OTHER_REGION_LABEL)));
}

/** The regions the listed routes come from, once each, in region order; a route with none counts under "Other". */
export function hiddenRouteRegionList(listRoutes: readonly HiddenRoute[]): string[] {
  return [...new Set(listRoutes.map(route => route.region ?? OTHER_REGION_LABEL))].sort(compareRegion);
}

/** The routes grouped by agency (agencies by name, then slug), each agency's routes by route number. */
export function groupHiddenRoutesByAgency(routes: readonly HiddenRoute[]) {
  const grouped = new Map<string, { agencyName: string; routes: HiddenRoute[] }>();
  for (const route of routes) {
    const group = grouped.get(route.agencySlug) ?? { agencyName: route.agencyName, routes: [] };
    group.routes.push(route);
    grouped.set(route.agencySlug, group);
  }
  return [...grouped.entries()]
    .sort(([aSlug, a], [bSlug, b]) => compareAgencyName(a.agencyName, b.agencyName) || aSlug.localeCompare(bSlug))
    .map(([agencySlug, group]) => [
      agencySlug,
      {
        ...group,
        routes: group.routes.sort((a, b) =>
          compareRouteNumber(a.routeShortName, b.routeShortName, a.routeLongName, b.routeLongName),
        ),
      },
    ] as const);
}

/** The degraded-feed agencies matching the search text (name, cities, area, status, reasons), by name then slug. */
export function filterDegradedFeeds(hiddenFeedAgencies: readonly Agency[], query: string): Agency[] {
  const q = searchFold(query);
  return hiddenFeedAgencies
    .filter(agency => {
      if (!query.trim()) return true;
      if (!q) return false;
      const quality = agency.feedQuality!;
      return [agency.name, ...(agency.cities ?? []), agency.displayArea ?? '', quality.status, ...quality.reasons.map(presentFeedQualityReason), ...feedQualityListItems(quality.reasons)]
        .some(value => searchFold(value).includes(q));
    })
    .sort((a, b) => compareAgencyName(a.name, b.name) || a.slug.localeCompare(b.slug));
}
