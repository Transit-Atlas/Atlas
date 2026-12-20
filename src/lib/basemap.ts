import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import { apiPath } from '../../shared/rules/paths';

/**
 * The CARTO basemap. CARTO's terms allow its tiles only straight from CARTO to the browser, never proxied or cached on a
 * server (CIV-980). Ryan's basemap key is public by design: CARTO serves it only to transitatlas.fyi and its subdomains,
 * so it sits in the tile URLs. localhost is not on that list, so local dev loads tiles through the dev server's
 * /api/carto-tiles route (local-api/carto-tiles.ts, never deployed) with the server key.
 */
const PUBLIC_CARTO_KEY = 'cb1_4vgm_1_bddf0dba122b55aa0ea4293a';
const CARTO_KEY = import.meta.env.VITE_CARTO_BASEMAP_KEY || PUBLIC_CARTO_KEY;

/** The basemap's full credit line: the map's hover, MapLibre's attribution and image exports. */
export const BASEMAP_ATTRIBUTION = 'Map tiles by CARTO, under CC BY 3.0. Data by OpenStreetMap, under ODbL.';

/**
 * CARTO's light and dark basemaps, with place names (`_all`, the main map) or without (`_nolabels`, the Frequent story, CIV-1168),
 * and the dark map's names alone (`dark_only_labels`, drawn over its dimmed streets).
 */
export type CartoStyle = 'light_all' | 'dark_all' | 'light_nolabels' | 'dark_nolabels' | 'dark_only_labels';

/**
 * How bright the dark map's streets are drawn, as MapLibre's raster-brightness-max (1 is CARTO's own). CIV-4910 (Ryan,
 * 2026-12-17, picked 1, "1 I suppose": dim the dark map's streets and keep a plain line): dimmer streets let every route stand
 * out, the faded "Part of the time" line most of all. Place names sit on a layer of their own above them, at full brightness.
 */
export const DARK_STREETS_BRIGHTNESS = 0.5;

/** A style's tile URL: CARTO directly in builds, the dev server's key route under `npm run dev`. */
export const cartoTiles = (style: CartoStyle, dev = import.meta.env.DEV): string[] => [dev
  ? `${apiPath('carto-tiles')}?style=${style}&z={z}&x={x}&y={y}`
  : `https://basemaps.cartocdn.com/rastertiles/${style}/{z}/{x}/{y}.png?key=${encodeURIComponent(CARTO_KEY)}`];

/**
 * The basemap as a MapLibre style: a light and a dark CARTO layer, one visible at a time for the theme (switch with
 * `setLayoutProperty`). Every map in Atlas starts from this; `labels: false` leaves out place names (CIV-1168). The dark map's
 * streets are dimmed (DARK_STREETS_BRIGHTNESS) under its names, which CARTO serves as a layer of their own.
 */
/** The dark map's place names, over its dimmed streets. */
const DARK_NAMES_LAYER = 'basemap-dark-names';

export function basemapStyle(lightMode: boolean, { labels = true }: { labels?: boolean } = {}): StyleSpecification {
  const kind = labels ? 'all' : 'nolabels';
  const dark = { visibility: lightMode ? 'none' as const : 'visible' as const };
  return {
    version: 8,
    sources: {
      'cartodb-light': { type: 'raster', tiles: cartoTiles(`light_${kind}`), tileSize: 256, attribution: BASEMAP_ATTRIBUTION },
      'cartodb-dark': { type: 'raster', tiles: cartoTiles('dark_nolabels'), tileSize: 256, attribution: BASEMAP_ATTRIBUTION },
      ...(labels ? { 'cartodb-dark-names': { type: 'raster' as const, tiles: cartoTiles('dark_only_labels'), tileSize: 256 } } : {}),
    },
    layers: [
      { id: 'basemap-light', type: 'raster', source: 'cartodb-light', layout: { visibility: lightMode ? 'visible' : 'none' } },
      { id: 'basemap-dark', type: 'raster', source: 'cartodb-dark', paint: { 'raster-brightness-max': DARK_STREETS_BRIGHTNESS }, layout: dark },
      ...(labels ? [{ id: DARK_NAMES_LAYER, type: 'raster' as const, source: 'cartodb-dark-names', layout: dark }] : []),
    ],
  };
}

/**
 * Show the light or dark basemap layer for the theme, on a map built from basemapStyle. Toggles visibility rather than
 * calling setStyle, which would drop the layers a map adds itself (routes, stops). A layer not there yet is skipped.
 */
export function showBasemapTheme(map: Pick<MapLibreMap, 'getLayer' | 'setLayoutProperty'>, lightMode: boolean): void {
  for (const [id, visible] of [['basemap-light', lightMode], ['basemap-dark', !lightMode], [DARK_NAMES_LAYER, !lightMode]] as const) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
  }
}
