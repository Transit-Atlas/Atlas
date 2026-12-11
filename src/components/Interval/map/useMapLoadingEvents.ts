import { useEffect } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { showBasemapTheme } from '../../../lib/basemap';

type LoadingChangeRef = React.RefObject<((loading: boolean) => void) | undefined>;

/** Reports whether the basemap's tiles are still loading (with a 15-second cap so a stalled tile never spins forever). */
export function useBasemapLoading(
  mapRef: React.RefObject<maplibregl.Map | null>,
  mapLoaded: boolean,
  lightMode: boolean,
  onBasemapLoadingChangeRef: LoadingChangeRef,
) {
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const sourceId = lightMode ? 'cartodb-light' : 'cartodb-dark';
    let loadingTimeout: ReturnType<typeof setTimeout> | undefined;
    const clearLoadingTimeout = () => {
      if (loadingTimeout) {
        clearTimeout(loadingTimeout);
        loadingTimeout = undefined;
      }
    };
    const onTileStart = (event: maplibregl.MapSourceDataEvent) => {
      if (event.sourceId !== sourceId) return;
      onBasemapLoadingChangeRef.current?.(true);
      clearLoadingTimeout();
      loadingTimeout = setTimeout(() => {
        loadingTimeout = undefined;
        onBasemapLoadingChangeRef.current?.(false);
      }, 15000);
    };
    const onSourceData = (event: maplibregl.MapSourceDataEvent) => {
      if (event.sourceId !== sourceId || !event.isSourceLoaded) return;
      clearLoadingTimeout();
      onBasemapLoadingChangeRef.current?.(false);
    };
    const onIdle = () => {
      clearLoadingTimeout();
      onBasemapLoadingChangeRef.current?.(false);
    };
    onBasemapLoadingChangeRef.current?.(!map.isSourceLoaded(sourceId));
    map.on('sourcedataloading', onTileStart);
    map.on('sourcedata', onSourceData);
    map.on('idle', onIdle);
    return () => {
      clearLoadingTimeout();
      map.off('sourcedataloading', onTileStart);
      map.off('sourcedata', onSourceData);
      map.off('idle', onIdle);
      // CIV-5032: the latest callback clears the loading state, on purpose (the ref is kept current by its owner).
      // eslint-disable-next-line react-hooks/exhaustive-deps
      onBasemapLoadingChangeRef.current?.(false);
    };
  }, [lightMode, mapLoaded, mapRef, onBasemapLoadingChangeRef]);
}

/** Reports whether route tiles are still loading, for the HUD spinner. */
export function useRouteTileLoading(
  mapRef: React.RefObject<maplibregl.Map | null>,
  mapLoaded: boolean,
  onTileLoadingChangeRef: LoadingChangeRef,
) {
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    let loadingTimeout: ReturnType<typeof setTimeout> | undefined;
    const clearLoadingTimeout = () => {
      if (loadingTimeout) {
        clearTimeout(loadingTimeout);
        loadingTimeout = undefined;
      }
    };
    const onTileStart = (event: maplibregl.MapSourceDataEvent) => {
      if (event.sourceId !== 'atlas-pmtiles' && event.sourceId !== 'atlas-overview-pmtiles') return;
      onTileLoadingChangeRef.current?.(true);
      clearLoadingTimeout();
      // A failed or rate-limited tile must not leave the HUD spinning forever.
      loadingTimeout = setTimeout(() => {
        loadingTimeout = undefined;
        onTileLoadingChangeRef.current?.(false);
      }, 15000);
    };
    const onSourceData = (event: maplibregl.MapSourceDataEvent) => {
      if ((event.sourceId !== 'atlas-pmtiles' && event.sourceId !== 'atlas-overview-pmtiles') || !event.isSourceLoaded) return;
      clearLoadingTimeout();
      onTileLoadingChangeRef.current?.(false);
    };
    const onIdle = () => {
      clearLoadingTimeout();
      onTileLoadingChangeRef.current?.(false);
    };
    map.on('sourcedataloading', onTileStart);
    map.on('sourcedata', onSourceData);
    map.on('idle', onIdle);
    return () => {
      clearLoadingTimeout();
      map.off('sourcedataloading', onTileStart);
      map.off('sourcedata', onSourceData);
      map.off('idle', onIdle);
    };
  }, [mapLoaded, mapRef, onTileLoadingChangeRef]);
}

/**
 * Toggle light/dark basemap without setStyle (setStyle would drop all the
 * programmatically added vector layers like routes-layer, stops-layer, etc.)
 */
export function useBasemapTheme(mapRef: React.RefObject<maplibregl.Map | null>, mapLoaded: boolean, lightMode: boolean) {
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    // Layers may not exist in some edge cases (initial load, StrictMode); the helper skips them.
    showBasemapTheme(map, lightMode);
  }, [lightMode, mapLoaded, mapRef]);
}
