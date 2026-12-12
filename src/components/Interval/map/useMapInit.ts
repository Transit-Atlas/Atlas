import { markMapPainted } from '../../../lib/prerenderedHome';
import { useEffect, useMemo } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { ViewportBounds } from '../../../hooks/useIntervalStats';
import type { ColorVisionMode } from '../../../../shared/colors';
import { FEATURES } from '../../../../shared/config';
import { getSavedView } from '../../../utils/regionView';
import { registerProtocol, getMapStyle } from '../../../lib/mapStyle';
import { addMapLayers } from './mapLayers';

/**
 * Creates the MapLibre map once (at the opening URL view, the saved view or the region's view), adds every
 * source and layer on load, then keeps the canvas sized to its container.
 */
export function useMapInit(
  mapRef: React.RefObject<maplibregl.Map | null>,
  mapContainerRef: React.RefObject<HTMLDivElement | null>,
  mapLoaded: boolean,
  {
    initialMapCenter, initialMapBounds, regionalView, lightMode, colorMode, highlightRoutesRef, secondary,
    onBoundsChangeRef, setBoundsAndZoom, setZoom, setMapLoaded, onMapReadyRef,
  }: {
    initialMapCenter?: { lat: number; lon: number; zoom: number };
    initialMapBounds?: [number, number, number, number] | null;
    regionalView: { center: [number, number]; zoom: number };
    lightMode: boolean;
    colorMode: ColorVisionMode;
    highlightRoutesRef: React.RefObject<string[]>;
    secondary: boolean;
    onBoundsChangeRef: React.RefObject<(b: ViewportBounds, zoom?: number) => void>;
    setBoundsAndZoom: (bounds: ViewportBounds, zoom: number) => void;
    setZoom: (zoom: number) => void;
    setMapLoaded: (loaded: boolean) => void;
    onMapReadyRef: React.RefObject<((map: maplibregl.Map | null) => void) | undefined>;
  },
) {
  const hasSavedView = useMemo(() => getSavedView() !== null, []);

  // Initialize MapLibre Map
  useEffect(() => {
    const mapContainer = mapContainerRef.current;
    if (!mapContainer) return;
    let cancelled = false;
    let cleanupMap: maplibregl.Map | null = null;

    void (async () => {
      // Start resolving the PMTiles release in parallel with MapLibre startup.
      // The initial style only contains the raster basemap, so it can render
      // while the route archive metadata is still loading.
      const protocolReady = registerProtocol();

    const saved = getSavedView();
    const fitBounds = !initialMapCenter && initialMapBounds
      ? [[initialMapBounds[1], initialMapBounds[0]], [initialMapBounds[3], initialMapBounds[2]]] as [[number, number], [number, number]]
      : null;
    const initialCenter = initialMapCenter
      ?? (hasSavedView && saved ? { lat: saved.lat, lon: saved.lon, zoom: saved.zoom } : null)
      ?? { lat: regionalView.center[0], lon: regionalView.center[1], zoom: regionalView.zoom };

    const map = new maplibregl.Map({
      container: mapContainer,
      style: getMapStyle(lightMode),
      ...(fitBounds
        ? { bounds: fitBounds, fitBoundsOptions: { padding: 48, maxZoom: 12 } }
        : { center: [initialCenter.lon, initialCenter.lat] as [number, number], zoom: initialCenter.zoom }),
      attributionControl: false,
      canvasContextAttributes: { antialias: true, preserveDrawingBuffer: true },
    });

    cleanupMap = map;
      mapRef.current = map;

      map.on('load', async () => {
        if (cancelled) return;
        setZoom(map.getZoom());

        await protocolReady;
        if (cancelled) return;

      addMapLayers(map, { lightMode, colorMode, highlightRoutes: highlightRoutesRef.current });

      // Deck.gl is attached lazily when Live Vehicles first needs markers
      // (see useLiveVehiclesLayer) so Frequency Map doesn't pay the deck bundle cost.
      if (import.meta.env.DEV) {
        (window as any)[secondary ? '__mapB' : '__map'] = map;
      }

      // Start loading nearby agency data as soon as the map is ready. Waiting for
      // `idle` can deadlock agency loading when a route-tile request is stalled.
      const b = map.getBounds();
      const bounds = { s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() };
      onBoundsChangeRef.current(bounds, map.getZoom());
      setBoundsAndZoom(bounds, map.getZoom());
      setMapLoaded(true);
      // CIV-4933: the home page's prerendered text steps aside once the main map has drawn.
      if (!secondary) markMapPainted();
      onMapReadyRef.current?.(map);
    });

    })();

    return () => {
      cancelled = true;
      // CIV-5032: the latest onMapReady is told the map is gone, on purpose (MapCanvas keeps the ref current).
      // eslint-disable-next-line react-hooks/exhaustive-deps
      onMapReadyRef.current?.(null);
      cleanupMap?.remove();
      if (mapRef.current === cleanupMap) mapRef.current = null;
    };
    // CIV-5032: the map is created once per mount; a theme, colour mode or start view change must not rebuild it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // MapLibre measures the container only when it initializes. The app shell can
  // still be settling at that point, especially while the agency index loads.
  useEffect(() => {
    const map = mapRef.current;
    const container = mapContainerRef.current;
    if (!map || !container || !mapLoaded || typeof ResizeObserver === 'undefined') return;
    const resize = () => {
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        map.resize();
        // CIV-1567 (beta): draw at the new size in this frame; a resize alone leaves the canvas blank until the next one.
        if (FEATURES.modeTransitions) map.redraw();
      }
    };
    // CIV-1567 (beta): resize inside the observer, which runs after layout and before paint, so a pane that changes
    // size (Compare's split settling) is drawn at its new size in that same frame instead of one frame late.
    const observer = new ResizeObserver(() => { if (FEATURES.modeTransitions) resize(); else requestAnimationFrame(resize); });
    observer.observe(container);
    resize();
    return () => observer.disconnect();
  }, [mapLoaded, mapContainerRef, mapRef]);
}
