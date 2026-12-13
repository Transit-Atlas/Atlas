import { useEffect, useState } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { urlView } from '../../../utils/regionView';
import { mergeUrlSearchParams } from '../../../../shared/syncUrlParams';
import { MAP_URL, linkUpdate } from '../../../../shared/urlSchema';
import { withShareTags, SHARE_UTM_MEDIUM_LINK, type ShareMedium } from '../../../lib/analytics';
import { CLIPBOARD_DENIED, LOCATION_URL_COPIED } from '../../../../shared/noticeCopy';
import { reportDetails } from '../../../utils/reportIssue';
import type { ReportSpot } from '../cardUi/reportButton';

/**
 * CIV-5395: a touch held still this long opens the map menu. iPhone Safari never sends contextmenu for a long press
 * (Android Chrome does), so without this the Report a problem form can't be reached on an iPhone. 500 ms is the
 * platforms' own long-press time; a finger that moves more than LONG_PRESS_SLOP_PX is a pan, not a press.
 */
export const LONG_PRESS_MS = 500;
export const LONG_PRESS_SLOP_PX = 10;

/** Calls onPress(x, y) (client coordinates) when one finger is held still on `el`; returns the cleanup. */
export function onLongPress(el: HTMLElement, onPress: (x: number, y: number) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start: { x: number; y: number } | null = null;
  const cancel = () => { if (timer) clearTimeout(timer); timer = null; start = null; };
  const onStart = (e: TouchEvent) => {
    cancel();
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    start = { x: t.clientX, y: t.clientY };
    timer = setTimeout(() => { const s = start; cancel(); if (s) onPress(s.x, s.y); }, LONG_PRESS_MS);
  };
  const onMove = (e: TouchEvent) => {
    const t = e.touches[0];
    if (!start || !t || e.touches.length !== 1 || Math.hypot(t.clientX - start.x, t.clientY - start.y) > LONG_PRESS_SLOP_PX) cancel();
  };
  el.addEventListener('touchstart', onStart, { passive: true });
  el.addEventListener('touchmove', onMove, { passive: true });
  el.addEventListener('touchend', cancel);
  el.addEventListener('touchcancel', cancel);
  return () => {
    cancel();
    el.removeEventListener('touchstart', onStart);
    el.removeEventListener('touchmove', onMove);
    el.removeEventListener('touchend', cancel);
    el.removeEventListener('touchcancel', cancel);
  };
}

/** What the map's report form needs: where on screen it opens, and the report's title and details. */
export interface MapSpotReport { spot: ReportSpot; title: string; details: string }

/**
 * Right-click a spot to open a small menu: copy a URL pointing at that exact
 * location + current zoom (handy for a bug report or handing someone the
 * precise spot under the cursor), or open the cards' report form for that
 * spot, its URL filled in (CIV-4660). On a phone a long press opens the same menu (CIV-5395). Also reports the user's own pans and zooms (onUserMove).
 */
export function useMapContextMenu(
  mapRef: React.RefObject<maplibregl.Map | null>,
  mapLoaded: boolean,
  { zoom, secondaryRef, onUserMoveRef, showMapHint }: {
    zoom: number;
    secondaryRef: React.RefObject<boolean>;
    onUserMoveRef: React.RefObject<(() => void) | undefined>;
    showMapHint: (text: string, kind?: 'error' | 'info') => void;
  },
) {
  const [mapContextMenu, setMapContextMenu] = useState<{ x: number; y: number; lat: number; lon: number } | null>(null);
  const [mapSpotReport, setMapSpotReport] = useState<MapSpotReport | null>(null);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const onContextMenu = (e: maplibregl.MapMouseEvent) => {
      e.preventDefault();
      if (secondaryRef.current) return;
      setMapContextMenu({ x: e.point.x, y: e.point.y, lat: e.lngLat.lat, lon: e.lngLat.lng });
    };
    const closeMenu = () => setMapContextMenu(null);
    // MapLibre sets originalEvent only on moves the user made, not on fitBounds/flyTo/jumpTo.
    const onMoveStart = (e: { originalEvent?: unknown }) => {
      closeMenu();
      if (e.originalEvent) onUserMoveRef.current?.();
    };
    // Wheel zooms start without originalEvent on movestart, so the wheel itself counts as the user's move.
    const container = map.getCanvasContainer();
    const onWheel = () => onUserMoveRef.current?.();
    // CIV-5395: a long press opens the menu on phones; Android's own contextmenu then lands on the same spot.
    const stopLongPress = onLongPress(container, (cx, cy) => {
      if (secondaryRef.current) return;
      const r = container.getBoundingClientRect();
      const point = { x: cx - r.left, y: cy - r.top };
      const at = map.unproject([point.x, point.y]);
      setMapContextMenu({ ...point, lat: at.lat, lon: at.lng });
    });
    map.on('contextmenu', onContextMenu);
    map.on('click', closeMenu);
    map.on('movestart', onMoveStart);
    container.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      map.off('contextmenu', onContextMenu);
      map.off('click', closeMenu);
      map.off('movestart', onMoveStart);
      container.removeEventListener('wheel', onWheel);
      stopLongPress();
    };
  }, [mapLoaded, mapRef, onUserMoveRef, secondaryRef]);

  const buildLocationUrl = (lat: number, lon: number, medium?: ShareMedium): string => {
    const map = mapRef.current;
    const qs = mergeUrlSearchParams(window.location.search, linkUpdate({ lat: MAP_URL.lat, lon: MAP_URL.lon, zoom: MAP_URL.zoom }, urlView(lat, lon, map?.getZoom() ?? zoom)));
    const url = `${window.location.origin}${window.location.pathname}?${qs}`;
    return withShareTags(url, medium);
  };

  const handleCopyLocationUrl = () => {
    if (!mapContextMenu) return;
    const url = buildLocationUrl(mapContextMenu.lat, mapContextMenu.lon, SHARE_UTM_MEDIUM_LINK);
    navigator.clipboard.writeText(url).then(
      () => showMapHint(LOCATION_URL_COPIED),
      () => showMapHint(CLIPBOARD_DENIED, 'error'),
    );
    setMapContextMenu(null);
  };

  const handleReportIssue = () => {
    if (!mapContextMenu) return;
    const { x, y, lat, lon } = mapContextMenu;
    const container = mapRef.current?.getContainer().getBoundingClientRect();
    const spot = { x: (container?.left ?? 0) + x, y: (container?.top ?? 0) + y };
    // The spot's own URL, not currentAtlasUrl() (which drops the map position, #1519): the spot is what's reported.
    setMapSpotReport({
      spot,
      title: `Map issue near ${lat.toFixed(5)}, ${lon.toFixed(5)}`,
      details: reportDetails([], buildLocationUrl(lat, lon)),
    });
    setMapContextMenu(null);
  };

  const closeMapSpotReport = () => setMapSpotReport(null);

  return { mapContextMenu, handleCopyLocationUrl, handleReportIssue, mapSpotReport, closeMapSpotReport };
}
