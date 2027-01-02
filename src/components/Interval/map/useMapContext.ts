import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { flushSync } from 'react-dom';
import type { Agency } from '../../../App';
import { canCountRenderedRoutes } from '../../../utils/compareSides';
import { dedupeMapContextByDisplay, drawnAgencySlugs, getMapContextAgenciesFromFeatures, isMapContextOutsideClick, type MapContextAgency } from '../../../utils/mapContext';
import { drawnRouteLayers, queryDrawnRouteFeatures } from './drawnRoutes';

const routeKeysOf = (agencies: MapContextAgency[]) => agencies.flatMap(agency => agency.routes.map(route => route.key)).join('|');

/**
 * The agencies and routes drawn in view (the map-context panel, its pill counts, Compare's rendered route keys and
 * the drawn feeds), measured from the drawn routes whenever the map goes idle or stops moving.
 */
export function useMapContext(
  mapRef: React.RefObject<maplibregl.Map | null>,
  mapLoaded: boolean,
  { agencies, showMapContext: panelShown, countsRoutes = false, onRenderedRouteKeysChange, onDrawnAgencySlugsChange }: {
    agencies: Agency[];
    showMapContext: boolean;
    /** The corner shows the count without the panel: only ever one of a map whose lines have all arrived (CIV-8041). */
    countsRoutes?: boolean;
    onRenderedRouteKeysChange?: (keys: Set<string>) => void;
    onDrawnAgencySlugsChange?: (key: string) => void;
  },
) {
  const [mapContextAgencies, setMapContextAgencies] = useState<MapContextAgency[]>([]);
  const [mapContextMeasured, setMapContextMeasured] = useState(false);
  const showMapContext = panelShown || countsRoutes;
  const mapContextRegionBySlug = useMemo(
    () => new Map(agencies.map(agency => [agency.slug, agency.region ?? 'Other'])),
    [agencies],
  );

  const renderedRouteKeysRef = useRef(onRenderedRouteKeysChange);
  renderedRouteKeysRef.current = onRenderedRouteKeysChange;
  const reportsRenderedRoutes = !!onRenderedRouteKeysChange;
  const drawnSlugsRef = useRef(onDrawnAgencySlugsChange);
  drawnSlugsRef.current = onDrawnAgencySlugsChange;
  const reportsDrawnSlugs = !!onDrawnAgencySlugsChange;
  const updateMapContext = useCallback(() => {
    const map = mapRef.current;
    if ((!showMapContext && !reportsRenderedRoutes && !reportsDrawnSlugs) || !map || !mapLoaded) {
      setMapContextAgencies([]);
      drawnSlugsRef.current?.('');
      return;
    }
    // The same drawn routes the map export reads (map/drawnRoutes.ts), so the count always matches the lines.
    const layers = drawnRouteLayers(map);
    const features = queryDrawnRouteFeatures(map);
    const contextAgencies = getMapContextAgenciesFromFeatures(agencies, features);
    drawnSlugsRef.current?.(drawnAgencySlugs(contextAgencies).join('|'));
    // The panel and its counts show distinct rider-visible lines; compare mode below keeps raw keys.
    if (panelShown || (countsRoutes && canCountRenderedRoutes(map, layers.length))) {
      const next = dedupeMapContextByDisplay(contextAgencies);
      // Without the panel only the count shows, so the same routes again draw nothing anew.
      setMapContextAgencies(now => (!panelShown && routeKeysOf(now) === routeKeysOf(next) ? now : next));
      setMapContextMeasured(true);
    }
    // Compare's route counts wait for the map to finish loading rather than report a partial count (#1075).
    if (!canCountRenderedRoutes(map, layers.length)) return;
    renderedRouteKeysRef.current?.(new Set(contextAgencies.flatMap(agency => agency.routes.map(route => route.key))));
  }, [agencies, mapLoaded, showMapContext, panelShown, countsRoutes, reportsRenderedRoutes, reportsDrawnSlugs, mapRef]);

  useEffect(() => {
    if (!mapLoaded || (!showMapContext && !reportsRenderedRoutes && !reportsDrawnSlugs)) return;
    const map = mapRef.current;
    if (!map) return;
    updateMapContext();
    // CIV-1567 (beta): the count reported when the map goes idle is committed inside that event, so it is painted in
    // the same frame and Compare's label, which waits for it, changes with it.
    const onIdle = () => flushSync(updateMapContext);
    map.on('idle', onIdle);
    map.on('moveend', updateMapContext);
    return () => {
      map.off('idle', onIdle);
      map.off('moveend', updateMapContext);
    };
  }, [mapLoaded, showMapContext, reportsRenderedRoutes, reportsDrawnSlugs, updateMapContext, mapRef]);

  return { mapContextAgencies, mapContextMeasured, mapContextRegionBySlug };
}

/** Reports the map-context counts to the app, and closes the open panel on a click outside it. */
export function useMapContextPanel({
  mapContextAgencies, mapContextMeasured, onMapContextAgencyCountChange, onMapContextRouteCountChange,
  showMapContext, mapContextOpen, onMapContextOpenChange,
}: {
  mapContextAgencies: MapContextAgency[];
  mapContextMeasured: boolean;
  onMapContextAgencyCountChange?: (count: number | null) => void;
  onMapContextRouteCountChange?: (count: number | null) => void;
  showMapContext: boolean;
  mapContextOpen: boolean;
  onMapContextOpenChange?: (open: boolean) => void;
}) {
  const mapContextPanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // CIV-1967: nothing to report before the first measurement (the empty starting list is not a count of zero).
    onMapContextAgencyCountChange?.(mapContextMeasured ? mapContextAgencies.length : null);
    onMapContextRouteCountChange?.(mapContextMeasured ? mapContextAgencies.reduce((total, agency) => total + agency.routeCount, 0) : null);
  }, [mapContextAgencies, mapContextMeasured, onMapContextAgencyCountChange, onMapContextRouteCountChange]);

  useEffect(() => {
    if (!showMapContext || !mapContextOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!isMapContextOutsideClick(mapContextPanelRef.current, event.target)) return;
      onMapContextOpenChange?.(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [mapContextOpen, onMapContextOpenChange, showMapContext]);

  return mapContextPanelRef;
}
