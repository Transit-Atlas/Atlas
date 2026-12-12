import { useMemo, useCallback, useDeferredValue } from 'react';
import type { AgencyLayers as BaseAgencyLayers } from '../hooks/useAgencyData';
import type { HoveredBranch, ShapeProperties, TimePeriod } from '../../shared/cardTypes';
import { matchesRouteQuery, searchRouteResults, searchStopResults } from '../utils/searchResults';
import { isLivePollingRoute } from '../utils/livePolling';
import { PERIOD_LABELS, PERIOD_KEYS, type PeriodKey } from '../../shared/config';
import { buildRouteTileFilter, routeFeaturePassesMapFilter } from '../../shared/routeTileFilter';
import { effectiveMode } from '../../shared/modes';
import { collectStopHubSiblings, stopHubCandidates } from '../utils/stopHub';
import { isHiddenByIrregularFilter, isLimitedService } from '../../shared/irregularRoutes';
import { buildRouteKey } from '../../shared/routeKey';
import { cardIrregularFeatures } from '../../shared/frequencySegments';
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

// Shared filter predicate for both visibleFeatures and filteredLayers.
// slug is passed explicitly so the caller can use p.agencySlug (flat array path)
// or the layer key (per-layer iteration path).
export function passesRouteFilter(
  p: ShapeProperties,
  slug: string,
  filters: { maxHeadway: number; agencies: Set<string>; modes: Set<number>; day: string; period?: TimePeriod; hideSpan?: boolean; hideLimitedService?: boolean; livePollingOnly?: boolean; showCorridorBand?: boolean; selectedRoute?: string | null },
  routesForStop: { slug: string; routeIds: Set<string> } | null,
  // skipFrequency: day/agency/mode/hideSpan/live-polling still apply, but the frequency check
  // does not. Used only to feed the #317 qualifying-segment overlay, which applies the same
  // shared frequency rule itself (computeFrequencySegmentOverlay) before drawing anything.
  options?: { skipFrequency?: boolean },
): boolean {
  const isCorridor = !!p.isCorridor;
  // routesForStop drives stop-card sidebar and map dimming (sibling stopHeadways match)

  // Strip -corridors suffix so corridor layers (keyed as "{slug}-corridors") still pass the agency filter.
  const agencySlug = slug.endsWith('-corridors') ? slug.slice(0, -10) : slug;
  if (filters.agencies.size > 0 && !filters.agencies.has(agencySlug)) return false;
  if (filters.livePollingOnly && p.routeId && !isLivePollingRoute(slug, p.routeShortName)) return false;

  if (isCorridor) {
    // showCorridorBand: Corridors app is open — always pass corridor features through so MapCanvas
    // can render the band; the band uses its own styling and doesn't need the frequency filter.
    // Otherwise corridors never show: the Corridors view is retired, and with it the corridor filter.
    return !!filters.showCorridorBand;
  }

  // A route feature passes exactly when the map draws it (CIV-1135): the map's own route filter expression
  // (buildRouteTileFilter: agency, day, irregular, limited service, mode and the one frequency rule) evaluated on
  // the feature, so the counter and the lines can never disagree. Both directions count (RGRTA 22 dir1 every 15 while
  // dir0 is every 30 is not hidden). skipFrequency drops only the frequency clause (the #317 overlay applies it itself).
  if (p.routeId != null && !isCorridor) {
    return routeFeaturePassesMapFilter(p, {
      agencies: filters.agencies,
      day: filters.day,
      modes: filters.modes,
      period: options?.skipFrequency ? 'all' : filters.period ?? 'all',
      maxHeadway: options?.skipFrequency ? Infinity : filters.maxHeadway,
      hideSpan: filters.hideSpan,
      hideLimitedService: filters.hideLimitedService,
    }, agencySlug);
  }

  // Stops and corridors: their own checks, not the route filter.
  if (filters.modes.size > 0) {
    // On-demand matches booked routes (CIV-1006) as well as the zones.
    const routeModes = [...filters.modes];
    const modeSlug = (p as ShapeProperties).agencySlug ?? agencySlug;
    if (!routeModes.includes(effectiveMode({
      routeType: p.routeType,
      routeLongName: p.routeLongName,
      routeShortName: p.routeShortName,
      agencySlug: modeSlug,
      bookingRequired: (p as ShapeProperties).bookingRequired,
    }))) return false;
  }
  if (p.day !== undefined && p.day !== filters.day) return false;
  if (filters.hideSpan && isHiddenByIrregularFilter(p)) return false;
  if (filters.hideLimitedService && isLimitedService(p)) return false;
  // Stops and other non-route features are not subject to the frequency threshold.
  return true;
}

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

// bbox per feature: [minLon, minLat, maxLon, maxLat]; cached per feature object
const bboxCache = new WeakMap<GeoJSON.Feature, [number, number, number, number]>();

/** Bounding box for viewport culling. Handles Point / LineString / MultiLineString. */
export function featureBbox(f: GeoJSON.Feature): [number, number, number, number] {
  const cached = bboxCache.get(f);
  if (cached) return cached;
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  const g = f.geometry;
  if (!g) {
    const empty: [number, number, number, number] = [0, 0, 0, 0];
    bboxCache.set(f, empty);
    return empty;
  }
  const absorb = (lon: number, lat: number) => {
    if (lon < minLon) minLon = lon;
    if (lat < minLat) minLat = lat;
    if (lon > maxLon) maxLon = lon;
    if (lat > maxLat) maxLat = lat;
  };
  if (g.type === 'Point') {
    absorb(g.coordinates[0], g.coordinates[1]);
  } else if (g.type === 'LineString') {
    for (const [lon, lat] of g.coordinates) absorb(lon, lat);
  } else if (g.type === 'MultiLineString') {
    for (const line of g.coordinates) {
      for (const [lon, lat] of line) absorb(lon, lat);
    }
  }
  const bbox: [number, number, number, number] = [minLon, minLat, maxLon, maxLat];
  bboxCache.set(f, bbox);
  return bbox;
}

/** Fast viewport test: bbox intersection only (O(1) after first bbox compute). */
export function inViewport(f: GeoJSON.Feature, b: ViewportBounds): boolean {
  const [minLon, minLat, maxLon, maxLat] = featureBbox(f);
  return maxLon >= b.w && minLon <= b.e && maxLat >= b.s && minLat <= b.n;
}

export function useIntervalStats(layers: AgencyLayers, filters: IntervalFilters) {
  const { query, maxHeadway, agencies, modes, day, period, selectedStop, selectedRoute, bounds, hideSpan, hideLimitedService, livePollingOnly, showCorridorBand, hoveredBranch } = filters;
  const q = query.trim().toLowerCase();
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
        passes = passesRouteFilter(p, p.agencySlug ?? '', filters, routesForStop);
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
    const onScreen = (f: GeoJSON.Feature) => inViewport(f, deferredBounds);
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

    return {
      total: new Set(routesOnly.map(f => routeKey(f.properties as unknown as ShapeProperties))).size,
      matching: new Set(visibleRoutesOnly.map(f => routeKey(f.properties as unknown as ShapeProperties))).size,
      limitedService: limitedServiceByKey.size,
      limitedServiceRoutes: [...limitedServiceByKey.values()],
    };
  }, [allFeatures, visibleFeatures, deferredBounds, day]);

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
