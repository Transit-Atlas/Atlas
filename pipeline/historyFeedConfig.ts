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

/**
 * CIV-5450: the weekly refresh builds a new History period from the map's own features, which leave those routes out. Its
 * second pass reads only the excluded routes (main feed, no supplemental feeds), for History; null when no pass is needed.
 */
export function historyOnlyExcludedConfig<T extends { excludeRouteShortNames?: string[]; historyKeepsExcludedRoutes?: boolean; supplementalFeedUrls?: string[] }>(agency: T): (Omit<T, 'excludeRouteShortNames'> & { onlyRouteShortNames: string[]; supplementalFeedUrls: string[] }) | null {
  if (!agency.historyKeepsExcludedRoutes || !agency.excludeRouteShortNames?.length) return null;
  const { excludeRouteShortNames, ...rest } = agency;
  return { ...rest, onlyRouteShortNames: [...excludeRouteShortNames], supplementalFeedUrls: [] };
}

/**
 * CIV-5450: the History features: the map's, with the second pass's main-feed features after the map's main-feed ones,
 * so featureSources (main feed first, then each supplemental, by count) still splits them by feed.
 */
export function withHistoryOnlyFeatures<F>(features: readonly F[], featureSources: ReadonlyArray<{ url: string | null; count: number }>, extra: readonly F[]): { features: F[]; featureSources: Array<{ url: string | null; count: number }> } {
  if (!extra.length) return { features: [...features], featureSources: featureSources.map(s => ({ ...s })) };
  const mainCount = featureSources[0]?.url === null ? featureSources[0].count : 0;
  const merged = [...features.slice(0, mainCount), ...extra, ...features.slice(mainCount)];
  const sources = featureSources.length && featureSources[0].url === null
    ? [{ url: null, count: mainCount + extra.length }, ...featureSources.slice(1).map(s => ({ ...s }))]
    : [{ url: null, count: extra.length }, ...featureSources.map(s => ({ ...s }))];
  return { features: merged, featureSources: sources };
}
