import { useEffect, useMemo, useState } from 'react';
import type * as maplibregl from 'maplibre-gl';
import type { Agency } from '../../../App';
import type { TimePeriod } from '../../../hooks/useIntervalStats';
import type { ColorVisionMode } from '../../../../shared/colors';
import { routeFilterColourHeadway } from '../../../../shared/routeHeadwayFilter';
import { markAtlasLatest } from '../../../lib/performance';
import type { ShapeProperties } from '../../../../shared/cardTypes';
import { localRouteHeadwayColor } from './routeStyle';
import { searchedLines } from './searchedLines';
import { agencyPreviewOnly } from '../../../../shared/agencyShows';

/** Runs `run` when the browser is free (at most 500 ms later); setTimeout where requestIdleCallback is missing (Safari). */
function whenBrowserFree(run: () => void): number {
  return typeof window.requestIdleCallback === 'function'
    ? window.requestIdleCallback(run, { timeout: 500 })
    : window.setTimeout(run, 50);
}
function cancelWhenBrowserFree(handle: number): void {
  if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(handle);
  else window.clearTimeout(handle);
}

/**
 * Whether the PMTiles route tiles are drawing, and which agencies they cover; every other agency's routes are drawn
 * from the loaded GeoJSON (localRouteData), so a stalled tile request never leaves the map blank.
 */
export function useRouteTileStatus(
  mapRef: React.RefObject<maplibregl.Map | null>,
  mapLoaded: boolean,
  { agencies, layers, filteredLayers, mapFilteredLayers, period, colorMode, lightMode = true, q = '', onTileLoadingChangeRef }: {
    agencies: Agency[];
    layers?: Record<string, GeoJSON.FeatureCollection>;
    filteredLayers?: Record<string, GeoJSON.FeatureCollection>;
    mapFilteredLayers?: Record<string, GeoJSON.FeatureCollection>;
    period: TimePeriod;
    colorMode: ColorVisionMode;
    /** CIV-6343: the dark map's Infrequent is lighter. */
    lightMode?: boolean;
    /** The text typed in the search: these lines follow it as the tiles' do. */
    q?: string;
    onTileLoadingChangeRef: React.RefObject<((loading: boolean) => void) | undefined>;
  },
) {
  const [pmtilesRoutesAvailable, setPmtilesRoutesAvailable] = useState<boolean | null>(null);
  const [pmtilesRouteAgencies, setPmtilesRouteAgencies] = useState<Set<string> | null>(null);

  // A deployed PMTiles source can finish loading its metadata while its route tiles
  // remain unavailable. If that happens, use the already-loaded GeoJSON for the current
  // viewport instead of leaving the map blank. Healthy PMTiles rendering is unchanged.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const checkRouteTiles = () => {
      const detailedSourceFeatures = map.querySourceFeatures('atlas-pmtiles', { sourceLayer: 'routes' });
      const overviewSourceFeatures = map.querySourceFeatures('atlas-overview-pmtiles', { sourceLayer: 'routes' });
      const sourceFeatures = [...overviewSourceFeatures, ...detailedSourceFeatures];
      const renderedLayers = ['overview-routes-layer', 'routes-layer'].filter(layer => map.getLayer(layer));
      const renderedFeatures = renderedLayers.length > 0
        ? map.queryRenderedFeatures(undefined, { layers: renderedLayers })
        : [];
      const agencySlugs = new Set(
        renderedFeatures
          .map(feature => String(feature.properties?.agencySlug ?? ''))
          .filter(Boolean),
      );
      if (sourceFeatures.length > 0 && (map.isSourceLoaded('atlas-pmtiles') || map.isSourceLoaded('atlas-overview-pmtiles') || renderedFeatures.length > 0)) {
        markAtlasLatest('network-data-ready', {
          source: 'pmtiles',
          sourceFeatureCount: sourceFeatures.length,
          renderedFeatureCount: renderedFeatures.length,
          zoom: map.getZoom(),
        });
      }
      setPmtilesRoutesAvailable(sourceFeatures.length > 0);
      setPmtilesRouteAgencies(previous => {
        const previousKey = previous ? [...previous].sort().join('|') : '';
        const nextKey = [...agencySlugs].sort().join('|');
        return previousKey === nextKey ? previous : agencySlugs;
      });
    };

    // 'sourcedata' fires for every tile that lands, many times a second while panning, and each check
    // deserialises every loaded route tile. Coalesce those bursts; moveend still checks at once.
    let sourceDataTimer: number | undefined;
    const checkRouteTilesSoon = () => {
      if (sourceDataTimer !== undefined) return;
      sourceDataTimer = window.setTimeout(() => { sourceDataTimer = undefined; checkRouteTiles(); }, 300);
    };
    // CIV-4184: 'idle' fires after every repaint, so each search keystroke that restyles the map ran this check (tens of ms
    // of tile reads) right as the next key landed. Run it when the browser has a free moment instead; moveend stays at once.
    let idleHandle: number | undefined;
    const checkRouteTilesWhenFree = () => {
      if (idleHandle !== undefined) return;
      idleHandle = whenBrowserFree(() => { idleHandle = undefined; checkRouteTiles(); });
    };
    map.on('sourcedata', checkRouteTilesSoon);
    map.on('idle', checkRouteTilesWhenFree);
    map.on('moveend', checkRouteTiles);
    const fallbackTimer = window.setTimeout(() => {
      const sourceFeatures = [
        ...map.querySourceFeatures('atlas-overview-pmtiles', { sourceLayer: 'routes' }),
        ...map.querySourceFeatures('atlas-pmtiles', { sourceLayer: 'routes' }),
      ];
      if (sourceFeatures.length === 0) {
        setPmtilesRoutesAvailable(false);
        setPmtilesRouteAgencies(new Set());
        onTileLoadingChangeRef.current?.(false);
      } else {
        checkRouteTiles();
      }
    }, 5000);

    return () => {
      window.clearTimeout(fallbackTimer);
      if (sourceDataTimer !== undefined) window.clearTimeout(sourceDataTimer);
      if (idleHandle !== undefined) cancelWhenBrowserFree(idleHandle);
      map.off('sourcedata', checkRouteTilesSoon);
      map.off('idle', checkRouteTilesWhenFree);
      map.off('moveend', checkRouteTiles);
    };
  }, [mapLoaded, mapRef, onTileLoadingChangeRef]);

  // Keep processed local GeoJSON visible while PMTiles is still being checked.
  // This avoids a blank map during a stalled tile request; healthy PMTiles takes
  // over once it reports route features.
  const localRouteData = useMemo<GeoJSON.FeatureCollection>(() => {
    const localSlugs = new Set(agencies
      .filter(a => pmtilesRouteAgencies === null
        || !pmtilesRouteAgencies.has(a.slug)
        || (agencyPreviewOnly(a) && a.pmtilesPending))
      .map(a => a.slug));
    const sourceLayers = mapFilteredLayers ?? filteredLayers ?? layers ?? {};
    const searched = searchedLines(q, agencies);
    const features = Object.entries(sourceLayers).flatMap(([slug, collection]) => {
      if (!localSlugs.has(slug)) return [];
      return collection.features.flatMap(feature => {
        const properties = feature.properties as Record<string, any> | null;
        if (!properties?.routeId || !(properties.routeShortName || properties.routeLongName)) return [];
        if (feature.geometry.type !== 'LineString' && feature.geometry.type !== 'MultiLineString') return [];
        if (!searched(slug, properties as ShapeProperties)) return [];
        const periodHeadway = routeFilterColourHeadway(properties, period);
        return [{
          ...feature,
          properties: {
            ...properties,
            agencySlug: properties.agencySlug ?? slug,
            localHeadwayColor: localRouteHeadwayColor(periodHeadway, colorMode, !lightMode),
          },
        }];
      });
    });
    return { type: 'FeatureCollection', features };
  }, [agencies, filteredLayers, layers, mapFilteredLayers, period, pmtilesRouteAgencies, colorMode, lightMode, q]);

  return { pmtilesRoutesAvailable, localRouteData };
}
