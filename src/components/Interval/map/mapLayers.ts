import * as maplibregl from 'maplibre-gl';
import { nightServiceTierColorExpression, type ColorVisionMode } from '../../../../shared/colors';
import { getAtlasPmtilesUrl, getAtlasOverviewPmtilesUrl } from '../../../lib/mapStyle';
import { tileRouteKeyExpr } from '../../../../shared/tileFilterExprs';
import { buildFocusCase, FOCUS_DIM_OPACITY } from '../../../utils/routeFocus';
import { ROUTE_LINE_WIDTH_BY_ZOOM, ROUTE_LINE_OPACITY_BY_ZOOM, LOCAL_ROUTE_LINE_OPACITY, SELECTED_ROUTE_WIDTH_BY_ZOOM, ROUTE_HIT_WIDTH_PX, OVERVIEW_ROUTE_WIDTH_BY_ZOOM, OVERVIEW_ROUTE_OPACITY_BY_ZOOM, ON_DEMAND_OUTLINE_WIDTH_PX, DEBUG_HIGHLIGHT_WIDTH_BY_ZOOM, QUALIFYING_SEGMENT_WIDTH_BY_ZOOM, SHARED_HOVER_WIDTH_BY_ZOOM, NIGHT_SERVICE_WIDTH_BY_ZOOM, FREQUENT_SERVICE_WIDTH_BY_ZOOM, OVERLAY_ROUTE_OPACITY, frequentServiceColorExpression, contextLinePaint, LIVE_CONTEXT_OPACITY, PART_PERIOD_ROUTES_LAYER, partPeriodLine, partPeriodOpacityByZoom, lineWidthPaint } from './routeStyle';
import { ON_DEMAND_FOCUSED_PROP } from './onDemandFocus';
import { stopDotPaint } from './stopStyle';
import { MAP_HALO, ON_DEMAND_AREA_COLOR, ROUTE_LINE_PLACEHOLDER } from '../../../../shared/rules/colours';
import { ROUTE_DETAIL_MIN_ZOOM } from './routeStyle';
import { dashedWhere } from './lineDash';
import { HISTORY_APPROXIMATE_PROP } from '../../../../shared/historyYearMap';

/** Every route click target's paint: an invisible line at the shared hit width (the colour is never seen). */
/** A click target's paint: invisible, the route lines' hit width (CIV-1092's shared stretches use it too). */
export const HIT_LAYER_PAINT = { 'line-color': '#000000', ...lineWidthPaint(ROUTE_HIT_WIDTH_PX), 'line-opacity': 0 } as const;

// Selected on-demand features keep their normal paint; the rest fade like routes behind a selection.
const ON_DEMAND_FOCUS_MATCH = ['!=', ['get', ON_DEMAND_FOCUSED_PROP], false];
// Zone fills are already faint (0.12), so fade them proportionally instead of to the shared 0.18.
const ON_DEMAND_FADED_FILL_OPACITY = 0.03;
// Zone outlines and fills are drawn thin and light at regional zoom, where they would otherwise
// outweigh the routes (CIV-89), and reach full strength by street zoom.
const ON_DEMAND_REGIONAL_ZOOM = 8;
const ON_DEMAND_STREET_ZOOM = 13;
/** Paint that eases from `regional` at regional zoom to `street` at street zoom. */
function onDemandByZoom(regional: unknown, street: unknown): unknown[] {
  return ['interpolate', ['linear'], ['zoom'], ON_DEMAND_REGIONAL_ZOOM, regional, ON_DEMAND_STREET_ZOOM, street];
}
/** One on-demand opacity: focused, by whether the zone's hours are confirmed, else faded. */
function onDemandOpacity(confirmed: number, unconfirmed: number, faded: number): unknown[] {
  return buildFocusCase(ON_DEMAND_FOCUS_MATCH, ['case', ['==', ['get', 'hoursConfirmed'], false], unconfirmed, confirmed], faded);
}

// Debug-only route highlight layer (?highlight=... -- see MapCanvasProps.highlightRoutes).
// High-contrast palette deliberately distinct from HEADWAY_TIERS colors so it reads as an
// overlay, not another frequency tier.
const HIGHLIGHT_COLORS = ['#ff2d6f', '#00c2ff', '#ffd400', '#39ff6a', '#b967ff', '#ff8a1f'];
const HIGHLIGHT_KEY_EXPR: any = tileRouteKeyExpr();

function buildHighlightFilter(keys: string[]): any {
  if (keys.length === 0) return ['==', ['literal', 0], ['literal', 1]];
  return ['in', HIGHLIGHT_KEY_EXPR, ['literal', keys]];
}

function buildHighlightPaint(keys: string[]): any {
  if (keys.length === 0) return '#000000';
  const cases: any[] = ['match', HIGHLIGHT_KEY_EXPR];
  keys.forEach((key, i) => cases.push(key, HIGHLIGHT_COLORS[i % HIGHLIGHT_COLORS.length]));
  cases.push('#000000');
  return cases;
}

/** The shared PMTiles route archives: detailed and simplified overview geometry. */
function addPmtilesSources(map: maplibregl.Map) {
  // Keep PMTiles out of the initial style. A stalled route-tile request must
  // not prevent MapLibre from reaching this point or block local GeoJSON.
  map.addSource('atlas-pmtiles', {
    type: 'vector',
    url: `pmtiles://${getAtlasPmtilesUrl()}`,
  });
  map.addSource('atlas-overview-pmtiles', {
    type: 'vector',
    url: `pmtiles://${getAtlasOverviewPmtilesUrl()}`,
  });
}

/** On-demand service zones (fill and dashed outline) and their stops. */
function addOnDemandLayers(map: maplibregl.Map) {
  // Demand-responsive agencies may publish a service boundary without
  // route shapes. Keep the boundary in its own layer so it is visibly
  // different from scheduled route geometry.
  map.addSource('on-demand-service-areas', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });
  map.addLayer({
    id: 'on-demand-service-area-fill',
    type: 'fill',
    source: 'on-demand-service-areas',
    paint: {
      'fill-color': ON_DEMAND_AREA_COLOR,
      'fill-opacity': onDemandByZoom(
        onDemandOpacity(0.05, 0.02, ON_DEMAND_FADED_FILL_OPACITY / 2),
        onDemandOpacity(0.12, 0.05, ON_DEMAND_FADED_FILL_OPACITY),
      ) as any,
    },
    layout: { visibility: 'none' },
  });
  map.addLayer({
    id: 'on-demand-service-area-line',
    type: 'line',
    source: 'on-demand-service-areas',
    paint: {
      'line-color': ON_DEMAND_AREA_COLOR,
      ...lineWidthPaint(onDemandByZoom(ON_DEMAND_OUTLINE_WIDTH_PX.regional, ON_DEMAND_OUTLINE_WIDTH_PX.street)),
      'line-opacity': onDemandByZoom(
        onDemandOpacity(0.35, 0.15, FOCUS_DIM_OPACITY / 2),
        onDemandOpacity(0.95, 0.4, FOCUS_DIM_OPACITY),
      ) as any,
      'line-dasharray': [2, 1.5],
    },
    layout: { visibility: 'none' },
  });
  map.addSource('on-demand-stop-points', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });
  map.addLayer({
    id: 'on-demand-stop-points',
    type: 'circle',
    source: 'on-demand-stop-points',
    minzoom: 9,
    paint: {
      'circle-color': ON_DEMAND_AREA_COLOR,
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 1.25, 12, 3.5, 15, 5],
      'circle-stroke-color': MAP_HALO.light,
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 12, 1.25, 15, 1.5],
      // Light at regional zoom like the zone outlines (CIV-89), full strength by street zoom.
      'circle-opacity': onDemandByZoom(onDemandOpacity(0.35, 0.15, FOCUS_DIM_OPACITY / 2), onDemandOpacity(1, 0.4, FOCUS_DIM_OPACITY)) as any,
      'circle-stroke-opacity': onDemandByZoom(onDemandOpacity(0.35, 0.15, FOCUS_DIM_OPACITY / 2), onDemandOpacity(1, 0.4, FOCUS_DIM_OPACITY)) as any,
    },
    layout: { visibility: 'none' },
  });
}

/**
 * Live context lines (CIV-326): only the routes that currently have a vehicle on the Live map, thin and light, drawn
 * under all other route lines. Hidden and filtered to nothing until the Live hook fills it.
 */
// Width matches the regular map's base route class (buildFriendlyRouteWidthExpression): one even weight.
export { LIVE_CONTEXT_OPACITY };
const LIVE_CONTEXT_PAINT = contextLinePaint(LIVE_CONTEXT_OPACITY);
export const LIVE_CONTEXT_LAYER_IDS = ['live-context-overview-layer', 'live-context-routes-layer', 'live-context-local-layer'] as const;
function addLiveContextLayers(map: maplibregl.Map) {
  const paint = LIVE_CONTEXT_PAINT;
  const layout = { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' } as const;
  const noMatch = ['==', ['get', 'agencySlug'], ''] as any;
  map.addLayer({ id: LIVE_CONTEXT_LAYER_IDS[0], type: 'line', source: 'atlas-overview-pmtiles', 'source-layer': 'routes', maxzoom: 8, filter: noMatch, paint: paint as any, layout: layout as any });
  map.addLayer({ id: LIVE_CONTEXT_LAYER_IDS[1], type: 'line', source: 'atlas-pmtiles', 'source-layer': 'routes', minzoom: ROUTE_DETAIL_MIN_ZOOM, filter: noMatch, paint: paint as any, layout: layout as any });
}

/** The same context lines for agencies drawn from local GeoJSON. */
function addLiveContextLocalLayer(map: maplibregl.Map) {
  map.addLayer({
    id: LIVE_CONTEXT_LAYER_IDS[2],
    type: 'line',
    source: 'local-routes',
    filter: ['==', ['get', 'agencySlug'], ''] as any,
    paint: LIVE_CONTEXT_PAINT as any,
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
  }, 'local-routes-layer');
}

/** Route lines from PMTiles: overview below zoom 8, detailed above, each with a wide hit layer. useOverviewHandoff moves
 * the line layers' handover until the detailed tiles for the view have loaded (CIV-4676). */
function addRouteLayers(map: maplibregl.Map, lightMode: boolean) {
  // Broad maps use simplified route geometry; detailed geometry takes over
  // once the map is close enough for the extra vertices to matter.
  map.addLayer({
    id: 'overview-routes-layer',
    type: 'line',
    source: 'atlas-overview-pmtiles',
    'source-layer': 'routes',
    maxzoom: ROUTE_DETAIL_MIN_ZOOM,
    paint: {
      'line-color': ROUTE_LINE_PLACEHOLDER,
      ...lineWidthPaint(OVERVIEW_ROUTE_WIDTH_BY_ZOOM),
      'line-opacity': OVERVIEW_ROUTE_OPACITY_BY_ZOOM as any,
    },
    layout: { 'line-cap': 'round', 'line-join': 'round' },
  });
  map.addLayer({
    id: 'overview-routes-hit-layer',
    type: 'line',
    source: 'atlas-overview-pmtiles',
    'source-layer': 'routes',
    maxzoom: ROUTE_DETAIL_MIN_ZOOM,
    paint: { ...HIT_LAYER_PAINT },
  });

  // CIV-4269: faded lines in no frequency colour under the detailed lines, for card rows with start/stop words the map has no
  // colour for. Draws nothing until useRouteStyling sets its filter, and stays hidden unless FEATURES.partPeriodLines is on.
  map.addLayer({
    id: PART_PERIOD_ROUTES_LAYER,
    type: 'line',
    source: 'atlas-pmtiles',
    'source-layer': 'routes',
    minzoom: ROUTE_DETAIL_MIN_ZOOM,
    filter: ['==', ['get', 'agencySlug'], ''] as any,
    paint: {
      'line-color': partPeriodLine(lightMode).colour,
      ...lineWidthPaint(ROUTE_LINE_WIDTH_BY_ZOOM),
      'line-opacity': partPeriodOpacityByZoom(lightMode) as any,
    },
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
  });

  // Add detailed route shapes (line) layers
  map.addLayer({
    id: 'routes-layer',
    type: 'line',
    source: 'atlas-pmtiles',
    'source-layer': 'routes',
    minzoom: ROUTE_DETAIL_MIN_ZOOM,
    paint: {
      'line-color': ROUTE_LINE_PLACEHOLDER,
      ...lineWidthPaint(ROUTE_LINE_WIDTH_BY_ZOOM),
      'line-opacity': ROUTE_LINE_OPACITY_BY_ZOOM as any,
    },
    layout: {
      'line-cap': 'round',
      'line-join': 'round'
    }
  });

  // Hit-test overlay (wider lines for clicks/taps)
  map.addLayer({
    id: 'routes-hit-layer',
    type: 'line',
    source: 'atlas-pmtiles',
    'source-layer': 'routes',
    minzoom: ROUTE_DETAIL_MIN_ZOOM,
    paint: { ...HIT_LAYER_PAINT }
  });
}

/** Route lines from loaded GeoJSON, for agencies not yet in the PMTiles archive. */
function addLocalRouteLayers(map: maplibregl.Map) {
  // Beta-only agencies are loaded from their staged GeoJSON until their routes
  // are included in the shared PMTiles archive.
  map.addSource('local-routes', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });
  map.addLayer({
    id: 'local-routes-layer',
    type: 'line',
    source: 'local-routes',
    paint: {
      'line-color': ['get', 'localHeadwayColor'],
      ...lineWidthPaint(ROUTE_LINE_WIDTH_BY_ZOOM),
      'line-opacity': LOCAL_ROUTE_LINE_OPACITY,
    },
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'visible' },
  });
  map.addLayer({
    id: 'local-routes-hit-layer',
    type: 'line',
    source: 'local-routes',
    paint: { ...HIT_LAYER_PAINT },
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'visible' },
  });
}

/** CIV-152 section colours over the base route lines. */
function addSectionColourLayers(map: maplibregl.Map) {
  // CIV-152 (beta): sections whose grade differs from the route's tier, over the base
  // route lines. Empty unless FEATURES.segmentColours is on; the selected route's sections
  // are drawn again above the selected-route layers so they stay visible there.
  map.addSource('route-segments', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });
  map.addLayer({
    id: 'route-segments-layer',
    type: 'line',
    source: 'route-segments',
    minzoom: ROUTE_DETAIL_MIN_ZOOM,
    paint: {
      'line-color': ['get', 'color'],
      ...lineWidthPaint(ROUTE_LINE_WIDTH_BY_ZOOM),
      'line-opacity': ROUTE_LINE_OPACITY_BY_ZOOM as any,
    },
    layout: { 'line-cap': 'round', 'line-join': 'round' },
  });
  // CIV-4678 (#1500, Ryan on Calgary MAX Purple: "It wont even let me click the grey route here tho"): a section drawn here can
  // be the only line showing (a limited-service pattern's base line is gated off), so it needs its own click target.
  map.addLayer({
    id: 'route-segments-hit-layer',
    type: 'line',
    source: 'route-segments',
    minzoom: ROUTE_DETAIL_MIN_ZOOM,
    paint: { ...HIT_LAYER_PAINT },
    layout: { 'line-cap': 'round', 'line-join': 'round' },
  });
}

/** Night Service overlay. */
function addNightServiceLayers(map: maplibregl.Map, colorMode: ColorVisionMode) {
  // Night Service uses loaded agency GeoJSON as a local overlay. This keeps the map
  // scoped to the current area and avoids relying on a tile-property filter when the
  // deployed PMTiles are from a different refresh generation.
  map.addSource('night-service-routes', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });
  map.addLayer({
    id: 'night-service-routes-layer',
    type: 'line',
    source: 'night-service-routes',
    paint: {
      // CIV-1329: three shades by night grade (30 darker, 90 lighter).
      'line-color': nightServiceTierColorExpression(colorMode) as any,
      ...lineWidthPaint(NIGHT_SERVICE_WIDTH_BY_ZOOM),
      'line-opacity': OVERLAY_ROUTE_OPACITY,
    },
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
  });
  map.addLayer({
    id: 'night-service-routes-hit-layer',
    type: 'line',
    source: 'night-service-routes',
    paint: { ...HIT_LAYER_PAINT },
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
  });
}

/** Frequent-service overlay. */
function addFrequentServiceLayers(map: maplibregl.Map) {
  map.addSource('frequent-service-routes', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });
  map.addLayer({
    id: 'frequent-service-routes-layer',
    type: 'line',
    source: 'frequent-service-routes',
    paint: {
      // The startup colours; the route styling effect repaints them for the colour-vision setting.
      'line-color': frequentServiceColorExpression('default') as any,
      ...lineWidthPaint(FREQUENT_SERVICE_WIDTH_BY_ZOOM),
      'line-opacity': OVERLAY_ROUTE_OPACITY,
    },
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
  });
  map.addLayer({
    id: 'frequent-service-routes-hit-layer',
    type: 'line',
    source: 'frequent-service-routes',
    paint: { ...HIT_LAYER_PAINT },
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
  });
}

/** The selected route, drawn above every other route line. */
function addSelectedRouteLayers(map: maplibregl.Map) {
  // A selected route must be above overlapping routes. Keeping it in the
  // shared vector layer lets MapLibre draw whichever feature comes last on
  // top, so the selected route can disappear on shared geometry.
  map.addLayer({
    id: 'selected-route-layer',
    type: 'line',
    source: 'atlas-pmtiles',
    'source-layer': 'routes',
    minzoom: ROUTE_DETAIL_MIN_ZOOM,
    paint: {
      'line-color': ROUTE_LINE_PLACEHOLDER,
      ...lineWidthPaint(SELECTED_ROUTE_WIDTH_BY_ZOOM),
      'line-opacity': 1,
    },
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    filter: ['==', ['get', 'routeId'], ''] as any,
  });
  map.addLayer({
    id: 'selected-local-route-layer',
    type: 'line',
    source: 'local-routes',
    paint: {
      'line-color': ['get', 'localHeadwayColor'],
      ...lineWidthPaint(SELECTED_ROUTE_WIDTH_BY_ZOOM),
      'line-opacity': 1,
    },
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    filter: ['==', ['get', 'routeId'], ''] as any,
  });
  map.addLayer({
    id: 'selected-route-segments-layer',
    type: 'line',
    source: 'route-segments',
    minzoom: ROUTE_DETAIL_MIN_ZOOM,
    paint: {
      'line-color': ['get', 'color'],
      ...lineWidthPaint(SELECTED_ROUTE_WIDTH_BY_ZOOM),
      'line-opacity': 1,
    },
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    filter: ['==', ['get', 'routeId'], ''] as any,
  });
}

/** Debug-only `?highlight=` route layer. */
function addDebugHighlightLayer(map: maplibregl.Map, highlightRoutes: string[]) {
  // Debug-only route highlight layer -- see MapCanvasProps.highlightRoutes.
  map.addLayer({
    id: 'debug-highlight-layer',
    type: 'line',
    source: 'atlas-pmtiles',
    'source-layer': 'routes',
    paint: {
      'line-color': buildHighlightPaint(highlightRoutes),
      ...lineWidthPaint(DEBUG_HIGHLIGHT_WIDTH_BY_ZOOM),
      'line-opacity': 0.95,
    },
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    filter: buildHighlightFilter(highlightRoutes),
  });
}

/** Stop points from PMTiles. */
function addStopsLayer(map: maplibregl.Map, lightMode: boolean) {
  map.addLayer({
    id: 'stops-layer',
    type: 'circle',
    source: 'atlas-pmtiles',
    'source-layer': 'stops',
    paint: stopDotPaint(lightMode) as any,
  });
}

/** #317 qualifying-segment overlay and its hit layer. */
function addFrequencySegmentLayers(map: maplibregl.Map) {
  // Frequency filter qualifying-segment overlay (#317): bright line drawn on top of the
  // (dimmed) base route for the stretch of stops that actually meets the active frequency
  // filter, when only part of the route does. See frequencySegmentOverlay above.
  map.addSource('frequency-qualifying-segments', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] }
  });
  // CIV-6767: a selected route that passes the filter only on its shared stretch draws these pieces of it, under the stops as
  // the other selected-route lines are.
  map.addLayer({
    id: 'selected-route-stretch-layer',
    type: 'line',
    source: 'frequency-qualifying-segments',
    paint: {
      'line-color': ['get', 'color'],
      ...lineWidthPaint(SELECTED_ROUTE_WIDTH_BY_ZOOM),
      'line-opacity': 1,
    },
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    filter: ['==', ['get', 'routeId'], ''] as any,
  }, 'stops-layer');
  map.addLayer({
    id: 'frequency-qualifying-segments-layer',
    type: 'line',
    source: 'frequency-qualifying-segments',
    paint: {
      'line-color': ['get', 'color'],
      ...lineWidthPaint(QUALIFYING_SEGMENT_WIDTH_BY_ZOOM),
      'line-opacity': 1.0
    },
    layout: {
      'line-cap': 'round',
      'line-join': 'round'
    }
  });
  map.addLayer({
    id: 'frequency-qualifying-segments-hit-layer',
    type: 'line',
    source: 'frequency-qualifying-segments',
    paint: { ...HIT_LAYER_PAINT },
    layout: { 'line-cap': 'round', 'line-join': 'round' },
  });
}

/** Combined route-row hover geometry. */
function addSharedHoverLayer(map: maplibregl.Map) {
  // Combined route-row hover geometry. This is deliberately separate from the PMTiles
  // route layer so only the stops shared by the hovered direction's branches are brightened.
  map.addSource('shared-hover-segments', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });
  map.addLayer({
    id: 'shared-hover-segments-layer',
    type: 'line',
    source: 'shared-hover-segments',
    paint: {
      'line-color': ['get', 'color'],
      ...lineWidthPaint(SHARED_HOVER_WIDTH_BY_ZOOM),
      'line-opacity': 1,
    },
    layout: { 'line-cap': 'round', 'line-join': 'round' },
  });
}

/** History's year routes that carry their own shape (the rest are today's route lines, #1028 batch A). */
function addHistoryLayers(map: maplibregl.Map) {
  // CIV-6429: a year drawn as straight stop-to-stop lines (no published shape) is dashed, with no notice (Ryan picked 1).
  const dash = dashedWhere(['==', ['get', HISTORY_APPROXIMATE_PROP], true]);
  // History scrubber routes layer (AI-198) - multiple historical routes
  map.addSource('history-routes', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] }
  });
  map.addLayer({
    id: 'history-routes-layer',
    type: 'line',
    source: 'history-routes',
    paint: {
      'line-color': ['get', 'color'],
      // The regular route lines' widths; History's focus paint (useRouteStyling) overrides while a route is open.
      ...lineWidthPaint(ROUTE_LINE_WIDTH_BY_ZOOM),
      'line-opacity': 1,
      ...dash.paint,
    },
    layout: {
      'line-cap': dash.cap,
      'line-join': 'round'
    }
  });
  // CIV-6693: these lines had no click target, so on a past year most of an agency's lines took no click.
  map.addLayer({
    id: 'history-routes-hit-layer',
    type: 'line',
    source: 'history-routes',
    paint: { ...HIT_LAYER_PAINT },
    layout: { 'line-cap': 'round', 'line-join': 'round' },
  });
}

/**
 * Every source and layer the map adds once its basemap style has loaded, in drawing order
 * (first added is drawn lowest). Each overlay starts empty; its own hook fills it.
 */
export function addMapLayers(map: maplibregl.Map, { lightMode, colorMode, highlightRoutes }: { lightMode: boolean; colorMode: ColorVisionMode; highlightRoutes: string[] }) {
  addPmtilesSources(map);
  addOnDemandLayers(map);
  addLiveContextLayers(map);
  addRouteLayers(map, lightMode);
  addLocalRouteLayers(map);
  addLiveContextLocalLayer(map);
  addSectionColourLayers(map);
  addNightServiceLayers(map, colorMode);
  addFrequentServiceLayers(map);
  addSelectedRouteLayers(map);
  addDebugHighlightLayer(map, highlightRoutes);
  addStopsLayer(map, lightMode);
  addFrequencySegmentLayers(map);
  addSharedHoverLayer(map);
  addHistoryLayers(map);
}
