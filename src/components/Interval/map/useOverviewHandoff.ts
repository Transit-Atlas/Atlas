import { useEffect } from 'react';
import type * as maplibregl from 'maplibre-gl';

/** The zoom where the simplified overview routes hand over to the detailed ones (mapLayers.ts addRouteLayers). */
export const ROUTE_DETAIL_MIN_ZOOM = 8;
const MAX_ZOOM = 24;
/** The longest the overview stays over the detailed lines while they are re-read. */
const DETAILING_LIMIT_MS = 1000;

/**
 * CIV-4676 (#1499): zooming in past the handover zoom left the map with no routes for 0.5-1 s, because the overview layer
 * stopped drawing before the detailed layer's tiles for the view had loaded. Until they have, the overview keeps drawing past
 * the handover and the detailed line layer waits (its hit layer still loads the tiles). Putting the detailed layer back in
 * range makes MapLibre re-read those tiles for it, so the overview stays one more step, until that re-read is in; then it
 * goes. The handover happens once per zoom-in: panning at that zoom afterwards never brings the overview back.
 */
export function useOverviewHandoff(mapRef: React.RefObject<maplibregl.Map | null>, mapLoaded: boolean) {
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    // held: overview only. detailing: the detailed layer back in range, overview still drawn until its tiles are re-read.
    let phase: 'held' | 'detailing' | 'released' | null = null;
    let fallback: ReturnType<typeof setTimeout> | undefined;
    const set = (next: 'held' | 'detailing' | 'released') => {
      if (phase === next || !map.getLayer('overview-routes-layer') || !map.getLayer('routes-layer')) return;
      phase = next;
      clearTimeout(fallback);
      map.setLayerZoomRange('overview-routes-layer', 0, next === 'released' ? ROUTE_DETAIL_MIN_ZOOM : MAX_ZOOM);
      map.setLayerZoomRange('routes-layer', next === 'held' ? MAX_ZOOM : ROUTE_DETAIL_MIN_ZOOM, MAX_ZOOM);
      // A tile that never re-reads must not leave the overview on top of the detailed lines.
      if (next === 'detailing') fallback = setTimeout(() => { if (phase === 'detailing') set('released'); }, DETAILING_LIMIT_MS);
    };
    const detailReady = () => map.getZoom() >= ROUTE_DETAIL_MIN_ZOOM && map.isSourceLoaded('atlas-pmtiles');
    const step = () => {
      if (phase === 'held' && detailReady()) set('detailing');
      else if (phase === 'detailing' && detailReady()) set('released');
    };
    // Below the handover the next crossing is armed; above it, the detailed layer takes over once its tiles are in.
    const onZoom = () => { if (map.getZoom() < ROUTE_DETAIL_MIN_ZOOM) set('held'); };
    // Only a tile that has just landed counts: right after the range change the source still reports its old tiles loaded.
    const onSourceData = (e: maplibregl.MapSourceDataEvent) => { if (e.sourceId === 'atlas-pmtiles' && e.tile && e.isSourceLoaded) step(); };
    // Tiles already in the cache may land with no event: the map going idle takes the next step.
    const onIdle = () => step();
    set(detailReady() ? 'released' : 'held');
    map.on('zoom', onZoom);
    map.on('sourcedata', onSourceData);
    map.on('idle', onIdle);
    return () => {
      map.off('zoom', onZoom);
      map.off('sourcedata', onSourceData);
      map.off('idle', onIdle);
      set('released');
      clearTimeout(fallback);
    };
  }, [mapLoaded, mapRef]);
}
