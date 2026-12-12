import { useEffect, useState } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { urlView } from '../../../utils/regionView';
import { mergeUrlSearchParams } from '../../../../shared/syncUrlParams';
import { MAP_URL, linkUpdate } from '../../../../shared/urlSchema';
import { withShareTags, SHARE_UTM_MEDIUM_LINK, type ShareMedium } from '../../../lib/analytics';
import { CLIPBOARD_DENIED, LOCATION_URL_COPIED } from '../../../../shared/noticeCopy';
import { reportDetails } from '../../../utils/reportIssue';
import type { ReportSpot } from '../cardUi/reportButton';

/** What the map's report form needs: where on screen it opens, and the report's title and details. */
export interface MapSpotReport { spot: ReportSpot; title: string; details: string }

/**
 * Right-click a spot to open a small menu: copy a URL pointing at that exact
 * location + current zoom (handy for a bug report or handing someone the
 * precise spot under the cursor), or open the cards' report form for that
 * spot, its URL filled in (CIV-4660). Also reports the user's own pans and zooms (onUserMove).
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
    map.on('contextmenu', onContextMenu);
    map.on('click', closeMenu);
    map.on('movestart', onMoveStart);
    container.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      map.off('contextmenu', onContextMenu);
      map.off('click', closeMenu);
      map.off('movestart', onMoveStart);
      container.removeEventListener('wheel', onWheel);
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
