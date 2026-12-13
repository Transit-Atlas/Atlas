/**
 * CIV-5447 (#2369): an agency's settings for building its History. A route exclusion made only so the map doesn't draw a
 * route twice (King County Metro's streetcars, which seattle-streetcar draws from the same feed, CIV-1951) is for the map
 * alone: History keeps those routes when the agency sets historyKeepsExcludedRoutes, since the other agency has no History.
 */
export function historyFeedConfig<T extends { excludeRouteShortNames?: string[]; historyKeepsExcludedRoutes?: boolean }>(agency: T): T {
  if (!agency.historyKeepsExcludedRoutes || !agency.excludeRouteShortNames?.length) return agency;
  const { excludeRouteShortNames: _mapOnly, ...rest } = agency;
  return rest as T;
}
