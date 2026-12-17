import { agencyCount } from '../../../shared/agencyGroups';
import { MAP_OVERLAY_VARS, publishMapOverlayVar } from '../../mapOverlayLayout';
import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { anyFeaturePassesRouteFilter, useIntervalStats, type ShapeProperties } from '../../hooks/useIntervalStats';
import type { ViewportBounds, TimePeriod, DayType } from '../../hooks/useIntervalStats';
import type { Agency } from '../../App';
import { VIEWPORT_BBOX_PAD } from '../../../shared/config';
import { splitRouteKey } from '../../../shared/routeKey';
import { FREQUENT_WINDOW_LABELS } from '../../../shared/frequentService';
import { getRegionalView, parseUrlView } from '../../utils/regionView';
import { selectFrequentServiceFeatures, type ServiceViewChoices } from '../../components/Interval/map/useOverlaySources';
import { countNightRoutesInView } from '../../utils/nightRoutesInView';
import { useViewport } from '../../context/ViewportContext';
import { areaFitZoom } from '../../../shared/areaIndex';
import { frequentNoRoutesNotice, nightNoRoutesNotice } from '../../../shared/noticeCopy';
import { useIndexSearch } from '../../hooks/useIndexSearch';
import { mergeRouteResults, mergeStopResults } from '../../utils/searchResults';
import { isInCardLayer } from '../../utils/cardLayer';

export function useViewportBounds({ initialMapCenter, initialMapBounds, agencies }: {
  initialMapCenter: ReturnType<typeof parseUrlView>;
  initialMapBounds: [number, number, number, number] | null;
  agencies: Agency[];
}) {
  // Start agency loading from a deep-linked map location instead of waiting for
  // MapLibre to report its first move. A stalled route tile must not leave the
  // data loader using the Toronto default while the map is elsewhere.
  const initialAgencyBounds = useMemo<ViewportBounds | null>(() => {
    if (!initialMapCenter && initialMapBounds) {
      const [s, w, n, e] = initialMapBounds;
      return { s, w, n, e };
    }
    if (!initialMapCenter) return null;
    return {
      s: initialMapCenter.lat - VIEWPORT_BBOX_PAD.lat,
      w: initialMapCenter.lon - VIEWPORT_BBOX_PAD.lon,
      n: initialMapCenter.lat + VIEWPORT_BBOX_PAD.lat,
      e: initialMapCenter.lon + VIEWPORT_BBOX_PAD.lon,
    };
  }, [initialMapCenter, initialMapBounds]);
  const [bounds, setBounds] = useState<ViewportBounds | null>(initialAgencyBounds);
  const [mapZoom, setMapZoom] = useState(initialMapCenter?.zoom ?? (initialMapBounds ? areaFitZoom(initialMapBounds) : undefined) ?? getRegionalView(agencies).zoom);
  const onBoundsChange = useCallback((b: ViewportBounds, z?: number) => {
    setBounds(b);
    if (z !== undefined) setMapZoom(z);
  }, []);
  // Compare side B reports its own view. It is read only while the maps are unlinked (then B loads its
  // own agencies); it never replaces A's bounds, which drive A's agency loading, stats and "In view".
  const [boundsB, setBoundsB] = useState<ViewportBounds | null>(null);
  const [zoomB, setZoomB] = useState<number | undefined>(undefined);
  const onBoundsChangeB = useCallback((b: ViewportBounds, z?: number) => {
    setBoundsB(b);
    setZoomB(z);
  }, []);
  return { bounds, mapZoom, onBoundsChange, boundsB, zoomB, onBoundsChangeB };
}

export function useMapErrorsCard({ isPhoneScreen, showUi, nightServiceView }: {
  isPhoneScreen: boolean;
  showUi: boolean;
  nightServiceView: boolean;
}) {
  // Phones (CIV-1057): the map's error notices, as one "Error" pill in the footer row; a tap opens their card in
  // Near You's slot, with the messages it opened with, closed by a tap outside like Near You.
  const [phoneMapErrors, setPhoneMapErrors] = useState<string[]>([]);
  const [listedMapErrors, setListedMapErrors] = useState<string[] | null>(null);
  const phoneErrorsInRow = isPhoneScreen && phoneMapErrors.length > 0;
  /** The bottom-right counts row is on (Live hides it); Live's "Unable to load" badge shows in it regardless (CIV-1768). */
  const countsRowShown = showUi || nightServiceView || phoneErrorsInRow;
  const mapErrorsPanelRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!isPhoneScreen) setListedMapErrors(null); }, [isPhoneScreen]);
  useEffect(() => {
    if (!listedMapErrors) return;
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (mapErrorsPanelRef.current?.contains(target) || isInCardLayer(target)) return;
      if ((target as Element).closest?.('[data-map-errors-pill]')) return;
      setListedMapErrors(null);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [listedMapErrors]);
  return { phoneMapErrors, setPhoneMapErrors, listedMapErrors, setListedMapErrors, phoneErrorsInRow, countsRowShown, mapErrorsPanelRef };
}

export function useMergedSearch({ agencies, searchFocused, query, bounds, layers, loadedRouteMatches, loadedStopMatches }: {
  agencies: Agency[];
  searchFocused: boolean;
  query: string;
  bounds: ViewportBounds | null;
  layers: Record<string, GeoJSON.FeatureCollection>;
  loadedRouteMatches: ReturnType<typeof useIntervalStats>['searchMatchResults'];
  loadedStopMatches: ReturnType<typeof useIntervalStats>['searchStopMatchResults'];
}) {
  // Routes and stops of agencies not loaded yet, from the release's search index (CIV-1048).
  const catalogAgencyNames = useMemo(() => new Map(agencies.map(a => [a.slug, a.name])), [agencies]);
  const timezones = useMemo(() => new Map(agencies.map(a => [a.slug, a.timezone])), [agencies]);
  const indexSearch = useIndexSearch(searchFocused ? query : '', bounds ?? null, catalogAgencyNames, timezones);
  const loadedSearchSlugs = useMemo(() => new Set(Object.keys(layers)), [layers]);
  const searchMatchResults = useMemo(
    () => mergeRouteResults(loadedRouteMatches, indexSearch.routes, loadedSearchSlugs),
    [loadedRouteMatches, indexSearch.routes, loadedSearchSlugs],
  );
  const searchStopMatchResults = useMemo(
    () => mergeStopResults(loadedStopMatches, indexSearch.stops, loadedSearchSlugs),
    [loadedStopMatches, indexSearch.stops, loadedSearchSlugs],
  );
  return { indexSearch, searchMatchResults, searchStopMatchResults };
}

export function useResearchCounts({ nightServiceView, nightServiceFrequency, frequentServiceView, frequentServiceDays, frequentServiceFrequency, frequentServiceWindow, selectedModes, layers, agencies, isLoading }: ServiceViewChoices & {
  layers: Record<string, GeoJSON.FeatureCollection>;
  agencies: Agency[];
  isLoading: boolean;
}) {
  // Whole routes and agencies for the research modes' stat pills, counted from the routes each overlay
  // draws (the night index has no 30 minute data, so it cannot answer for both settings). Night counts the
  // routes in view, the same count as its list (#1233).
  const { bounds: viewBounds } = useViewport();
  const researchCounts = useMemo(() => {
    if (!nightServiceView && !frequentServiceView) return null;
    if (nightServiceView) {
      const night = countNightRoutesInView(layers, nightServiceFrequency, viewBounds, slug => agencies.find(a => a.slug === slug)?.parentAgency);
      return night.routes === 0 ? null : night;
    }
    const features = selectFrequentServiceFeatures(layers, { frequentServiceDays, frequentServiceFrequency, frequentServiceWindow, selectedModes });
    if (features.length === 0) return null;
    // One entry per agency or region (shared/agencyGroups.ts): a parent's feeds count once, and so does a route in two of them.
    const parentOf = new Map(agencies.map(a => [a.slug, a.parentAgency]));
    const routes = new Set<string>();
    const agencySlugs = new Set<string>();
    for (const feature of features) {
      const p = feature.properties as Record<string, unknown>;
      const slug = String(p.agencySlug ?? '');
      routes.add(`${parentOf.get(slug) ?? slug}::${p.routeShortName ?? ''}::${p.routeLongName ?? ''}`);
      agencySlugs.add(slug);
    }
    return { routes: routes.size, agencies: agencyCount([...agencySlugs].map(slug => ({ slug, parentAgency: parentOf.get(slug) }))) };
  }, [nightServiceView, nightServiceFrequency, viewBounds, frequentServiceView, layers, frequentServiceDays, frequentServiceFrequency, frequentServiceWindow, selectedModes, agencies]);

  // A research mode with nothing drawn once its networks have loaded says why on the map, where the count pills would
  // be (CIV-959 gap 11): Night reuses its list's line (N52), Frequent Service states its own rule (N129).
  const researchEmptyNotice = (nightServiceView || frequentServiceView) && !researchCounts && !isLoading && Object.keys(layers).length > 0
    ? (nightServiceView
      ? nightNoRoutesNotice(nightServiceFrequency)
      : frequentNoRoutesNotice(frequentServiceFrequency, FREQUENT_WINDOW_LABELS[frequentServiceWindow], frequentServiceDays))
    : null;
  return { researchCounts, researchEmptyNotice };
}

export function useSelectedRouteOutOfFilter({ selectedRoute, frequentServiceView, nightServiceView, bustangView, maxHeadway, period, day, layers, selectedAgencies, selectedModes, hideSpan, hideLimitedService, livePollingOnly, routesForStop }: {
  selectedRoute: string | null;
  frequentServiceView: boolean;
  nightServiceView: boolean;
  bustangView: boolean;
  maxHeadway: number;
  period: TimePeriod;
  day: DayType;
  layers: Record<string, GeoJSON.FeatureCollection>;
  selectedAgencies: Set<string>;
  selectedModes: Set<number>;
  hideSpan: boolean;
  hideLimitedService: boolean;
  livePollingOnly: boolean;
  routesForStop: ReturnType<typeof useIntervalStats>['routesForStop'];
}) {
  const selectedRouteOutOfFilter = useMemo(() => {
    if (!selectedRoute || frequentServiceView || nightServiceView || bustangView || (maxHeadway === Infinity && period === 'all')) return false;
    const { agencySlug: slug, routeId, routeBranch } = splitRouteKey(selectedRoute);
    const features = layers[slug]?.features.filter(f => {
      const p = f.properties as ShapeProperties;
      return p?.routeId === routeId
        && (!routeBranch || p.routeBranch === routeBranch)
        && (p.day === undefined || p.day === day);
    });
    if (!features?.length) return false;
    return !anyFeaturePassesRouteFilter(features, slug, {
      maxHeadway,
      agencies: selectedAgencies,
      modes: selectedModes,
      day,
      period,
      hideSpan,
      hideLimitedService,
      livePollingOnly,
      showCorridorBand: false,
      selectedRoute: null,
    }, routesForStop);
  }, [day, frequentServiceView, bustangView, hideLimitedService, hideSpan, layers, livePollingOnly, maxHeadway, period, routesForStop, selectedAgencies, selectedModes, selectedRoute, nightServiceView]);
  return selectedRouteOutOfFilter;
}

export function useFooterHeight() {
  // The footer row's height, so the map notice pill sits above the pills however far they wrap (CIV-1057).
  const footerRowRef = useRef<HTMLDivElement>(null);
  const [footerHeight, setFooterHeight] = useState<number | null>(null);
  useEffect(() => {
    const el = footerRowRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const h = Math.round(el.getBoundingClientRect().height) || null;
      setFooterHeight(h);
      // On the page root too, for the overlays outside the map app (History's scrubber, the update banner; CIV-1136).
      publishMapOverlayVar(MAP_OVERLAY_VARS.footerHeight, h ? `${h}px` : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => { observer.disconnect(); publishMapOverlayVar(MAP_OVERLAY_VARS.footerHeight, null); };
  }, []);
  return { footerRowRef, footerHeight };
}
