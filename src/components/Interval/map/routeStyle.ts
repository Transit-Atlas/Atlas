import * as maplibregl from 'maplibre-gl';
import { getHeadwayTiers, getTierColor, buildDefaultRouteLineOpacityExpression, ROUTE_LINE_OPACITY_STOPS, buildFocusedRouteLineOpacityExpression, type ColorVisionMode } from '../../../../shared/colors';
import type { TimePeriod } from '../../../hooks/useIntervalStats';
import { tileDrawGateHeadwayExpr, tileFilterColourHeadwayExpr, tilePeriodServiceExpr, tileRouteKeyExpr } from '../../../../shared/tileFilterExprs';
import { splitRouteKey } from '../../../../shared/routeKey';
import { buildPartialMatchFilterExpression, type computeFrequencySegmentOverlay } from '../../../../shared/frequencySegments';
import { buildFocusCase, FOCUS_DIM_OPACITY } from '../../../utils/routeFocus';
import { CONTEXT_LINE_COLOUR, FALLBACK_GREY } from '../../../../shared/rules/colours';
import { MAP_ZOOM_HEADWAY_STEPS, NO_HEADWAY_LIMIT } from '../../../../shared/rules/limits';
import { LINE_TRIAL_EXTRA_WIDTH_PX, LINE_TRIAL_FULL_COLOUR_OPACITY, lineTrialFullColour, lineTrialThicker } from '../../../../shared/lineTrial';
import type { LiveGapColourEntry } from '../../../utils/liveFrequencyColours';

/** The zoom where the simplified overview routes hand over to the detailed ones (mapLayers.ts addRouteLayers, useOverviewHandoff). */
export const ROUTE_DETAIL_MIN_ZOOM = 8;

/** A CSS variable's colour for the current theme, read from the page (`--token`); the fallback grey when it is not set. */
export const cssVarColour = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || FALLBACK_GREY;

/** Base route line width by zoom, shared by the regular map and the Live context lines. */
// CIV-4919: the detailed lines start at the overview's width where they take over (zoom 8, ROUTE_DETAIL_MIN_ZOOM), so a
// line keeps its width through the swap; they began at 1.5 px under an overview at 1.8 px.
const TODAY_ROUTE_LINE_WIDTH_STOPS = [ROUTE_DETAIL_MIN_ZOOM, 1.8, 11, 2, 14, 2.5, 17, 3.5] as const;
// CIV-4919: the dev-only line trial's thicker options add LINE_TRIAL_EXTRA_WIDTH_PX at every stop (shared/lineTrial.ts).
export const ROUTE_LINE_WIDTH_STOPS: readonly number[] = lineTrialThicker()
  ? TODAY_ROUTE_LINE_WIDTH_STOPS.map((v, i) => (i % 2 === 1 ? v + LINE_TRIAL_EXTRA_WIDTH_PX : v))
  : TODAY_ROUTE_LINE_WIDTH_STOPS;
export const ROUTE_LINE_WIDTH_BY_ZOOM = ['interpolate', ['linear'], ['zoom'], ...ROUTE_LINE_WIDTH_STOPS] as const;
/** A detailed route line's opacity by zoom before the map styles it by frequency: the stops the styling uses (CIV-4757). */
export const ROUTE_LINE_OPACITY_BY_ZOOM = ['interpolate', ['linear'], ['zoom'], ...ROUTE_LINE_OPACITY_STOPS.flat()] as const;
/** The lines from agency JSON that the tiles don't carry yet (local-routes-layer), at every zoom. */
// CIV-4919: full colour under the dev-only line trial's full-colour options (shared/lineTrial.ts).
export const LOCAL_ROUTE_LINE_OPACITY = lineTrialFullColour() ? LINE_TRIAL_FULL_COLOUR_OPACITY : 0.9;
/** The overview route lines' opacity by zoom before the map styles them. */
/** CIV-4919: it ends at the detailed lines' first opacity at the handover zoom (it was 0.8 there, the detailed lines 0.7). */
export const OVERVIEW_ROUTE_OPACITY_BY_ZOOM = ['interpolate', ['linear'], ['zoom'], 0, 0.65, ROUTE_DETAIL_MIN_ZOOM, ROUTE_LINE_OPACITY_STOPS[0][1]] as const;

/** The selected route's width, px, at every zoom: the main map's and Live's picked route, and Studio Live's segments (#1661). */
export const SELECTED_ROUTE_WIDTH_PX = 3.5;
export const SELECTED_ROUTE_WIDTH_BY_ZOOM = ['interpolate', ['linear'], ['zoom'], 8, SELECTED_ROUTE_WIDTH_PX, 17, SELECTED_ROUTE_WIDTH_PX] as const;

/**
 * Every map line width lives in this file (CIV-2057): a guard test (lineWidthGuard.test.ts) fails if any other file
 * sets a MapLibre `line-width` with a number of its own. Reuse a width below, or add a named one here.
 */
/**
 * CIV-5735 (Ryan: "do we need to refactor the thing to decide the line thickness bc this seems like a recurring issue"):
 * this file is the only one that names MapLibre's `line-width` (and `line-offset`). Every map layer sets a line's width
 * through these: lineWidthPaint in a layer's paint, setLineWidth and lineWidthOf on a drawn layer, setRouteLayerWidth on
 * the main route layers, always with a width from this file. lineWidthGuard fails on `line-width` anywhere else.
 */
export function lineWidthPaint(width: unknown, offset?: unknown): { 'line-width': maplibregl.ExpressionSpecification; 'line-offset'?: maplibregl.ExpressionSpecification } {
  return offset === undefined
    ? { 'line-width': width as maplibregl.ExpressionSpecification }
    : { 'line-width': width as maplibregl.ExpressionSpecification, 'line-offset': offset as maplibregl.ExpressionSpecification };
}
/** Sets a drawn layer's line width (a width from this file). */
export function setLineWidth(map: maplibregl.Map, layerId: string, width: unknown): void {
  map.setPaintProperty(layerId, 'line-width', width as maplibregl.ExpressionSpecification);
}
/** A drawn layer's line width as set now (the image export saves it to put it back). */
export function lineWidthOf(map: maplibregl.Map, layerId: string): unknown {
  return map.getPaintProperty(layerId, 'line-width');
}

/** A route line faded behind a selection, px at zoom 11 (CIV-4919: it follows the base width's zoom curve, scaled). */
export const FADED_ROUTE_WIDTH_PX = 1.25;
/** CIV-4919: a faded line is this share of the base width at every zoom (1.25 px at zoom 11, as before), never a flat px. */
export const FADED_ROUTE_WIDTH_SCALE = FADED_ROUTE_WIDTH_PX / TODAY_ROUTE_LINE_WIDTH_STOPS[TODAY_ROUTE_LINE_WIDTH_STOPS.indexOf(11) + 1];

/**
 * CIV-4919 (Ryan: "The fact the line was thin when it should not be is the bug"): a width by zoom with a feature case at
 * each of the base width's zoom stops, the faded lines at FADED_ROUTE_WIDTH_SCALE of the base there. MapLibre allows zoom
 * only at the top of an expression, so the case sits inside one interpolate over the same stops.
 */
/** CIV-4919: a faded line's width at a zoom: the base width there (clamped at its ends) times FADED_ROUTE_WIDTH_SCALE. */
export function fadedRouteWidthAt(zoom: number): number {
  const st: readonly number[] = TODAY_ROUTE_LINE_WIDTH_STOPS;
  let base: number = st[st.length - 1];
  if (zoom <= st[0]) base = st[1];
  else for (let i = 2; i < st.length; i += 2) if (zoom <= st[i]) { base = st[i - 1] + ((zoom - st[i - 2]) / (st[i] - st[i - 2])) * (st[i + 1] - st[i - 1]); break; }
  return base * FADED_ROUTE_WIDTH_SCALE;
}

export function widthByZoomWithFade(caseAt: (fadedPx: number, basePx: number, zoom: number) => unknown): unknown[] {
  const out: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < ROUTE_LINE_WIDTH_STOPS.length; i += 2) {
    const [zoom, base] = [ROUTE_LINE_WIDTH_STOPS[i], ROUTE_LINE_WIDTH_STOPS[i + 1]];
    // The faded lines keep today's widths under the dev-only line trial (CIV-4919).
    out.push(zoom, caseAt(TODAY_ROUTE_LINE_WIDTH_STOPS[i + 1] * FADED_ROUTE_WIDTH_SCALE, base, zoom));
  }
  return out;
}
/** The selected route's other branches while one branch row is hovered, px. */
export const SELECTED_ROUTE_OTHER_BRANCH_WIDTH_PX = 1.5;
/** The halo under a picked line, 1 px each side of the selected route's width (#1661). */
export const SELECTED_ROUTE_HALO_WIDTH_PX = SELECTED_ROUTE_WIDTH_PX + 2;
/** The soft glow under a clicked line or segment, twice the selected route's width. */
export const SELECTED_ROUTE_GLOW_WIDTH_PX = SELECTED_ROUTE_WIDTH_PX * 2;
/** The invisible click target over a route line, px. */
export const ROUTE_HIT_WIDTH_PX = 18;
/**
 * Route lines on the overview map (below zoom 8). CIV-4919 (Ryan, 2026-12-09: "the zoom line thickness issue iss till
 * happening"): the detailed lines' own curve, so the two layers never drift apart. It was its own 1.0-to-1.8 ramp, but
 * every route paint after load sets all route layers to ROUTE_LINE_WIDTH_BY_ZOOM (flat 1.8 below zoom 8), so a line's
 * width at a regional zoom depended on whether a paint had run yet.
 */
export const OVERVIEW_ROUTE_WIDTH_BY_ZOOM = ROUTE_LINE_WIDTH_BY_ZOOM;
/** On-demand zone outlines, px, at the regional and street zooms. */
export const ON_DEMAND_OUTLINE_WIDTH_PX = { regional: 0.75, street: 2 } as const;
/** The debug highlight over a route (the debug panel). */
export const DEBUG_HIGHLIGHT_WIDTH_BY_ZOOM = ['interpolate', ['linear'], ['zoom'], 8, 3, 11, 4.5, 14, 6, 17, 8] as const;
/** The stretch of a route that meets the frequency filter, drawn over its faded full line (#317). */
export const QUALIFYING_SEGMENT_WIDTH_BY_ZOOM = ['interpolate', ['linear'], ['zoom'], 8, 2.0, 11, 2.6, 14, 3.2, 17, 4.5] as const;
/** The shared stretch a combined route-card row stands for, while that row is hovered. */
export const SHARED_HOVER_WIDTH_BY_ZOOM = ['interpolate', ['linear'], ['zoom'], 8, 2.8, 11, 3.5, 14, 4.2, 17, 5.5] as const;
/** A stop card's serving routes (no row hovered), px at zoom 8 and 14; the other routes fade to FADED_ROUTE_WIDTH_PX. */
export const STOP_SERVING_ROUTE_WIDTH_PX = { 8: 2.0, 14: 3.0 } as const;
/** The image export: route lines and the casing drawn under them, px. */
export const EXPORT_ROUTE_WIDTH_PX = 6;
export const EXPORT_CASING_WIDTH_PX = 10;

/**
 * A focused route's width: the matched lines at the selected route's width, the rest at the faded width, as every
 * other focus (a hovered row, a stop card, History's agency) already draws them (the main map's selected route,
 * History's route and a hovered search result; Studio's picked route, CIV-2057). CIV-3824 (#2117): the rest kept
 * the regular width, 2.5 px beside the selection's 3.5 at street zoom, so "I can barely tell that I have a route selected".
 * Only selectedRouteFade calls it (routeLineFadeGuard).
 */
function focusedRouteLineWidth(match: unknown): unknown[] {
  return widthByZoomWithFade(faded => buildFocusCase(match, SELECTED_ROUTE_WIDTH_PX, faded));
}

/** How a selected-route fade draws the matched lines: at `opacity` (default 1), or under the main route layers' zoom gate. */
export interface SelectedRouteFadeOptions {
  /** The matched lines' opacity (Live's context lines keep their own 0.85). */
  opacity?: number;
  /** The main route layers' frequency-by-zoom gate: a line too infrequent for the zoom stays hidden, not faded. */
  headway?: { expr: unknown; mode: ColorVisionMode };
}

/**
 * CIV-3837 (Ryan, 2026-12-02, after CIV-3824 and CIV-3814 each found a layer that skipped the fade: "Should that be
 * refactored?"): the one selected-route fade. Every route-line layer behind a selection (a picked route, History's route,
 * a hovered search result, Studio's focus routes, Live's context lines, the research overlays, Studio's page lines) takes
 * its width and opacity from here: the matched lines at the selected width, the rest at the faded width and the shared
 * fade opacity. ROUTE_LINE_LAYER_FADE lists every route line layer and how it fades; routeLineFadeGuard.test.ts fails on
 * a line layer missing from it.
 */
export function selectedRouteFade(match: unknown, options: SelectedRouteFadeOptions = {}): { opacity: unknown[]; width: unknown[] } {
  const opacity = options.headway
    ? buildFocusedRouteLineOpacityExpression(match, options.headway.expr, options.headway.mode)
    : buildFocusCase(match, options.opacity ?? 1, FOCUS_DIM_OPACITY);
  return { opacity, width: focusedRouteLineWidth(match) };
}

/** The main route layers (overview, tiles, local shapes): setRouteLayerPaint and setRouteLayerFade paint them together. */
export const ROUTE_LAYER_IDS = ['overview-routes-layer', 'routes-layer', 'local-routes-layer'] as const;

/** The main route layers behind a selection: the shared fade under their zoom gate. */
export function setRouteLayerFade(map: maplibregl.Map, match: unknown, headway: { expr: unknown; mode: ColorVisionMode }) {
  const fade = selectedRouteFade(match, { headway });
  setRouteLayerPaint(map, 'line-opacity', fade.opacity);
  setRouteLayerWidth(map, fade.width);
}

/**
 * CIV-4269 (Ryan, 2026-12-11, picked 1: "Draw these lines faded, with no frequency colour"): a line whose card row reads a
 * number with start/stop words ("every 21 min until 12:10 AM") but that the map gives no colour value (partPeriodLineByPeriod,
 * tiles ppl_, shared/steadyCardRows.ts) is drawn on its own layer, faded, in the grey no palette covers. The route layers,
 * their filter and their colours are untouched: this layer only adds lines the map would otherwise not draw.
 */
export const PART_PERIOD_ROUTES_LAYER = 'part-period-routes-layer';
export const PART_PERIOD_LINE_COLOUR = FALLBACK_GREY;
export const PART_PERIOD_LINE_OPACITY = 0.5;
/** The zoom from which the map draws every route (the zoom gate's no-limit step): the faded lines show from there on. */
const ALL_ROUTES_ZOOM = MAP_ZOOM_HEADWAY_STEPS.find(([, max]) => max >= NO_HEADWAY_LIMIT)![0];
export const PART_PERIOD_LINE_OPACITY_BY_ZOOM = ['step', ['zoom'], 0, ALL_ROUTES_ZOOM, PART_PERIOD_LINE_OPACITY] as const;
const NO_PART_PERIOD_LINES = ['==', ['get', 'agencySlug'], ''] as const;

/** `expr` with every copy of `part` swapped for `withPart` (compared by value: both come from the same builder). */
function swapClause(expr: unknown, part: unknown, withPart: unknown): unknown {
  const key = JSON.stringify(part);
  const walk = (e: unknown): unknown => {
    if (!Array.isArray(e)) return e;
    if (JSON.stringify(e) === key) return withPart;
    return e.map(walk);
  };
  return walk(expr);
}

/**
 * The faded layer's filter: the map's own route filter (search, agencies, day, hide settings), the line marked for the
 * period, and the main layers drawing nothing for it (its zoom-gate headway past every zoom's limit). With Frequency on
 * All the route filter's "runs in this period" test (tilePeriodServiceExpr) is lifted for these lines only: the card
 * reads a number for them, and that test, built from the map's own values, has none to read. Under a frequency grade
 * nothing is drawn: these lines have no number the grade could hold. Overnight and All day never mark a line.
 */
export function partPeriodLineFilter(period: TimePeriod, routeFilter: unknown, maxHeadway: number): unknown {
  if (period === 'all' || period === 'overnight' || maxHeadway !== Infinity) return NO_PART_PERIOD_LINES;
  const marked = ['==', ['get', `ppl_${period}`], true];
  const undrawn = ['>', tileDrawGateHeadwayExpr(period), NO_HEADWAY_LIMIT];
  return concatFilters(swapClause(routeFilter, tilePeriodServiceExpr(period), ['literal', true]), marked, undrawn);
}

/** Live's context lines' opacity with no route picked; a picked route fades the others (liveContextPaint). */
export const LIVE_CONTEXT_OPACITY = 0.85;

/**
 * Live's context lines with a route picked or not. CIV-3814 (Ryan, 2026-12-02: "should we bettr "dim" the non-selected
 * routes too", picked 1): behind a pick they step back as the main map's routes do (selectedRouteFade), keeping their
 * own opacity for the pick; with nothing picked, their regular width and opacity.
 */
export function liveContextPaint(selectedRoute: string | null): { opacity: unknown; width: unknown } {
  if (!selectedRoute) return { opacity: LIVE_CONTEXT_OPACITY, width: CONTEXT_LINE_WIDTH_BY_ZOOM };
  return selectedRouteFade(routeKeyMatchExpression(selectedRoute), { opacity: LIVE_CONTEXT_OPACITY });
}

/** A hovered branch row on the route card: that branch at the selected width, the route's other branches thinner, the rest faded. */
export const hoveredBranchWidth = (branchMatch: unknown, routeMatch: unknown) => widthByZoomWithFade(faded => ['case', branchMatch, SELECTED_ROUTE_WIDTH_PX, routeMatch, SELECTED_ROUTE_OTHER_BRANCH_WIDTH_PX, faded]);
/** A combined (shared-stretch) row hovered: the whole route thinner, the rest faded; the shared overlay is the bright line. */
export const hoveredCoreRowWidth = (routeMatch: unknown) => widthByZoomWithFade(faded => ['case', routeMatch, SELECTED_ROUTE_OTHER_BRANCH_WIDTH_PX, faded]);
/** A stop card's serving routes by zoom, the rest faded. */
export const stopServingWidth = (servingMatch: unknown) => widthByZoomWithFade((faded, _base, zoom) => {
  // The serving width runs from its zoom-8 to its zoom-14 value, held beyond them.
  const t = Math.min(1, Math.max(0, (zoom - 8) / (14 - 8)));
  return ['case', servingMatch, STOP_SERVING_ROUTE_WIDTH_PX[8] + t * (STOP_SERVING_ROUTE_WIDTH_PX[14] - STOP_SERVING_ROUTE_WIDTH_PX[8]), faded];
});
/** History's open agency: its lines at the regular width, every other agency faded. */
export function agencyFocusWidth(agencyMatch: unknown): unknown[] {
  return widthByZoomWithFade((faded, base) => ['case', agencyMatch, base, faded]);
}

/**
 * CIV-5717 (Ryan: "Why are these route lines so thick?"): a page map's line (PageMapLayer, every Studio map) as the main map
 * draws it: the picked line at the selected route's width, a network line at the regular route width, and one faded behind
 * a pick at the faded width. A page layer takes its widths from here only (lineWidthGuard), never the picked width alone.
 */
export function pageLineWidth(picked: unknown, faded: unknown = false): unknown[] {
  return widthByZoomWithFade((fadedPx, base) => ['case', picked, SELECTED_ROUTE_WIDTH_PX, faded, fadedPx, base]);
}
/** CIV-5717: the halo under a page map's line: the picked line's halo (#1661), none under a network line, as on the main map. */
export function pageLineHaloWidth(picked: unknown): unknown[] {
  return ['case', picked, SELECTED_ROUTE_HALO_WIDTH_PX, 0];
}
/**
 * CIV-5717, CIV-5735 (Ryan: "It should not be twice as wide if i havent clicked into any route to slect it"): a page map's
 * side-by-side offset (`offset`, px) on the picked route only; an unpicked route's two directions share one line at the
 * route width, so every unpicked line draws at one width.
 */
export function pageLineOffset(offset: unknown, picked: unknown): unknown[] {
  return ['case', picked, offset, 0];
}

/** The Live map's grey context lines (CIV-326), shared with the Live report maps (CIV-1405). */
/** The context lines' regular width by zoom. */
export const CONTEXT_LINE_WIDTH_BY_ZOOM = ['interpolate', ['linear'], ['zoom'], 0, 1.0, ...ROUTE_LINE_WIDTH_STOPS] as const;
export const contextLinePaint = (opacity: number) => ({
  'line-color': CONTEXT_LINE_COLOUR,
  'line-width': CONTEXT_LINE_WIDTH_BY_ZOOM,
  'line-opacity': opacity,
} as const);

/** Night Service overlay line width by zoom (no route selected). */
export const NIGHT_SERVICE_WIDTH_BY_ZOOM = ['interpolate', ['linear'], ['zoom'], 8, 2, 11, 2.5, 14, 3.2, 17, 4.5] as const;

/** Frequent Service overlay line width by zoom: the every-15 band drawn wider than the every-30 band. */
export const FREQUENT_SERVICE_WIDTH_BY_ZOOM = ['interpolate', ['linear'], ['zoom'],
  8, ['match', ['get', 'frequentServiceBand'], '15', 3.2, 2.0],
  11, ['match', ['get', 'frequentServiceBand'], '15', 3.8, 2.5],
  14, ['match', ['get', 'frequentServiceBand'], '15', 4.6, 3.2],
  17, ['match', ['get', 'frequentServiceBand'], '15', 6.0, 4.5],
] as const;

/** Frequent Service overlay line colour: the every-15 band and the every-30 band in their tier colours. */
export function frequentServiceColorExpression(mode: ColorVisionMode): unknown[] {
  return ['match', ['get', 'frequentServiceBand'], '15', getTierColor('15', mode), getTierColor('30', mode)];
}

/** Opacity of a research overlay's lines when no route is selected. */
export const OVERLAY_ROUTE_OPACITY = 0.9;

/** The research modes' own route overlays, with each one's line width when no route is selected. */
export const RESEARCH_OVERLAY_LAYERS = [
  { id: 'night-service-routes-layer', view: 'night', width: NIGHT_SERVICE_WIDTH_BY_ZOOM },
  { id: 'frequent-service-routes-layer', view: 'frequent', width: FREQUENT_SERVICE_WIDTH_BY_ZOOM },
] as const;

/**
 * Paint for a research overlay layer (Night, Frequent Service). With a route selected in that view the
 * other lines fade behind it with the same shared focus paint as the main map's route layers;
 * otherwise the layer's own default opacity and width.
 */
export function researchOverlayPaint(defaultWidth: unknown, selectedRoute: string | null): { opacity: unknown; width: unknown } {
  if (!selectedRoute) return { opacity: OVERLAY_ROUTE_OPACITY, width: defaultWidth };
  const match = routeKeyMatchExpression(selectedRoute);
  const fade = selectedRouteFade(match);
  return { opacity: fade.opacity, width: focusedOverlayWidth(defaultWidth, match, fade.width) };
}

/**
 * The overlay's width with a route selected: the shared focus case at every zoom stop, except the selected
 * line never draws thinner than it did unselected (the overlays' own widths pass the shared 3.5 at street
 * zoom, so a flat 3.5 would thin the selection). A zoom expression must stay the top-level interpolate,
 * so the case goes inside each stop.
 */
function focusedOverlayWidth(defaultWidth: unknown, match: unknown, focusedWidth: unknown): unknown {
  if (!Array.isArray(defaultWidth) || defaultWidth[0] !== 'interpolate') return focusedWidth;
  const [op, curve, input, ...stops] = defaultWidth as unknown[];
  const out: unknown[] = [op, curve, input];
  for (let i = 0; i < stops.length; i += 2) {
    const zoom = stops[i] as number;
    out.push(zoom, ['case', match, ['max', SELECTED_ROUTE_WIDTH_PX, stops[i + 1]], fadedRouteWidthAt(zoom)]);
  }
  return out;
}

type PartialMatches = ReturnType<typeof computeFrequencySegmentOverlay>['partialMatches'];

/** Flatten nested ['all', ...] filters into one clause list for MapLibre. */
export function concatFilters(...parts: any[]): any {
  const clauses: any[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (Array.isArray(part) && part[0] === 'all') clauses.push(...part.slice(1));
    else clauses.push(part);
  }
  if (clauses.length === 0) return null;
  return clauses.length === 1 ? clauses[0] : ['all', ...clauses];
}

export function routeKeyMatchExpression(key: string): any {
  const { agencySlug, routeId, routeBranch } = splitRouteKey(key);
  if (routeBranch) return ['==', tileRouteKeyExpr(), key];
  return ['==', ['concat', ['coalesce', ['get', 'agencySlug'], ''], '::', ['coalesce', ['get', 'routeId'], '']], `${agencySlug}::${routeId}`];
}

/**
 * True when a route feature serves any sibling stop of the selected hub.
 *
 * Originally read `['get', id, ['get', 'stopHeadways']]` against the PMTiles feature -- but
 * tippecanoe JSON-stringifies nested properties like `stopHeadways` into scalar strings in the
 * tile output (confirmed by decoding a production tile, #317 investigation), so that nested `get`
 * always evaluated against a string, not an object, and silently matched nothing. Uses the real
 * per-agency GeoJSON already held in `layers` (parsed, not tile-serialized) to find which routes
 * actually serve the sibling stops, then matches by route key -- the same pattern already used for
 * selectedRoute/hoveredSearchRoute matching below.
 */
export function buildServingStopMatchExpression(
  layers: Record<string, GeoJSON.FeatureCollection> | undefined,
  siblingIdsByAgency: Record<string, Set<string>> | undefined,
): any {
  if (!layers || !siblingIdsByAgency) return false;
  const keys = new Set<string>();
  for (const [slug, stopIds] of Object.entries(siblingIdsByAgency)) {
    if (stopIds.size === 0) continue;
    const fc = layers[slug];
    if (!fc) continue;
    for (const f of fc.features) {
      if (f.geometry.type !== 'LineString') continue;
      const p = f.properties as Record<string, unknown> | null;
      const routeId = p?.routeId as string | undefined;
      const stopHeadways = p?.stopHeadways as Record<string, number | null> | undefined;
      if (!routeId || !stopHeadways) continue;
      for (const id of stopIds) {
        if (Object.prototype.hasOwnProperty.call(stopHeadways, id)) {
          keys.add(`${slug}::${routeId}`);
          break;
        }
      }
    }
  }
  if (keys.size === 0) return false;
  const routeKeyExpr: any = tileRouteKeyExpr();
  return ['in', routeKeyExpr, ['literal', [...keys]]];
}

/**
 * Color route lines by the filter itself (CIV-3685): a line never takes a grade's colour while that grade's filter hides it.
 * CIV-4993: the filter headway is bound once with `let` instead of repeated in every tier's test, so MapLibre parses a
 * fifth of the expression when it is set on each route layer at start-up (same colours, much less main-thread work).
 */
export function buildEffectiveHeadwayColorExpression(period: TimePeriod, mode: ColorVisionMode): any {
  const headway = ['var', 'colourHeadway'];
  const expression: any[] = ['case'];
  const tiers = getHeadwayTiers(mode);
  for (const tier of tiers) {
    if (tier.max === Infinity) break;
    expression.push(['<=', headway, tier.max], tier.color);
  }
  expression.push(tiers[tiers.length - 1].color);
  return ['let', 'colourHeadway', tileFilterColourHeadwayExpr(period), expression];
}

/**
 * CIV-6107: main Live's line colours from the live gaps (liveNetworkColours, whose colours come from
 * liveGapColour, the function Studio's Frequency view colours by). Each measured route matches on its agency and
 * its route id first, then its short name (the analysis key is one or the other, as liveRouteColours reads), and
 * on its direction where the entry carries one: tile directionIds arrive as numbers or strings by source. Every
 * line with no entry takes `grey` (no reading): never a scheduled colour, so a Live page cannot show the schedule
 * as if it were live. With no entries the expression is the grey alone.
 */
function liveGapClauses(entries: readonly LiveGapColourEntry[], values: (e: LiveGapColourEntry) => unknown): unknown[] {
  const clause = (e: LiveGapColourEntry, prop: string) => {
    const match: unknown[] = [['==', ['get', 'agencySlug'], e.agency], ['==', ['get', prop], e.route]];
    if (e.directionId != null) match.push(['any', ['==', ['get', 'directionId'], e.directionId], ['==', ['get', 'directionId'], String(e.directionId)]]);
    return [['all', ...match], values(e)];
  };
  return [...entries.flatMap(e => clause(e, 'routeId')), ...entries.flatMap(e => clause(e, 'routeShortName'))];
}

/** The live gaps' line colour expression (buildLiveGapColourExpression's doc); `grey` where there is no reading. */
export function buildLiveGapColourExpression(entries: readonly LiveGapColourEntry[], grey: string): any {
  return entries.length ? ['case', ...liveGapClauses(entries, e => e.color), grey] : grey;
}

/** The live gaps' draw-order ranks, as Studio's network ranks them (CIV-5735): the slower direction on top, no reading under every measured line. */
export function buildLiveGapRankExpression(entries: readonly LiveGapColourEntry[]): any {
  return entries.length ? ['case', ...liveGapClauses(entries, e => e.rank), -1] : -1;
}

export { localRouteHeadwayColor } from '../../../../shared/colors';

export function buildFriendlyRouteWidthExpression(headwayExpr: unknown): any {
  const widthForZoom = (base: number) => ['case',
    ['<=', headwayExpr, 10], base + 0.8,
    ['<=', headwayExpr, 15], base + 0.5,
    ['<=', headwayExpr, 20], base + 0.25,
    base,
  ];
  // CIV-4919: the base at each zoom is the route lines' own (ROUTE_LINE_WIDTH_STOPS); it kept CIV-4919's old 1.5 px at
  // zoom 8, so in this mode a line thinned where the default map's held 1.8.
  const out: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < ROUTE_LINE_WIDTH_STOPS.length; i += 2) out.push(ROUTE_LINE_WIDTH_STOPS[i], widthForZoom(ROUTE_LINE_WIDTH_STOPS[i + 1]));
  return out;
}

// Beta-only agencies are rendered from the local GeoJSON layer until their routes are in the
// shared PMTiles archive. Keep focus styling in sync across both route sources.
export function setRouteLayerPaint(map: maplibregl.Map, property: 'line-opacity', value: any) {
  for (const layerId of ROUTE_LAYER_IDS) {
    if (map.getLayer(layerId)) map.setPaintProperty(layerId, property, value);
  }
}
/** The main route layers' width, all together (CIV-5735: through setLineWidth, like every other line). */
export function setRouteLayerWidth(map: maplibregl.Map, width: unknown) {
  for (const layerId of ROUTE_LAYER_IDS) {
    if (map.getLayer(layerId)) setLineWidth(map, layerId, width);
  }
}

/** Default route paint (no selection or focus), keeping the #317 partial-match dim. */
export function resetRoutesLayerDefaultPaint(map: maplibregl.Map, period: TimePeriod, partialMatches: PartialMatches) {
  if (!map.getLayer('overview-routes-layer') && !map.getLayer('routes-layer') && !map.getLayer('local-routes-layer')) return;
  // Must match the main filter effect's zoom gate (tileDrawGateHeadwayExpr(period), CIV-4678) exactly --
  // this used to be a separately hand-maintained all-day-only expression that ignored the active
  // period filter, so a route whose all-day headway differs from its period-specific headway could
  // get a different zoom-gate opacity/visibility here than the main effect would compute for the
  // same route, until something else triggered the main effect to re-run and overwrite it.
  const headwayExpr: any = tileDrawGateHeadwayExpr(period);
  setRouteLayerWidth(map, ROUTE_LINE_WIDTH_BY_ZOOM);
  const defaultOpacity = buildDefaultRouteLineOpacityExpression(headwayExpr) as any;
  if (partialMatches.length > 0) {
    const partialMatch = buildPartialMatchFilterExpression(partialMatches);
    if (map.getLayer('routes-layer')) {
      map.setPaintProperty('routes-layer', 'line-opacity', buildDefaultRouteLineOpacityExpression(headwayExpr, partialMatch) as any);
    }
    if (map.getLayer('overview-routes-layer')) {
      map.setPaintProperty('overview-routes-layer', 'line-opacity', buildDefaultRouteLineOpacityExpression(headwayExpr, partialMatch) as any);
    }
    if (map.getLayer('local-routes-layer')) map.setPaintProperty('local-routes-layer', 'line-opacity', LOCAL_ROUTE_LINE_OPACITY);
  } else {
    if (map.getLayer('routes-layer')) map.setPaintProperty('routes-layer', 'line-opacity', defaultOpacity);
    if (map.getLayer('overview-routes-layer')) map.setPaintProperty('overview-routes-layer', 'line-opacity', defaultOpacity);
    if (map.getLayer('local-routes-layer')) map.setPaintProperty('local-routes-layer', 'line-opacity', LOCAL_ROUTE_LINE_OPACITY);
  }
}

/** How a map line layer behaves behind a selected route (CIV-3837). */
export type RouteLineFade =
  /** Steps back behind a selection with selectedRouteFade: the pick at the selected width, the rest faded. */
  | 'selected-route-fade'
  /** Drawn over the faded lines, so it shows only the selection (selectionFadeOverlayOpacity) or hides while one is open. */
  | 'selection-only'
  /** Draws the selected route itself (or the hovered part of it). */
  | 'the-selection'
  /** An invisible click target. */
  | 'click-target'
  /** Not a route line (zone outlines, the debug panel's highlight). */
  | 'not-a-route-line';

/**
 * Every line layer the map draws (mapLayers.addMapLayers) and how it fades behind a selected route. A new line layer
 * fails routeLineFadeGuard.test.ts until it is listed here; a 'selected-route-fade' layer must be painted from
 * selectedRouteFade (setRouteLayerFade, liveContextPaint, researchOverlayPaint or History's own-shape fade).
 */
export const ROUTE_LINE_LAYER_FADE: Record<string, RouteLineFade> = {
  'overview-routes-layer': 'selected-route-fade',
  'routes-layer': 'selected-route-fade',
  'local-routes-layer': 'selected-route-fade',
  'live-context-overview-layer': 'selected-route-fade',
  'live-context-routes-layer': 'selected-route-fade',
  'live-context-local-layer': 'selected-route-fade',
  'night-service-routes-layer': 'selected-route-fade',
  'frequent-service-routes-layer': 'selected-route-fade',
  'history-routes-layer': 'selected-route-fade',
  'route-segments-layer': 'selection-only',
  'frequency-qualifying-segments-layer': 'selection-only',
  'selected-route-layer': 'the-selection',
  'selected-local-route-layer': 'the-selection',
  'selected-route-segments-layer': 'the-selection',
  'shared-hover-segments-layer': 'the-selection',
  'overview-routes-hit-layer': 'click-target',
  'routes-hit-layer': 'click-target',
  'local-routes-hit-layer': 'click-target',
  'night-service-routes-hit-layer': 'click-target',
  'frequent-service-routes-hit-layer': 'click-target',
  'frequency-qualifying-segments-hit-layer': 'click-target',
  'route-segments-hit-layer': 'click-target',
  'on-demand-service-area-line': 'not-a-route-line',
  'debug-highlight-layer': 'not-a-route-line',
  // CIV-4269: hidden while a route is picked (useRouteStyling), so only the selection stands out.
  [PART_PERIOD_ROUTES_LAYER]: 'selection-only',
};
