import { useCallback, useRef } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { EXPORT_CASING_WIDTH_PX, EXPORT_ROUTE_WIDTH_PX } from './routeStyle';
import { queryDrawnRouteFeatures } from './drawnRoutes';
import type { Agency } from '../../../App';
import type { TimePeriod } from '../../../hooks/useIntervalStats';
import type { DayType } from '../../../../shared/dayTypes';
import type { ColorVisionMode } from '../../../../shared/colors';
import { getActiveDataRelease } from '../../../lib/mapStyle';
import { waitForMapExportReady } from '../../../utils/mapExport';
import { describeMapExport, type MapExportBox, type MapExportDetails, type MapExportView, type RenderedRouteSample } from '../../../utils/mapExportDetails';
import { routeLabels } from '../../../../shared/format';
import type { FrequentServiceFrequency, FrequentServiceWindow } from '../../../../shared/frequentService';
import type { NightServiceFrequency } from '../../../../shared/nightService';
import { MAP_EXPORT_TITLES } from '../../../../shared/noticeCopy';

/** MapLibre's evaluated colour ({ r, g, b, a } in 0–1) as a hex string. */
export function paintColorToHex(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return null;
  const { r, g, b, a } = value as { r?: number; g?: number; b?: number; a?: number };
  if (typeof r !== 'number' || typeof g !== 'number' || typeof b !== 'number') return null;
  // MapLibre keeps colours premultiplied by alpha.
  const alpha = typeof a === 'number' && a > 0 ? a : 1;
  const channel = (n: number) => Math.round(Math.max(0, Math.min(1, n / alpha)) * 255).toString(16).padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

const EXPORT_SELECTED_LAYERS = ['selected-route-layer', 'selected-local-route-layer'] as const;
const EXPORT_CASING_SUFFIX = '-export-casing';
const exportSavedWidths = new WeakMap<maplibregl.Map, Map<string, unknown>>();

/**
 * Draw the selected route bolder, over an outline in the basemap's background colour, for
 * the exported image only. Returns false when no route is selected in the view.
 */
function emphasizeSelectedRouteForExport(map: maplibregl.Map, lightMode: boolean): boolean {
  const layers = EXPORT_SELECTED_LAYERS.filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none'
    && map.queryRenderedFeatures(undefined, { layers: [id] }).length > 0);
  if (layers.length === 0) return false;
  restoreSelectedRouteAfterExport(map);
  const saved = new Map<string, unknown>();
  for (const id of layers) {
    const layer = map.getLayer(id)!;
    saved.set(id, map.getPaintProperty(id, 'line-width'));
    map.addLayer({
      id: `${id}${EXPORT_CASING_SUFFIX}`,
      type: 'line',
      source: layer.source,
      ...(layer.sourceLayer ? { 'source-layer': layer.sourceLayer } : {}),
      filter: map.getFilter(id) as any,
      paint: { 'line-color': lightMode ? '#ffffff' : '#0b0b0d', 'line-width': EXPORT_CASING_WIDTH_PX, 'line-opacity': 0.95 },
      layout: { 'line-cap': 'round', 'line-join': 'round' },
    }, id);
    map.setPaintProperty(id, 'line-width', EXPORT_ROUTE_WIDTH_PX);
  }
  exportSavedWidths.set(map, saved);
  return true;
}

function restoreSelectedRouteAfterExport(map: maplibregl.Map) {
  const saved = exportSavedWidths.get(map);
  if (!saved) return;
  for (const [id, width] of saved) {
    if (map.getLayer(`${id}${EXPORT_CASING_SUFFIX}`)) map.removeLayer(`${id}${EXPORT_CASING_SUFFIX}`);
    if (map.getLayer(id)) map.setPaintProperty(id, 'line-width', width as any);
  }
  exportSavedWidths.delete(map);
}

/** What the export reads at export time: the filters on screen right now. */
interface MapExportState {
  agencies: Agency[];
  maxHeadway: number;
  period: TimePeriod;
  day: DayType;
  q: string;
  selectedRoute: string | null;
  selectedModes: Set<number>;
  colorMode: ColorVisionMode;
  exportTitle: string;
  nightServiceView: boolean;
  nightServiceFrequency: NightServiceFrequency;
  frequentServiceView: boolean;
  frequentServiceDays: DayType[];
  frequentServiceFrequency: FrequentServiceFrequency;
  frequentServiceWindow: FrequentServiceWindow;
  liveRoutesOnly: boolean;
  lightMode: boolean;
}

/** The map export dialog's source: wait for the map, emphasise the selected route, and describe what is drawn. */
export function useMapExport(
  mapRef: React.RefObject<maplibregl.Map | null>,
  { exportState, layers, agencyDataLoading, agencyDataFailedCount }: {
    exportState: MapExportState;
    layers?: Record<string, GeoJSON.FeatureCollection>;
    agencyDataLoading: boolean;
    agencyDataFailedCount: number;
  },
) {
  const agencyDataLoadingRef = useRef(agencyDataLoading);
  agencyDataLoadingRef.current = agencyDataLoading;
  const unfilteredLayersRef = useRef(layers);
  unfilteredLayersRef.current = layers;
  const agencyDataFailedCountRef = useRef(agencyDataFailedCount);
  agencyDataFailedCountRef.current = agencyDataFailedCount;
  // Read at export time (not captured by the callback) so the image always describes the
  // filters that are on screen right now.
  const exportStateRef = useRef(exportState);
  exportStateRef.current = exportState;
  const prepareExportSource = useCallback(async () => {
    const map = mapRef.current;
    const routeLayers = ['overview-routes-layer', 'routes-layer', 'local-routes-layer', 'night-service-routes-layer', 'frequent-service-routes-layer'];
    await waitForMapExportReady({
      map: map ?? {
        // No map yet: report "not loaded" until the timeout gives a plain message.
        loaded: () => false,
        areTilesLoaded: () => false,
        isMoving: () => false,
        triggerRepaint: () => undefined,
        once: () => undefined,
        off: () => undefined,
      },
      isDataLoading: () => agencyDataLoadingRef.current,
      hasFailedData: () => agencyDataFailedCountRef.current > 0,
      hasRenderedRoutes: () => {
        if (!map) return false;
        const layers = routeLayers.filter(layer => map.getLayer(layer) && map.getLayoutProperty(layer, 'visibility') !== 'none');
        return layers.length > 0 && map.queryRenderedFeatures(undefined, { layers }).length > 0;
      },
      hasRouteData: () => {
        if (!map) return false;
        const bounds = map.getBounds();
        const inView = (feature: GeoJSON.Feature) => {
          const geometry = feature.geometry;
          const lines = geometry.type === 'LineString' ? [geometry.coordinates]
            : geometry.type === 'MultiLineString' ? geometry.coordinates : [];
          return lines.some(line => line.some(point => bounds.contains(point as [number, number])));
        };
        // Tiles hold every route (filters apply per layer); loaded agency data is checked before filters.
        const tileRoutes = ['atlas-overview-pmtiles', 'atlas-pmtiles'].some(source => map.getSource(source)
          && map.querySourceFeatures(source, { sourceLayer: 'routes' }).some(inView));
        return tileRoutes || Object.values(unfilteredLayersRef.current ?? {}).some(collection => collection.features.some(inView));
      },
    });
    // In the image, the selected route gets a bolder line with an outline in the map's
    // background colour, so it stands out without changing any tier colour.
    if (map && emphasizeSelectedRouteForExport(map, exportStateRef.current.lightMode)) {
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, 3000);
        map.once('idle', () => {
          clearTimeout(timer);
          resolve();
        });
        map.triggerRepaint();
      });
    }
    return map!.getCanvas();
  }, [mapRef]);
  const releaseExportSource = useCallback(() => {
    if (mapRef.current) restoreSelectedRouteAfterExport(mapRef.current);
  }, [mapRef]);

  const describeExport = useCallback((box?: MapExportBox): MapExportDetails => {
    const map = mapRef.current;
    const state = exportStateRef.current;
    const view: MapExportView = state.nightServiceView ? 'night'
      : state.frequentServiceView ? 'frequent-service'
      : state.liveRoutesOnly || state.exportTitle !== MAP_EXPORT_TITLES.frequency ? 'other'
      : 'frequency';

    // Only routes actually drawn: hidden-by-zoom routes stay in the query results with zero
    // opacity, so read each feature's evaluated paint and skip the invisible ones.
    const samples: RenderedRouteSample[] = [];
    let routeLabel: string | null = null;
    let routeShortName: string | null = null;
    let routeColor: string | null = null;
    if (map) {
      // Only the part of the map that ends up in the image (exports crop to their own shape).
      for (const feature of queryDrawnRouteFeatures(map, box)) {
        const paint = (feature.layer as { paint?: Record<string, unknown> }).paint ?? {};
        const props = feature.properties as Record<string, unknown>;
        const agencySlug = typeof props.agencySlug === 'string' ? props.agencySlug : null;
        samples.push({
          agencySlug,
          routeKey: `${agencySlug}::${props.routeId ?? ''}::${props.routeBranch ?? ''}`,
          color: paintColorToHex(paint['line-color']),
        });
        if (!routeLabel && state.selectedRoute && feature.layer.id.startsWith('selected-')) {
          const agencyName = state.agencies.find(agency => agency.slug === agencySlug)?.name ?? null;
          const shortName = typeof props.routeShortName === 'string' ? props.routeShortName : null;
          const longName = typeof props.routeLongName === 'string' ? props.routeLongName : null;
          const routeType = typeof props.routeType === 'number' || typeof props.routeType === 'string' ? props.routeType : null;
          const label = routeLabels({ shortName, longName, routeType, agencySlug: agencySlug ?? undefined, agencyName }).text;
          if (label) {
            routeLabel = label;
            routeShortName = shortName ?? longName;
            routeColor = paintColorToHex(paint['line-color']);
          }
        }
      }
    }

    return describeMapExport({
      view,
      viewTitle: state.exportTitle,
      colorMode: state.colorMode,
      maxHeadway: state.maxHeadway,
      day: state.day,
      period: state.period,
      zoom: map?.getZoom() ?? 11,
      selectedModes: state.selectedModes,
      query: state.q,
      routeLabel,
      routeShortName,
      routeColor,
      nightServiceFrequency: state.nightServiceFrequency,
      frequentServiceDays: state.frequentServiceDays,
      frequentServiceFrequency: state.frequentServiceFrequency,
      frequentServiceWindow: state.frequentServiceWindow,
      releaseGeneratedAt: getActiveDataRelease()?.generatedAt ?? null,
    }, samples, state.agencies);
  }, [mapRef]);

  return { prepareExportSource, releaseExportSource, describeExport };
}
