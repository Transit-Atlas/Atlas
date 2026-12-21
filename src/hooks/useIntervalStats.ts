import { useMemo, useCallback, useDeferredValue } from 'react';
import type { AgencyLayers as BaseAgencyLayers } from '../hooks/useAgencyData';
import type { HoveredBranch, ShapeProperties, TimePeriod } from '../../shared/cardTypes';
import { featureBbox, featureInViewport, matchesRouteQuery, searchRouteResults, searchStopResults } from '../utils/searchResults';
import { FEATURES, PERIOD_LABELS, PERIOD_KEYS, type PeriodKey } from '../../shared/config';
import { buildRouteTileFilter } from '../../shared/routeTileFilter';
import { collectStopHubSiblings, stopHubCandidates } from '../utils/stopHub';
import { isLimitedService } from '../../shared/irregularRoutes';
import { buildRouteKey } from '../../shared/routeKey';
import { cardIrregularFeatures } from '../../shared/frequencySegmentFilters';
import { type DayType } from '../../shared/rules/days';

export type { DayType };

export type AgencyLayers = BaseAgencyLayers;

export type { ShapeProperties };

export interface LimitedServiceRoute {
  key: string;
  agencySlug: string;
  agencyName: string;
  routeShortName: string;
  routeLongName?: string | null;
  routeType?: number;
}

export const routeKey = (p: ShapeProperties) => buildRouteKey(
  p.agencySlug ?? p.agencyName ?? '',
  p.routeId,
  p.routeBranch,
);

export type { HoveredBranch };

export type { PeriodKey };
export type { TimePeriod };

// No label for 'all': the map has no All day option (CIV-1097, CIV-1451); 'all' is only the internal default.
export { PERIOD_LABELS };

export { PERIOD_KEYS };

export interface IntervalFilters {
  query: string;
  maxHeadway: number;
  agencies: Set<string>; // slugs
  modes: Set<number>;    // route_type
  day: DayType;
  period: TimePeriod;
  selectedStop: string | null; // stopId
  selectedRoute?: string | null; // identifies the route whose details are open; it must still pass map filters
  bounds?: ViewportBounds | null; // current map viewport; stats are scoped to it when set
  hideSpan?: boolean; // hide routes with no sustained tier (irregular/peak-only/school-run service)
  hideLimitedService?: boolean; // hide explicitly time-limited service without hiding regular infrequent routes
  livePollingOnly?: boolean; // only show routes covered by Atlas's GTFS-RT adherence polling
  showCorridorBand?: boolean; // Corridors app is open; always pass isCorridor features through for band rendering
  hoveredBranch?: HoveredBranch | null; // reveal + highlight this headsign branch on the map
}

export interface ViewportBounds {
  s: number;
  w: number;
  n: number;
  e: number;
}

// CIV-5855: the route filter predicate lives in shared/routeFilter.ts (scripts' audits read it too); re-exported here.
import { passesRouteFilter } from '../../shared/routeFilter';
export { passesRouteFilter };

/**
 * A route is represented by one or more direction/branch features. Worst-direction values are
 * stamped route-wide on every feature, so a feature can only pass when every direction meets the
 * threshold; "some feature passes" is therefore the worst-direction rule and matches what the map
 * draws. (A feature that fails on its own — an unsustained short-turn — is hidden on the map but
 * does not make the route's regular service fail.)
 */
export function anyFeaturePassesRouteFilter(
  features: GeoJSON.Feature[],
  slug: string,
  filters: Parameters<typeof passesRouteFilter>[2],
  routesForStop: { slug: string; routeIds: Set<string> } | null,
): boolean {
  return features.some(feature => passesRouteFilter(
    feature.properties as ShapeProperties,
    slug,
    filters,
    routesForStop,
  ));
}

/**
 * CIV-4193: one agency's filtered layer, kept per agency collection while the filter inputs stay the same (the caller makes a
 * new cache when they change). An agency joining the map (search prefetches while typing) then filters only itself, not
 * every agency again. A null entry: nothing of that agency passes.
 */
type AgencyFilterCache = WeakMap<GeoJSON.FeatureCollection, GeoJSON.FeatureCollection | null>;

function filterAgencyLayers(
  layers: AgencyLayers,
  filters: Parameters<typeof passesRouteFilter>[2],
  routesForStop: { slug: string; routeIds: Set<string> } | null,
  options?: { skipFrequency?: boolean },
  cache?: AgencyFilterCache,
): AgencyLayers {
  const result: AgencyLayers = {};
  for (const [slug, fc] of Object.entries(layers)) {
    let filtered = cache?.get(fc);
    if (filtered === undefined) {
      const filteredFeatures = fc.features.filter(feature => passesRouteFilter(
        feature.properties as ShapeProperties,
        slug,
        filters,
        routesForStop,
        options,
      ));
      filtered = filteredFeatures.length > 0 ? { ...fc, features: filteredFeatures } : null;
      cache?.set(fc, filtered);
    }
    if (filtered) result[slug] = filtered;
  }
  return result;
}

// One copy of the feature box and the viewport test lives in utils/searchResults; these keep their names here.
export { featureBbox, featureInViewport as inViewport };

export function useIntervalStats(layers: AgencyLayers, filters: IntervalFilters) {
  const { query, maxHeadway, agencies, modes, day, period, selectedStop, selectedRoute, bounds, hideSpan, hideLimitedService, livePollingOnly, showCorridorBand, hoveredBranch } = filters;
  // As typed: the search functions fold it themselves (searchFold), and a route number needs its hyphens ("1-2" is not 12).
  const q = query.trim();
  // Bounds update on every map moveend — defer stats/search so pan/zoom stays smooth.
  // Tile filters and layer filtering do not depend on bounds.
  const deferredBounds = useDeferredValue(bounds);

  const allFeatures = useMemo(() => {
    // Reuse feature objects when agencySlug is already stamped (avoids re-cloning
    // thousands of geometries on every layers identity change after the first stamp).
    const out: GeoJSON.Feature[] = [];
    for (const [slug, fc] of Object.entries(layers)) {
      if (slug.endsWith('-corridors')) continue;
      for (const f of fc.features) {
        const p = f.properties as Record<string, unknown> | null;
        if (p && p.agencySlug === slug) {
          out.push(f);
        } else {
          out.push({
            type: 'Feature',
            geometry: f.geometry,
            properties: { ...p, agencySlug: slug },
          });
        }
      }
    }
    return out;
  }, [layers]);

  // Find routes for selected stop if any. selectedStop is now "agencySlug::stopId"
  const routesForStop = useMemo(() => {
    if (!selectedStop) return null;
    const parts = selectedStop.split('::');
    const [agencySlug, stopId] = parts.length === 2 ? parts : [null, selectedStop];

    const stopFeature = allFeatures.find(f => {
      const p = f.properties as any;
      if (agencySlug && p.agencySlug !== agencySlug) return false;
      return p.stopId === stopId;
    });

    if (!stopFeature || stopFeature.geometry.type !== 'Point') return null;
    const props = stopFeature.properties as any;
    const stopName = props.stopName;
    const slug = props.agencySlug;
    const [clickLon, clickLat] = stopFeature.geometry.coordinates;

    const candidates = stopHubCandidates(allFeatures);

    const hub = collectStopHubSiblings(clickLat, clickLon, slug, stopName, candidates);

    return {
      slug,
      routeIds: hub.allRouteIds,
      stopName,
      siblingIdsByAgency: hub.siblingIdsByAgency,
    };
  }, [allFeatures, selectedStop]);

  const matchesQuery = useCallback((p: ShapeProperties) => matchesRouteQuery(p, q), [q]);

  // CIV-2925: with "hide irregular routes" on, the lines whose card reads "Irregular" in the period leave the count and the
  // lists as they leave the map (cardIrregularFeatures, the card's own model).
  const cardIrregular = useMemo(() => (hideSpan && period ? cardIrregularFeatures(layers, period) : null), [hideSpan, layers, period]);
  // CIV-4193: each feature's route-filter result and each agency's filtered layer, kept while the filter inputs stay the same,
  // so agencies joining the map don't rerun the filter over every feature already on it. Deps: the inputs passesRouteFilter
  // reads (the memos below list the same ones).
  const passesCache = useMemo(() => new WeakMap<object, boolean>(),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [maxHeadway, agencies, modes, day, period, routesForStop, hideSpan, hideLimitedService, livePollingOnly, showCorridorBand, selectedRoute]);
  const mapFilterCache = useMemo<AgencyFilterCache>(() => new WeakMap(),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [maxHeadway, agencies, modes, day, period, routesForStop, hideSpan, hideLimitedService, livePollingOnly, showCorridorBand, selectedRoute]);
  const segmentFilterCache = useMemo<AgencyFilterCache>(() => new WeakMap(),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [agencies, modes, day, routesForStop, hideSpan, hideLimitedService, livePollingOnly, showCorridorBand]);
  const visibleFeatures = useMemo(() =>
    allFeatures.filter(f => {
      const p = f.properties as unknown as ShapeProperties;
      let passes = passesCache.get(p);
      if (passes === undefined) {
        // CIV-6342: the lines the map draws faded count as routes on it.
        passes = passesRouteFilter(p, p.agencySlug ?? '', { ...filters, partPeriodLines: FEATURES.partPeriodLines }, routesForStop);
        passesCache.set(p, passes);
      }
      return passes && !cardIrregular?.has(p);
    }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [allFeatures, passesCache, cardIrregular]);

  // Feeds the #317 qualifying-segment overlay (computeFrequencySegmentOverlay), which needs
  // partial-match routes the frequency check would otherwise exclude entirely -- see
  // skipFrequency's doc comment on passesRouteFilter. maxHeadway/period are intentionally not
  // deps here since skipFrequency means they no longer affect this computation.
  const filteredLayers = useMemo(() => {
    return filterAgencyLayers(layers, filters, routesForStop, { skipFrequency: true }, segmentFilterCache);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers, segmentFilterCache]);

  // Full map filter for the local route fallback. Unlike filteredLayers above, this includes
  // the active frequency threshold; filteredLayers intentionally skips it for partial segments.
  const mapFilteredLayers = useMemo(() => {
    return filterAgencyLayers(layers, filters, routesForStop, undefined, mapFilterCache);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers, mapFilterCache]);

  const stats = useMemo(() => {
    // Do not publish a catalog-wide count while the map has not reported its first viewport.
    // Agency layers can arrive before MapLibre emits moveend, which used to make the badge
    // briefly count every loaded route instead of only routes in view (#382).
    if (allFeatures.length === 0 || !deferredBounds) return null;
    // Scope both counts to the viewport so "on screen" and coverage stay meaningful when zoomed in.
    // Use bbox-only intersection (cached) — full vertex scans on every pan were a main-thread
    // hitch. Badge may slightly over-count L-shaped routes whose box overlaps the view.
    // Restrict to the active service day — the map only draws the selected day's features,
    // so counting other days' variants inflates the badge (e.g. weekday-only routes on a Sunday).
    const onScreen = (f: GeoJSON.Feature) => featureInViewport(f, deferredBounds);
    const activeDay = (f: GeoJSON.Feature) => {
      const d = (f.properties as any).day;
      return d === undefined || d === day;
    };
    const routesOnly = allFeatures.filter(f => (f.properties as any).routeId && activeDay(f) && onScreen(f));
    const visibleRoutesOnly = visibleFeatures.filter(f => (f.properties as any).routeId && activeDay(f) && onScreen(f));
    const limitedServiceByKey = new Map<string, LimitedServiceRoute>();
    for (const f of routesOnly) {
      const p = f.properties as unknown as ShapeProperties;
      if (!isLimitedService(p)) continue;
      const key = routeKey(p);
      if (limitedServiceByKey.has(key)) continue;
      limitedServiceByKey.set(key, {
        key,
        agencySlug: p.agencySlug ?? p.agencyName ?? '',
        agencyName: p.agencyName ?? p.agencySlug ?? '',
        routeShortName: p.routeShortName ?? '',
        routeLongName: p.routeLongName ?? null,
        routeType: p.routeType,
      });
    }

    // CIV-5801: where the filters leave no route in view, the routes in view that every filter but the frequency keeps, so
    // the map's empty-view note blames the frequency only when it is the cause (rail in Kingston is the mode filter's doing).
    // Then the same with any mode too, so the note knows which filter to name and clear.
    const inViewWithout = (cleared: Partial<IntervalFilters>) => new Set(routesOnly
      .filter(f => { const p = f.properties as unknown as ShapeProperties; return passesRouteFilter(p, p.agencySlug ?? '', { ...filters, ...cleared, partPeriodLines: FEATURES.partPeriodLines }, routesForStop) && !cardIrregular?.has(p); })
      .map(f => routeKey(f.properties as unknown as ShapeProperties))).size;
    const emptyView = visibleRoutesOnly.length ? null : {
      ...(Number.isFinite(maxHeadway) ? { matchingAnyFrequency: inViewWithout({ maxHeadway: Infinity }) } : {}),
      ...(modes.size ? { matchingAnyMode: inViewWithout({ maxHeadway: Infinity, modes: new Set() }) } : {}),
    };
    return {
      total: new Set(routesOnly.map(f => routeKey(f.properties as unknown as ShapeProperties))).size,
      matching: new Set(visibleRoutesOnly.map(f => routeKey(f.properties as unknown as ShapeProperties))).size,
      ...emptyView,
      limitedService: limitedServiceByKey.size,
      limitedServiceRoutes: [...limitedServiceByKey.values()],
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allFeatures, visibleFeatures, deferredBounds, day, maxHeadway, cardIrregular]);

  const routeNamesMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of allFeatures) {
      // Route vs stop by properties: routes with no map shape are Points too.
      if ((f.properties as any).routeId && (f.properties as any).stopId == null) {
        const p = f.properties as any;
        const key = `${p.agencySlug}::${p.routeId}`;
        if (p.routeShortName) {
          map.set(key, p.routeShortName);
        }
      }
    }
    return map;
  }, [allFeatures]);

  const searchMatchResults = useMemo(() => {
    if (q === '') return null;
    return searchRouteResults(allFeatures, q, deferredBounds ?? null);
  }, [allFeatures, q, deferredBounds]);

  const searchStopMatchResults = useMemo(() => {
    if (q === '') return null;
    return searchStopResults(allFeatures, q, deferredBounds ?? null, routeNamesMap);
  }, [allFeatures, q, deferredBounds, routeNamesMap]);

  const searchMatches = (searchMatchResults?.length ?? 0) + (searchStopMatchResults?.length ?? 0) || null;

  // The map's route filter: the tile side of passesRouteFilter, from one builder (CIV-1011 #8).
  const tileFilter = useMemo((): any => buildRouteTileFilter({
    agencies, day, modes, period, maxHeadway, hideSpan, hideLimitedService,
    // Hovering an inbound branch on the selected route shows that direction for it; all others stay direction 0.
    // A stop card row does the same for its own route (CIV-1053); its route line keeps both directions.
    hoveredDirection: hoveredBranch?.directionId != null && (hoveredBranch.routeKey ?? selectedRoute)
      ? { routeKey: (hoveredBranch.routeKey ?? selectedRoute)!, directionId: hoveredBranch.directionId }
      : null,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [agencies, day, hideLimitedService, hideSpan, modes, maxHeadway, period, hoveredBranch, selectedRoute]);

  return { stats, searchMatches, searchMatchResults, searchStopMatchResults, matchesQuery, q, filteredLayers, mapFilteredLayers, routesForStop, tileFilter };
}
