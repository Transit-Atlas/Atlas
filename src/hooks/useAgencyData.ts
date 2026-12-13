import { useState, useEffect, useRef, useCallback, useMemo, startTransition } from 'react';
import type { Agency } from '../App';
import { AgencyFileNotFoundError, agencyGeoDayOnly, fetchAgencyGeo, fetchAgencyGeoForDay, fetchAgencyGeoOtherDays, getCachedAgencyGeo, fetchAgencyCorridors, getCachedAgencyCorridors } from '../lib/agencyGeo';
import type { DayType } from '../../shared/rules/days';
import { getAgencyArtifactUrls, DEFAULT_MAP_CENTER, AGENCY_BBOX_PAD, VIEWPORT_BBOX_PAD } from '../../shared/config';
import { DETAIL_GEOJSON_MIN_ZOOM } from '../../shared/rules/limits';
import type { HeadwayByHour, RouteProperties } from '../../shared/routeProperties';
import type { AgencyLayers } from '../../shared/cardTypes';
import type { ViewportBounds } from './useIntervalStats';
import { getSavedView } from '../utils/regionView';
import { agencySlugsToPrefetchForSearch } from '../utils/agencySearch';
import { pruneAgencyLayers, MAX_AGENCY_LAYERS_IN_REACT } from './agencyLayerPrune';
import { agencyPreviewOnly, agencyShowsValueOf } from '../../shared/agencyShows';
export type { HeadwayByHour, RouteProperties };
export type ShapeProperties = RouteProperties;

export type { AgencyLayers };

// Used before the map reports its first moveend.
// Built from the saved view so returning Montreal users don't load Toronto agencies first.
function buildInitialBounds(): ViewportBounds {
  const saved = getSavedView();
  const lat = saved?.lat ?? DEFAULT_MAP_CENTER[0];
  const lon = saved?.lon ?? DEFAULT_MAP_CENTER[1];
  return {
    s: lat - VIEWPORT_BBOX_PAD.lat,
    w: lon - VIEWPORT_BBOX_PAD.lon,
    n: lat + VIEWPORT_BBOX_PAD.lat,
    e: lon + VIEWPORT_BBOX_PAD.lon,
  };
}
const INITIAL_BOUNDS = buildInitialBounds();
const MAX_CONCURRENT_AGENCY_FETCHES = 6;
/** Viewport agencies that wait for the tiles go one at a time until the first settles, then this many at once. */
const LOW_PRIORITY_CONCURRENCY_FIRST = 1;
const LOW_PRIORITY_CONCURRENCY = 3;
/** CIV-4184: agencies that finish loading within this window join the map together, in one update (see addAgencyLayer). */
const AGENCY_LAYER_BATCH_MS = 100;
export { DETAIL_GEOJSON_MIN_ZOOM };

export function shouldLoadAgencyDetails(zoom: number | undefined, searchQuery: string): boolean {
  return zoom === undefined || zoom >= DETAIL_GEOJSON_MIN_ZOOM || searchQuery.trim().length > 0;
}

interface AgencyLoadSession {
  cancelled: boolean;
  loadedSlugs: Set<string>;
  queuedSlugs: Set<string>;
  fetchQueue: Agency[];
  /** Viewport agencies nothing is waiting on yet: fetched one at a time once the gate opens. */
  lowQueue: Agency[];
  /** Whether low-priority fetches may start (the tiles have settled). */
  lowEnabled: boolean;
  /** Set once any fetch has settled, which lets the low-priority queue widen. */
  anySettled: boolean;
  activeFetches: number;
  /** CIV-5061: agencies read for one day only, waiting for their other days (read only once needed). */
  dayOnly: Map<string, { agency: Agency; day: DayType }>;
  /** Agencies queued for the viewport alone (nothing on screen waits for them), so one day of them is enough at first. */
  viewportOnly: Set<string>;
  /** Other days on their way, by agency, so a view that needs one in the meantime waits for it as loading. */
  otherDaysInflight: Map<string, Promise<GeoJSON.FeatureCollection | null>>;
  /** Agencies whose other days the view is waiting for, counted as loading once. */
  counting: Set<string>;
}

/**
 * #1899: a hidden agency (shown only in dev) whose route file isn't in the data release was never published, which is
 * normal for a hidden agency, not a load failure: no retry and no "couldn't load" pill.
 */
export function isUnpublishedHiddenAgency(agency: Pick<Agency, 'slug' | 'shows'>, err: unknown): boolean {
  return agencyShowsValueOf(agency, 'map') !== 'public' && err instanceof AgencyFileNotFoundError;
}

/** Stamp agencySlug on feature properties once so stats/search can reuse objects without recloning. */
function stampAgencySlug(data: GeoJSON.FeatureCollection, slug: string): GeoJSON.FeatureCollection {
  for (const f of data.features) {
    const p = f.properties as Record<string, unknown> | null;
    if (!p || p.agencySlug !== slug) {
      f.properties = { ...p, agencySlug: slug };
    }
  }
  return data;
}

export function getAgencyBbox(agency: Agency): [number, number, number, number] {
  if (agency.bbox) return agency.bbox;
  const [lat, lon] = agency.center;
  return [
    lat - AGENCY_BBOX_PAD.lat,
    lon - AGENCY_BBOX_PAD.lon,
    lat + AGENCY_BBOX_PAD.lat,
    lon + AGENCY_BBOX_PAD.lon,
  ];
}

/**
 * #1618 (CIV-5250): where choosing an agency frames the map, [west, south, east, north]: its routes' extent from the agency
 * index (getAgencyBbox), else `fallback`. Live and Studio framed the Live polling area instead, which for Burlington
 * reaches Milton and Toronto's edge, so the pick opened zoomed out with Burlington in a corner.
 */
export function agencyFrameBounds(agencies: readonly Agency[], slug: string, fallback?: readonly [number, number, number, number]): [number, number, number, number] | null {
  const agency = agencies.find(a => a.slug === slug);
  if (agency) { const [s, w, n, e] = getAgencyBbox(agency); return [w, s, e, n]; }
  return fallback ? [...fallback] as [number, number, number, number] : null;
}

/** Slugs of the agencies the map is currently showing in detail (what the data hook would load). */
export function viewportAgencySlugs(agencies: Agency[], bounds: ViewportBounds | null, zoom: number | undefined): string[] {
  if (!shouldLoadAgencyDetails(zoom, '')) return [];
  const vp = bounds ?? INITIAL_BOUNDS;
  return agencies.filter(a => bboxIntersects(getAgencyBbox(a), vp)).map(a => a.slug);
}

/**
 * Slugs of the agencies whose area (getAgencyBbox) holds the map's centre: "the city you are looking at", for the Live and
 * History tabs. Not the viewport's overlap, which reaches any agency whose wide area touches the edge of the screen, and
 * not gated on zoom, so it reads the same zoomed out over a region. It changes only when the centre crosses an area's edge.
 */
export function centreAgencySlugs(agencies: Agency[], bounds: ViewportBounds | null): string[] {
  const vp = bounds ?? INITIAL_BOUNDS;
  const lat = (vp.s + vp.n) / 2;
  const lon = (vp.w + vp.e) / 2;
  return agencies.filter(a => {
    const [s, w, n, e] = getAgencyBbox(a);
    return lat >= s && lat <= n && lon >= w && lon <= e;
  }).map(a => a.slug);
}

function bboxIntersects(
  bbox: [number, number, number, number],
  vp: ViewportBounds
): boolean {
  const [s, w, n, e] = bbox;
  return !(n < vp.s || s > vp.n || e < vp.w || w > vp.e);
}

export function useAgencyData(
  agencies: Agency[],
  bounds: ViewportBounds | null,
  options?: {
    showCorridorBand?: boolean;
    searchQuery?: string;
    zoom?: number;
    dataSaver?: boolean;
    selectedAgencySlug?: string | null;
    /** Agencies something on screen is waiting for (selected route/stop, pending handoffs): fetched first. */
    priorityAgencySlugs?: readonly string[];
    /** Load the viewport's agencies right away instead of after the tiles settle (modes that draw from the JSON). */
    urgentViewport?: boolean;
    /** Opens once the map tiles have settled; until then viewport agencies wait in the low-priority queue. */
    viewportLoadOpen?: boolean;
    /**
     * CIV-5061: the day types the view reads now. With one, the viewport's agencies are read for that day first (their
     * stops and that day's routes), and their other days only once needed; anything else reads whole agencies.
     */
    days?: readonly DayType[];
  },
) {
  const showCorridorBand = options?.showCorridorBand ?? false;
  const searchQuery = options?.searchQuery ?? '';
  const zoom = options?.zoom;
  const dataSaver = options?.dataSaver ?? false;
  const selectedAgencySlug = options?.selectedAgencySlug ?? null;
  const priorityKey = (options?.priorityAgencySlugs ?? []).join('|');
  const urgentViewport = options?.urgentViewport ?? false;
  const viewportLoadOpen = options?.viewportLoadOpen ?? true;
  const viewportLoadOpenRef = useRef(viewportLoadOpen);
  viewportLoadOpenRef.current = viewportLoadOpen;
  const daysKey = (options?.days ?? []).join('|');
  /** The one day the view reads, when it reads one; null reads whole agencies. */
  const oneDayRef = useRef<DayType | null>(null);
  oneDayRef.current = options?.days?.length === 1 ? options.days[0] : null;
  const [layers, setLayers] = useState<AgencyLayers>({});
  const [loadedCount, setLoadedCount] = useState(0);
  const [requestedCount, setRequestedCount] = useState(0);
  const [failedSlugs, setFailedSlugs] = useState<Set<string>>(new Set());
  const [unpublishedSlugs, setUnpublishedSlugs] = useState<Set<string>>(new Set());
  const loadSession = useRef<AgencyLoadSession | null>(null);
  const loadedCorridorSlugs = useRef(new Set<string>());
  // CIV-4184 (#2188): agencies that finish loading close together (search prefetches while typing, the viewport's agencies)
  // join the map in one update, as a transition, so the search box's keystrokes paint first. One update per agency remade
  // the layers object each time and reran every filter, overlay and map style on the main thread mid-typing. Each agency's
  // count joins with its layer, so loading never reads finished before its routes are in.
  const pendingLayers = useRef<AgencyLayers>({});
  const pendingLoaded = useRef(0);
  const layerFlushTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clearPendingLayers = useCallback(() => {
    clearTimeout(layerFlushTimer.current);
    layerFlushTimer.current = undefined;
    pendingLayers.current = {};
    pendingLoaded.current = 0;
  }, []);
  const scheduleLayerFlush = useCallback(() => {
    if (layerFlushTimer.current !== undefined) return;
    layerFlushTimer.current = setTimeout(() => {
      layerFlushTimer.current = undefined;
      const batch = pendingLayers.current;
      const loaded = pendingLoaded.current;
      pendingLayers.current = {};
      pendingLoaded.current = 0;
      startTransition(() => {
        if (Object.keys(batch).length > 0) setLayers(prev => ({ ...prev, ...batch }));
        if (loaded > 0) setLoadedCount(n => n + loaded);
      });
    }, AGENCY_LAYER_BATCH_MS);
  }, []);
  const addAgencyLayer = useCallback((slug: string, fc: GeoJSON.FeatureCollection) => {
    pendingLayers.current[slug] = fc;
    scheduleLayerFlush();
  }, [scheduleLayerFlush]);
  // An agency whose routes wait in the batch counts as loaded with them; one that failed (no layer) counts at once.
  const countAgencyLoaded = useCallback((slug: string) => {
    if (!(slug in pendingLayers.current)) { setLoadedCount(n => n + 1); return; }
    pendingLoaded.current++;
    scheduleLayerFlush();
  }, [scheduleLayerFlush]);
  useEffect(() => clearPendingLayers, [clearPendingLayers]);

  useEffect(() => {
    if (loadSession.current) loadSession.current.cancelled = true;
    const session: AgencyLoadSession = {
      cancelled: false,
      loadedSlugs: new Set(),
      queuedSlugs: new Set(),
      fetchQueue: [],
      lowQueue: [],
      lowEnabled: viewportLoadOpenRef.current,
      anySettled: false,
      activeFetches: 0,
      dayOnly: new Map(),
      viewportOnly: new Set(),
      otherDaysInflight: new Map(),
      counting: new Set(),
    };
    loadSession.current = session;
    loadedCorridorSlugs.current = new Set();
    clearPendingLayers();
    setLayers({});
    setLoadedCount(0);
    setRequestedCount(0);
    setFailedSlugs(new Set());
    setUnpublishedSlugs(new Set());
    return () => {
      session.cancelled = true;
      if (loadSession.current === session) loadSession.current = null;
    };
  }, [agencies, clearPendingLayers]);

  // Fetches an agency, with one automatic retry (e.g. a dropped connection) before
  // giving up. Resolves only once fully settled so the caller's activeFetches/loadedCount
  // bookkeeping counts one agency load, not one per attempt.
  // CIV-5061: an agency only the viewport needs is read for the view's one day; one something waits for is read whole.
  const attemptFetchAgency = useCallback((agency: Agency, isRetry: boolean, session: AgencyLoadSession, viewportOnly = false): Promise<void> =>
    (viewportOnly && oneDayRef.current ? fetchAgencyGeoForDay(agency, oneDayRef.current) : fetchAgencyGeo(agency))
      .then(data => {
        if (session.cancelled) return;
        const day = agencyGeoDayOnly(data);
        if (day) session.dayOnly.set(agency.slug, { agency, day });
        addAgencyLayer(agency.slug, stampAgencySlug(data, agency.slug));
        if (isRetry) {
          setFailedSlugs(prev => {
            if (!prev.has(agency.slug)) return prev;
            const next = new Set(prev);
            next.delete(agency.slug);
            return next;
          });
        }
      })
      .catch(err => {
        if (session.cancelled) return;
        if (isUnpublishedHiddenAgency(agency, err)) {
          setUnpublishedSlugs(prev => new Set(prev).add(agency.slug));
          return;
        }
        console.error(`Failed to load ${agency.slug}${isRetry ? ' (retry)' : ''}`, err);
        if (!isRetry) return attemptFetchAgency(agency, true, session, viewportOnly);
        setFailedSlugs(prev => new Set(prev).add(agency.slug));
      }),
    [addAgencyLayer]);

  // CIV-5061 (Ryan, picked 1): an agency read for one day gets its other days only when they're needed (another day, compare,
  // a card or search waiting for the agency), counted as loading so the view shows the loading state, never a short list.
  const fetchOtherDays = (session: AgencyLoadSession, slug: string): Promise<GeoJSON.FeatureCollection | null> => {
    const inflight = session.otherDaysInflight.get(slug);
    if (inflight) return inflight;
    const held = session.dayOnly.get(slug);
    if (!held) return Promise.resolve(null);
    const read = fetchAgencyGeoOtherDays(held.agency).catch(err => {
      console.error(`Failed to load the other days of ${slug}`, err);
      return null;
    }).finally(() => {
      session.dayOnly.delete(slug);
      session.otherDaysInflight.delete(slug);
    });
    session.otherDaysInflight.set(slug, read);
    return read;
  };
  const readOtherDays = useCallback((session: AgencyLoadSession, slug: string): Promise<void> => {
    if (session.counting.has(slug)) return Promise.resolve();
    session.counting.add(slug);
    setRequestedCount(n => n + 1);
    return fetchOtherDays(session, slug).then(data => {
      if (session.cancelled) return;
      if (data) addAgencyLayer(slug, stampAgencySlug(data, slug));
      countAgencyLoaded(slug);
    });
  }, [addAgencyLayer, countAgencyLoaded]);

  const pumpFetchQueue = useCallback((session: AgencyLoadSession) => {
    while (!session.cancelled) {
      // Low-priority agencies wait for the tiles, go one at a time at first, and never compete with priority fetches.
      const lowLimit = session.anySettled ? LOW_PRIORITY_CONCURRENCY : LOW_PRIORITY_CONCURRENCY_FIRST;
      const takeLow = session.fetchQueue.length === 0 && session.lowEnabled && session.activeFetches < lowLimit && session.lowQueue.length > 0;
      if (!takeLow && !(session.activeFetches < MAX_CONCURRENT_AGENCY_FETCHES && session.fetchQueue.length > 0)) break;
      const agency = (takeLow ? session.lowQueue : session.fetchQueue).shift()!;
      session.queuedSlugs.delete(agency.slug);
      session.activeFetches++;

      attemptFetchAgency(agency, false, session, session.viewportOnly.has(agency.slug)).finally(() => {
        session.activeFetches--;
        if (session.cancelled) return;
        session.anySettled = true;
        countAgencyLoaded(agency.slug);
        pumpFetchQueue(session);
      });
    }
  }, [attemptFetchAgency, countAgencyLoaded]);

  const queueAgency = useCallback((agency: Agency, low = false, viewportOnly = false) => {
    // Some agencies publish only a service-area boundary (for example,
    // demand-responsive transit) and have no route GeoJSON artifact to fetch.
    if (agency.onDemandOnly) return;
    const session = loadSession.current;
    if (!session || session.cancelled) return;
    if (!low) {
      // Something now needs an agency that was waiting for the tiles: move it to the front.
      const waiting = session.lowQueue.findIndex(a => a.slug === agency.slug);
      if (waiting >= 0) {
        session.lowQueue.splice(waiting, 1);
        session.fetchQueue.unshift(agency);
        pumpFetchQueue(session);
        return;
      }
    }
    if (!viewportOnly) session.viewportOnly.delete(agency.slug);
    if (session.loadedSlugs.has(agency.slug) || session.queuedSlugs.has(agency.slug)) return;
    session.loadedSlugs.add(agency.slug);
    if (viewportOnly) session.viewportOnly.add(agency.slug);

    const cached = getCachedAgencyGeo(agency.slug);
    if (cached) {
      addAgencyLayer(agency.slug, stampAgencySlug(cached, agency.slug));
      return;
    }

    session.queuedSlugs.add(agency.slug);
    (low ? session.lowQueue : session.fetchQueue).push(agency);
    setRequestedCount(n => n + 1);
    pumpFetchQueue(session);
  }, [pumpFetchQueue, addAgencyLayer]);

  // Fetch order: agencies something on screen is waiting for first (the selected agency, selected
  // route/stop, search matches), then the viewport's agencies. Viewport agencies only feed the
  // counts, lists and overlays, so they wait in a low-priority queue until the tiles have settled.
  useEffect(() => {
    const vp = bounds ?? INITIAL_BOUNDS;
    const viewportSlugs = new Set<string>();
    const searchSlugs = new Set<string>();
    const loadVisibleDetails = shouldLoadAgencyDetails(zoom, searchQuery);

    if (loadVisibleDetails) {
      for (const a of agencies) {
        if (bboxIntersects(getAgencyBbox(a), vp)) viewportSlugs.add(a.slug);
      }
    }

    const q = searchQuery.trim();
    if (q && !dataSaver) {
      for (const slug of agencySlugsToPrefetchForSearch(agencies, q, bounds)) {
        searchSlugs.add(slug);
      }
    }

    const centerLat = (vp.s + vp.n) / 2;
    const centerLon = (vp.w + vp.e) / 2;
    const byDistance = (list: Agency[]) => [...list].sort((a, b) => {
      const aDistance = Math.hypot(a.center[0] - centerLat, a.center[1] - centerLon);
      const bDistance = Math.hypot(b.center[0] - centerLat, b.center[1] - centerLon);
      return aDistance - bDistance;
    });

    const bySlug = new Map(agencies.map(a => [a.slug, a]));
    const priority: Agency[] = [];
    const addPriority = (slug: string | null | undefined) => {
      const agency = slug ? bySlug.get(slug) : undefined;
      if (agency && !priority.includes(agency)) priority.push(agency);
    };
    addPriority(selectedAgencySlug);
    for (const slug of priorityKey ? priorityKey.split('|') : []) addPriority(slug);
    byDistance(agencies.filter(a => searchSlugs.has(a.slug))).forEach(a => addPriority(a.slug));

    // Agencies the tiles do not carry are drawn from their JSON, so they cannot wait.
    const viewportAgencies = byDistance(agencies.filter(a => viewportSlugs.has(a.slug) && !priority.includes(a)));
    const viewportLimited = dataSaver ? viewportAgencies.slice(0, priority.length > 0 ? 0 : 1) : viewportAgencies;
    // Agencies that were waiting for a view the map has since left are dropped, so the backlog only
    // ever holds the current view (and the loading count reflects it).
    const session = loadSession.current;
    if (session && !session.cancelled && session.lowQueue.length > 0) {
      const keep = new Set(viewportLimited.map(a => a.slug));
      const dropped = session.lowQueue.filter(a => !keep.has(a.slug));
      if (dropped.length > 0) {
        session.lowQueue = session.lowQueue.filter(a => keep.has(a.slug));
        for (const a of dropped) {
          session.queuedSlugs.delete(a.slug);
          session.loadedSlugs.delete(a.slug);
        }
        setRequestedCount(n => Math.max(0, n - dropped.length));
      }
      // Nearest to the new centre first.
      const order = new Map(viewportLimited.map((a, i) => [a.slug, i]));
      session.lowQueue.sort((a, b) => (order.get(a.slug) ?? 0) - (order.get(b.slug) ?? 0));
    }
    priority.forEach(a => queueAgency(a));
    viewportLimited.forEach(a => queueAgency(a, !urgentViewport && !(agencyPreviewOnly(a) && a.pmtilesPending), true));
  }, [agencies, bounds, dataSaver, priorityKey, queueAgency, searchQuery, selectedAgencySlug, urgentViewport, zoom]);

  // CIV-5061: a view that needs another day (the day picker, compare, several days), or an agency something now waits for
  // (a selected route or stop, a search), reads that agency's other days now.
  useEffect(() => {
    const session = loadSession.current;
    if (!session || session.cancelled || session.dayOnly.size === 0) return;
    const oneDay = daysKey && !daysKey.includes('|') ? daysKey as DayType : null;
    const waiting = new Set([...(priorityKey ? priorityKey.split('|') : []), ...(selectedAgencySlug ? [selectedAgencySlug] : []), ...(searchQuery.trim() ? agencySlugsToPrefetchForSearch(agencies, searchQuery.trim(), bounds) : [])]);
    for (const [slug, { day }] of [...session.dayOnly]) {
      if (day !== oneDay || waiting.has(slug)) void readOtherDays(session, slug);
    }
  }, [daysKey, priorityKey, selectedAgencySlug, searchQuery, agencies, bounds, readOtherDays, layers]);

  // Start the low-priority queue once the tiles have settled.
  useEffect(() => {
    const session = loadSession.current;
    if (!session || session.cancelled) return;
    session.lowEnabled = viewportLoadOpen;
    if (viewportLoadOpen) pumpFetchQueue(session);
  }, [viewportLoadOpen, pumpFetchQueue, agencies]);

  // When the Corridors band view is active, lazily load per-agency corridor GeoJSON
  // (isCorridor features) for visible agencies that have a corridorsUrl.
  useEffect(() => {
    if (!showCorridorBand) return;
    const session = loadSession.current;
    if (!session || session.cancelled) return;
    const vp = bounds ?? INITIAL_BOUNDS;
    agencies
      .filter(a => a.corridorsUrl && bboxIntersects(getAgencyBbox(a), vp))
      .forEach(agency => {
        if (loadedCorridorSlugs.current.has(agency.slug)) return;
        loadedCorridorSlugs.current.add(agency.slug);

        const key = `${agency.slug}-corridors`;
        const cached = getCachedAgencyCorridors(agency.slug);
        if (cached) {
          setLayers(prev => ({ ...prev, [key]: cached }));
          return;
        }

        const arts = getAgencyArtifactUrls(agency.slug, { previewOnly: agencyPreviewOnly(agency) });
        const cUrl = agency.corridorsUrl || arts.corridorsUrl;
        fetchAgencyCorridors(agency.slug, cUrl)
          .then(data => {
            if (session.cancelled || loadSession.current !== session) return;
            setLayers(prev => ({ ...prev, [key]: data }));
          })
          .catch(err => console.error(`Failed to load corridors for ${agency.slug}`, err));
      });
  }, [agencies, bounds, showCorridorBand]);

  const agencyLayerCount = useMemo(
    () => Object.keys(layers).filter(k => !k.endsWith('-corridors')).length,
    [layers],
  );

  // Drop far agency layers from React state so multi-city pans don't retain
  // every FeatureCollection forever (IDB/cache still holds them for re-entry).
  useEffect(() => {
    if (agencyLayerCount <= MAX_AGENCY_LAYERS_IN_REACT) return;
    const vp = bounds ?? INITIAL_BOUNDS;
    const pinned = new Set([...agencySlugsToPrefetchForSearch(agencies, searchQuery, bounds), ...(priorityKey ? priorityKey.split('|') : []), ...(selectedAgencySlug ? [selectedAgencySlug] : [])]);
    setLayers(prev => {
      const result = pruneAgencyLayers(prev, agencies, vp, pinned, MAX_AGENCY_LAYERS_IN_REACT);
      if (!result) return prev;
      const session = loadSession.current;
      for (const slug of result.dropped) {
        session?.loadedSlugs.delete(slug);
        session?.dayOnly.delete(slug);
        loadedCorridorSlugs.current.delete(slug);
      }
      return result.layers;
    });
  }, [agencyLayerCount, agencies, bounds, priorityKey, searchQuery, selectedAgencySlug]);

  const isLoading = loadedCount < requestedCount;
  return { layers, loadedCount, requestedCount, isLoading, failedSlugs, unpublishedSlugs };
}
