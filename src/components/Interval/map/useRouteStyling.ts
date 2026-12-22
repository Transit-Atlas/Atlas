import { routeNumberSpellings, searchFold } from '../../../../shared/searchFold';
import { useEffect } from 'react';
import * as maplibregl from 'maplibre-gl';
import { getNightServiceColor, buildDefaultRouteLineOpacityExpression, buildZoomHeadwayGateExpression, type ColorVisionMode } from '../../../../shared/colors';
import type { Agency } from '../../../App';
import type { TimePeriod, HoveredBranch } from '../../../hooks/useIntervalStats';
import { historyOverlaySlugs, type HistoryMapOverlay } from '../../../context/HistoryMapOverlay';
import { LIVE_ANALYSE_ALL_ROUTES } from '../../../../shared/rules/live';
import { routeKeyMatchExpression, tileDrawGateHeadwayExpr, tileEffectiveHeadwayExpr } from '../../../../shared/tileFilterExprs';
import { buildFocusCase, hoveredRowOverlayOpacity, selectionFadeOverlayOpacity } from '../../../utils/routeFocus';
import { LIVE_CONTEXT_LAYER_IDS } from './mapLayers';
import { selectedRouteFadeMatch, studioAgencyFocus } from './selectedRouteFadeMatch';
import type { computeFrequencySegmentOverlay, SharedStretchRouteKey } from '../../../../shared/frequencySegments';
import { buildPartialMatchFilterExpression, broadenFilterForPartialMatches, selectedStretchFilter } from '../../../../shared/frequencySegmentFilters';
import { buildRouteSortKeyExpression } from '../../../utils/routeSort';
import type { OnDemandFocusTarget } from './onDemandFocus';
import { FEATURES } from '../../../../shared/config';
import { concatFilters, buildServingStopMatchExpression, buildEffectiveHeadwayColorExpression, buildLiveGapColourExpression, buildLiveGapRankExpression, buildFriendlyRouteWidthExpression, ROUTE_LINE_WIDTH_BY_ZOOM, SELECTED_ROUTE_WIDTH_BY_ZOOM, selectedRouteFade, setRouteLayerFade, liveContextPaint, hoveredBranchWidth, hoveredCoreRowWidth, stopServingWidth, agencyFocusWidth, setRouteLayerPaint, resetRoutesLayerDefaultPaint, frequentServiceColorExpression, researchOverlayPaint, RESEARCH_OVERLAY_LAYERS, PART_PERIOD_ROUTES_LAYER, NOT_MEASURED_LINE_COLOUR, partPeriodLine, partPeriodOpacityByZoom, withPartPeriodHits, setLineWidth, setRouteLayerWidth } from './routeStyle';
import { hoveredDirectionClause, hoveredDirectionOf, partPeriodLineFilter, type HoveredDirection } from '../../../../shared/routeTileFilter';
import { liveNetworkColours } from '../../../utils/liveFrequencyColours';
import type { NetworkGapsNow } from '../../../../shared/liveGapsNow';

import { historyTileKeyExpression, historyYearColorExpression, onTodaysLines } from '../../../../shared/historyYearMap';
import { hoveredLineMatch } from './hoveredLineMatch';
import { stopDotPaint } from './stopStyle';

/** The routes serving the selected stop, which the map keeps lit (MapCanvas passes it through). */
export interface RoutesForStop {
  slug: string;
  routeIds: Set<string>;
  stopName?: string | null;
  siblingIdsByAgency?: Record<string, Set<string>>;
}

/** Letters typed before an agency's name can match (CIV-3743: a search length). */
const MIN_NAME_QUERY_CHARS = 3;

export interface RouteStylingInput {
  agencies: Agency[];
  layers?: Record<string, GeoJSON.FeatureCollection>;
  q: string;
  period: TimePeriod;
  maxHeadway: number;
  tileFilter?: any;
  selectedRoute: string | null;
  hoveredSearchRoute: string | null;
  hoveredBranch: HoveredBranch | null;
  selectedStop: string | null;
  routesForStop?: RoutesForStop | null;
  /** The basemap theme, for the stop dots' colours (stopStyle). */
  lightMode: boolean;
  stopZoomTier: number;
  showRouteLayers: boolean;
  liveRoutesOnly: boolean;
  /** CIV-6094: the routes the open agency card's mode pill leaves (OnlyRoutes); none picked, every route. */
  onlyRoutes?: OnlyRoutes | null;
  filterToAgencies: boolean;
  agencyFilterSlugs: string[] | null;
  nightServiceView: boolean;
  frequentServiceView: boolean;
  historyOverlay: HistoryMapOverlay | null;
  /** #1744: agencies kept at full strength while every other line is dimmed, as History's open agency is (Studio with no page open). */
  focusAgencySlugs?: string[] | null;
  frequencySegmentOverlay: ReturnType<typeof computeFrequencySegmentOverlay>;
  frequencySegmentOverlayRef: React.RefObject<{ partialMatches: ReturnType<typeof computeFrequencySegmentOverlay>['partialMatches'] }>;
  colorMode: ColorVisionMode;
  colorVisionFriendly: boolean;
  onDemandFocus: OnDemandFocusTarget | null;
  /** Several routes shown as one selection (the connections bar, CIV-1353): each keeps its frequency colour and the
   * rest fade exactly as for a selected route. Takes the selected route's place while set. */
  focusRoutes?: string[] | null;
  /** CIV-6107: the gaps-now answers by agency (the vehicles overlay), the colours Live's lines take while main Live is on or
   * Studio's Live shows Frequency now; absent, the lines keep the schedule's colours. */
  liveGaps?: Record<string, NetworkGapsNow>;
}

/**
 * Route, selected-route and stop filters and paint: search, agency and Live allowlists, the
 * headway colours, and the focus treatment for a selected route, branch, stop or History route.
 */
/**
 * The routes Live draws: every route of an agency whose weekly analysis covers every route
 * (LIVE_ANALYSE_ALL_ROUTES, the TTC since CIV-5248), matched on agency alone. CIV-6170: no hand-kept route
 * list here, so the lines follow the same source as the vehicles, the gaps and the week figures.
 */
export function liveRoutesFilter(): unknown[] {
  const slugs = LIVE_ANALYSE_ALL_ROUTES.map(slug => ['==', ['get', 'agencySlug'], slug]);
  return slugs.length > 0 ? ['any', ...slugs] : ['==', ['get', 'agencySlug'], ''];
}

/** One agency's routes a picked mode pill leaves on the map, by short name; other agencies' routes are untouched. */
export interface OnlyRoutes { agencySlug: string; names: readonly string[] }

export function onlyRoutesFilter({ agencySlug, names }: OnlyRoutes): unknown[] {
  return ['any', ['!=', ['get', 'agencySlug'], agencySlug], ['in', ['get', 'routeShortName'], ['literal', [...names]]]];
}

/**
 * Layers drawn beside the route lines whose filters are not built from `routeFilter`: local (non-tile) routes and their
 * click target, the beta section colours over the lines and the frequency filter's partial pieces. In Live they keep to Live's routes like the
 * lines do (CIV-1090: other routes' sections stayed drawn), with a mode picked to its routes (CIV-6094), and else they carry no filter. Layer filters, so
 * switching modes never rebuilds their data.
 */
export const LIVE_ONLY_FILTERED_LAYERS = [
  'local-routes-layer',
  'local-routes-hit-layer',
  'route-segments-layer',
  'route-segments-hit-layer',
  'frequency-qualifying-segments-layer',
  'frequency-qualifying-segments-hit-layer',
] as const;

/**
 * History's year view (#1028 batch A), for every layer that draws today's lines: the open agency's lines that year
 * (agencyMatch), and the clause keeping only that year's routes with no shape of their own (those draw on
 * history-routes-layer), on that day's line. CIV-6395 (#1942): the tile lines and the local (non-tile) lines both read
 * it, or an agency whose routes load locally drew all of today's lines over the past year.
 */
export function historyYearLines(historyOverlay: HistoryMapOverlay | null | undefined): { agencyMatch: any; yearClause: any; keep: any } | null {
  if (!historyOverlay?.slug || !historyOverlay.yearRoutes) return null;
  const agencyMatch = ['in', ['get', 'agencySlug'], ['literal', historyOverlaySlugs(historyOverlay)]];
  const names = onTodaysLines(historyOverlay.yearRoutes).map(r => r.routeShortName);
  // That day's line only, by the map's own day clause (buildRouteTileFilter); without it every day's copy drew.
  const yearClause = ['all', agencyMatch, ['==', ['get', 'day'], historyOverlay.day ?? 'Weekday'], ['in', historyTileKeyExpression(), ['literal', names]]];
  // CIV-6405: what a layer keeps. In a past year only that year's lines: every other agency's are today's (LA Metro's drew
  // across Big Blue Bus 2013), so they go. In the latest year the other agencies' lines stay, as today's map has them.
  const keep = historyOverlay.pastYear ? yearClause : ['any', ['!', agencyMatch], yearClause];
  return { agencyMatch, yearClause, keep };
}

const SECTION_COLOUR_LAYERS: ReadonlySet<string> = new Set(['route-segments-layer', 'route-segments-hit-layer']);

/** Per map, the layers applyLiveOnlyFilters has filtered, so leaving Live clears only those and never another filter. */
const liveFilteredLayers = new WeakMap<object, Set<string>>();

export function applyLiveOnlyFilters(map: Pick<maplibregl.Map, 'getLayer' | 'setFilter'>, liveRoutesOnly: boolean, onlyRoutes?: OnlyRoutes | null, historyOverlay?: HistoryMapOverlay | null, hoveredDirection?: HoveredDirection | null): void {
  const only = onlyRoutes ? onlyRoutesFilter(onlyRoutes) : null;
  const year = historyYearLines(historyOverlay);
  const parts = [liveRoutesOnly ? liveRoutesFilter() : null, only, year?.keep ?? null].filter(Boolean);
  const filtered = liveFilteredLayers.get(map) ?? new Set<string>();
  for (const id of LIVE_ONLY_FILTERED_LAYERS) {
    if (!map.getLayer(id)) continue;
    // CIV-6749: with a card row hovered, the section colours keep to the directions its lines are drawn in.
    const own = hoveredDirection && SECTION_COLOUR_LAYERS.has(id) ? [...parts, hoveredDirectionClause(hoveredDirection)] : parts;
    const filter = own.length > 1 ? ['all', ...own] : own[0] ?? null;
    if (filter) {
      map.setFilter(id, filter as maplibregl.FilterSpecification);
      filtered.add(id);
    } else if (filtered.has(id)) {
      map.setFilter(id, null);
      filtered.delete(id);
    }
  }
  liveFilteredLayers.set(map, filtered);
}

/** Lines faded behind a focused route, agency or stop. */
const DIM_OPACITY = 0.18;

/** The selected route drawn again above every line (selected-route-layer, #1064). */
const SELECTED_ROUTE_LAYERS = ['selected-route-layer', 'selected-local-route-layer', 'selected-route-segments-layer', 'selected-route-stretch-layer'];

type RouteLayerPresence = ReturnType<typeof routeLayerPresence>;

/**
 * Which route and stop layers exist. Defensive guards: the PMTiles layers are added inside the map 'load' callback.
 * In some cases (StrictMode double-invoke, very early effect runs, or future changes) they may temporarily not exist.
 * Guard to avoid console spam.
 */
function routeLayerPresence(map: maplibregl.Map) {
  return {
    hasOverviewRoutes: !!map.getLayer('overview-routes-layer'),
    hasOverviewRoutesHit: !!map.getLayer('overview-routes-hit-layer'),
    hasRoutes: !!map.getLayer('routes-layer'),
    hasLocalRoutes: !!map.getLayer('local-routes-layer'),
    hasFrequentRoutes: !!map.getLayer('frequent-service-routes-layer'),
    hasRoutesHit: !!map.getLayer('routes-hit-layer'),
    hasStops: !!map.getLayer('stops-layer'),
  };
}

/**
 * The agency a search names, so that searching an agency actually restricts the visible routes on the map (in addition
 * to sidebar stats): by slug prefix, or by name from MIN_NAME_QUERY_CHARS letters.
 */
function matchSearchAgency(ql: string, agencies: Agency[]): string | null {
  const folded = searchFold(ql);
  if (folded && agencies && agencies.length) {
    for (const a of agencies) {
      if (searchFold(a.slug || '').startsWith(folded) || (folded.length >= MIN_NAME_QUERY_CHARS && [a.name || '', ...(a.fullNames ?? [])].some(name => searchFold(name).includes(folded)))) return a.slug;
    }
  }
  return null;
}

type RouteFilterInput = Pick<RouteStylingInput,
  'agencies' | 'tileFilter' | 'frequencySegmentOverlay' | 'showRouteLayers' | 'nightServiceView'
  | 'frequentServiceView' | 'filterToAgencies' | 'agencyFilterSlugs' | 'historyOverlay' | 'liveRoutesOnly' | 'onlyRoutes'> & { ql: string };

/**
 * The route lines' filter (search, agency allowlist, History's year view, Live's routes), and the History year view's
 * agency match the line colours reuse.
 */
function buildRouteFilter({
  ql, agencies, tileFilter, frequencySegmentOverlay, showRouteLayers, nightServiceView,
  frequentServiceView, filterToAgencies, agencyFilterSlugs, historyOverlay, liveRoutesOnly, onlyRoutes,
}: RouteFilterInput): { routeFilter: any; historyYearAgencyMatch: any } {
  const matchedAgencySlug = matchSearchAgency(ql, agencies);

  // Substring match as an unambiguous expression — legacy-style ['in', string, …]
  // makes MapLibre classify the whole combined filter as legacy syntax and reject it.
  const contains = (prop: string, text = ql): any =>
    ['>=', ['index-of', text, ['downcase', ['coalesce', ['get', prop], '']]], 0];
  const searchAnyField: any = ['any', ...routeNumberSpellings(ql).map(text => contains('routeShortName', text)), contains('routeId'), contains('agencySlug')];

  // See broadenFilterForPartialMatches' doc comment: pulls #317 partial-match routes back into
  // routes-layer's filter, which tileFilter's own headway clause otherwise excludes them from.
  const effectiveTileFilter: any = broadenFilterForPartialMatches(tileFilter, frequencySegmentOverlay.partialMatches);

  // Base filter from useIntervalStats — covers agency allowlist, day, direction, span, headway.
  // MapCanvas only adds map-state-specific clauses on top.
  let routeFilter: any = null;
  if (!showRouteLayers) {
    routeFilter = ['==', ['get', 'agencySlug'], ''];
  } else if (nightServiceView || frequentServiceView) {
    // Night Service is rendered from the loaded local GeoJSON overlay below. Keep the
    // global PMTiles route layer empty so it cannot duplicate or hide the local result.
    routeFilter = ['==', ['get', 'agencySlug'], ''];
  } else if (ql) {
    const searchClause = matchedAgencySlug
      ? ['==', ['get', 'agencySlug'], matchedAgencySlug]
      : searchAnyField;
    routeFilter = concatFilters(effectiveTileFilter, searchClause);
  } else {
    routeFilter = effectiveTileFilter;
  }

  if (filterToAgencies && (agencyFilterSlugs ?? agencies).length > 0) {
    const slugAllowlist: any = ['in', ['get', 'agencySlug'], ['literal', agencyFilterSlugs ?? agencies.map(a => a.slug)]];
    routeFilter = concatFilters(routeFilter, slugAllowlist);
  }

  // History's year view (#1028 batch A): the open agency shows exactly that year's routes that have
  // no shape of their own (those draw on history-routes-layer), whatever today's filters say;
  // other agencies keep the regular filter.
  const historyYear = historyYearLines(historyOverlay);
  const historyYearAgencyMatch: any = historyYear?.agencyMatch ?? null;
  if (historyYear) routeFilter = historyOverlay?.pastYear ? historyYear.yearClause : ['any', concatFilters(routeFilter, ['!', historyYear.agencyMatch]) ?? true, historyYear.yearClause];

  // Live draws only the routes with Live route data; vehicles of other routes still show as dots.
  if (liveRoutesOnly) routeFilter = concatFilters(routeFilter, liveRoutesFilter());
  if (onlyRoutes) routeFilter = concatFilters(routeFilter, onlyRoutesFilter(onlyRoutes));
  return { routeFilter, historyYearAgencyMatch };
}

/** The selected route's line and section pieces, within the map's route filter. */
export function applySelectedRouteFilters(
  map: Pick<maplibregl.Map, 'getLayer' | 'setFilter'>, routeFilter: any, selectedRoute: string | null, liveRoutesOnly: boolean, hoveredDirection: HoveredDirection | null,
  stretchKeys: readonly SharedStretchRouteKey[],
) {
  const selectedRouteFilter = selectedRoute
    ? concatFilters(routeFilter, routeKeyMatchExpression(selectedRoute))
    : ['==', ['get', 'routeId'], ''];
  if (map.getLayer('selected-route-layer')) map.setFilter('selected-route-layer', selectedRouteFilter as any);
  if (map.getLayer('selected-local-route-layer')) map.setFilter('selected-local-route-layer', selectedRouteFilter as any);
  // CIV-6767: a route that passes only on its shared stretch has no line of its own in routeFilter; it draws the stretch.
  // CIV-6779: with a card row hovered, in that row's direction only, as its lines are.
  if (map.getLayer('selected-route-stretch-layer')) {
    const stretch = selectedStretchFilter(stretchKeys, selectedRoute);
    map.setFilter('selected-route-stretch-layer', hoveredDirection ? concatFilters(stretch, hoveredDirectionClause(hoveredDirection)) : stretch);
  }
  if (map.getLayer('selected-route-segments-layer')) {
    // #1504: the selected route's section pieces obey the map's filters like its line does (selectedRouteFilter). The
    // pieces carry none of the tile fields routeFilter reads, so its frequency, day and limited-service clauses are
    // applied where the pieces are cut, from the map-filtered lines (sectionColourFeatures); Live's allowlist is
    // added here, and so is a hovered card row's direction (CIV-6749).
    const pickedPieces = selectedRoute ? routeKeyMatchExpression(selectedRoute) : ['==', ['get', 'routeId'], ''];
    const selectedPieces = hoveredDirection ? concatFilters(pickedPieces, hoveredDirectionClause(hoveredDirection)) : pickedPieces;
    map.setFilter('selected-route-segments-layer', (liveRoutesOnly ? concatFilters(selectedPieces, liveRoutesFilter()) : selectedPieces) as any);
  }
}

/** The section colours over the lines: faded behind a picked route or outside Studio's agency focus. */
function applyRouteSegmentsPaint(
  map: maplibregl.Map, fadeMatch: any, focusAgencySlugs: string[] | null | undefined, historyOverlay: HistoryMapOverlay | null,
) {
  if (map.getLayer('route-segments-layer')) {
    // With a route picked the other lines' pieces step back like their base lines do (History's route too, CIV-3824).
    // #1744: Studio's agency focus dims the other agencies' pieces as it dims their lines.
    // (zoom must stay the top-level interpolate's input, so the agency case sits inside each stop.)
    const inFocus = focusAgencySlugs?.length && !historyOverlay ? ['in', ['get', 'agencySlug'], ['literal', focusAgencySlugs]] : null;
    const segmentStop = (o: number) => (inFocus ? ['case', inFocus, o, 0.18] : o);
    map.setPaintProperty('route-segments-layer', 'line-opacity', (fadeMatch
      ? selectionFadeOverlayOpacity(fadeMatch)
      : ['interpolate', ['linear'], ['zoom'], 8, segmentStop(0.7), 11, segmentStop(0.8), 14, segmentStop(0.9)]) as any);
    // Stop focus narrows it below (CIV-1058); every other state draws the layer's own width.
    setLineWidth(map, 'route-segments-layer', ROUTE_LINE_WIDTH_BY_ZOOM);
  }
}

/**
 * Live's thin context lines step back behind a picked route like every other line. CIV-2191: they take the main
 * map's frequency colours for the map's period, as its own lines do (local shapes carry theirs as localHeadwayColor).
 * CIV-6107: while Live is on (or Studio's Live shows Frequency now) they take the live gaps' colours instead, grey with no
 * reading, never the schedule's. Each direction has its own line here, so the measured one draws on top (`rank`): a direction
 * with no reading once painted its grey over the other's colour. The picked route takes one colour, its list dot's (`selected`).
 */
function applyLiveContextPaint(map: maplibregl.Map, period: TimePeriod, colorMode: ColorVisionMode, darkMap: boolean, selectedRoute: string | null, live?: { network: unknown; selected: unknown; rank: unknown }) {
  const liveColour = live && (selectedRoute ? ['case', routeKeyMatchExpression(selectedRoute), live.selected, live.network] : live.network);
  for (const id of LIVE_CONTEXT_LAYER_IDS) {
    if (!map.getLayer(id)) continue;
    map.setLayoutProperty(id, 'line-sort-key', live?.rank as any);
    map.setPaintProperty(id, 'line-color', (liveColour ?? (id === LIVE_CONTEXT_LAYER_IDS[2] ? ['get', 'localHeadwayColor'] : buildEffectiveHeadwayColorExpression(period, colorMode, darkMap))) as any);
    // CIV-3814: the shared fade, opacity and width (CIV-3837: selectedRouteFade, through liveContextPaint).
    const liveContext = liveContextPaint(selectedRoute);
    map.setPaintProperty(id, 'line-opacity', liveContext.opacity as any);
    setLineWidth(map, id, liveContext.width);
  }
}

interface RouteLayerFilterInput {
  routeFilter: any;
  lightMode: boolean;
  period: TimePeriod;
  maxHeadway: number;
  fadeMatch: any;
  liveRoutesOnly: boolean;
  onlyRoutes?: OnlyRoutes | null;
  hoveredDirection: HoveredDirection | null;
  headwayExpr: any;
  gateHeadwayExpr: any;
  nightServiceView: boolean;
  frequentServiceView: boolean;
  /** CIV-6107: the live gaps' draw-order ranks while Live is on, in the scheduled headway sort's place. */
  liveRankExpr?: unknown;
  /** CIV-6395: History's year, which the local lines follow as the tile lines do. */
  historyOverlay?: HistoryMapOverlay | null;
}

/** The route lines' filters and draw order, the part-period lines and the click targets. */
function applyRouteLayerFilters(map: maplibregl.Map, has: RouteLayerPresence, {
  routeFilter, lightMode, period, maxHeadway, fadeMatch, liveRoutesOnly, headwayExpr, gateHeadwayExpr, nightServiceView, frequentServiceView, liveRankExpr, onlyRoutes, historyOverlay, hoveredDirection,
}: RouteLayerFilterInput) {
  if (has.hasOverviewRoutes) map.setFilter('overview-routes-layer', routeFilter as any);
  if (has.hasRoutes) map.setFilter('routes-layer', routeFilter as any);
  // CIV-4269: the faded part-period lines, from the same route filter; hidden while a route is picked so only it stands out.
  if (map.getLayer(PART_PERIOD_ROUTES_LAYER)) {
    map.setFilter(PART_PERIOD_ROUTES_LAYER, partPeriodLineFilter(period, routeFilter, maxHeadway) as any);
    // CIV-4910: the line's colour and strength follow the theme (partPeriodLine).
    map.setPaintProperty(PART_PERIOD_ROUTES_LAYER, 'line-color', partPeriodLine(lightMode).colour);
    map.setPaintProperty(PART_PERIOD_ROUTES_LAYER, 'line-opacity', (fadeMatch ? 0 : partPeriodOpacityByZoom(lightMode)) as any);
  }
  // Local (non-tile) routes: Live's route allowlist as a layer filter, so switching modes never
  // rebuilds the local route data.
  applyLiveOnlyFilters(map, liveRoutesOnly, onlyRoutes, historyOverlay, hoveredDirection);
  const routeSortKey = liveRankExpr ?? buildRouteSortKeyExpression(headwayExpr);
  if (has.hasOverviewRoutes) map.setLayoutProperty('overview-routes-layer', 'line-sort-key', routeSortKey as any);
  if (has.hasRoutes) map.setLayoutProperty('routes-layer', 'line-sort-key', routeSortKey as any);
  if (has.hasLocalRoutes) map.setLayoutProperty('local-routes-layer', 'line-sort-key', routeSortKey as any);
  if (has.hasOverviewRoutesHit || has.hasRoutesHit) {
    // Keep the transparent hit target in sync with the route line's zoom/headway
    // visibility gate. Without this, a route with no service in the active period
    // has an invisible but clickable 18px-wide hitbox (e.g. GO 37 at midday).
    const gated = concatFilters(routeFilter, buildZoomHeadwayGateExpression(gateHeadwayExpr));
    const hitRouteFilter = nightServiceView || frequentServiceView ? routeFilter
      : FEATURES.partPeriodLines ? withPartPeriodHits(gated, period, routeFilter, maxHeadway, !!fadeMatch) : gated;
    if (has.hasOverviewRoutesHit) map.setFilter('overview-routes-hit-layer', hitRouteFilter as any);
    if (has.hasRoutesHit) map.setFilter('routes-hit-layer', hitRouteFilter as any);
  }
}

/** The route lines' colour: night service, frequent service, or headway tier; History's year view recolours its agency. */
function buildLineColorExpr(
  nightServiceView: boolean, frequentServiceView: boolean, period: TimePeriod, colorMode: ColorVisionMode,
  historyYearAgencyMatch: any, historyOverlay: HistoryMapOverlay | null, darkMap = false,
): any {
  let lineColorExpr: any;
  if (nightServiceView) {
    lineColorExpr = getNightServiceColor(colorMode);
  } else if (frequentServiceView) {
    // The frequent bands' own colours (with the colour-vision variant), as the overlay draws them.
    lineColorExpr = frequentServiceColorExpression(colorMode);
  } else {
    // CIV-6343: the dark map's lighter Infrequent.
    lineColorExpr = buildEffectiveHeadwayColorExpression(period, colorMode, darkMap);
  }
  // History's year view: the open agency's lines take that year's colours.
  if (historyYearAgencyMatch) {
    lineColorExpr = ['case', historyYearAgencyMatch, historyYearColorExpression(historyOverlay!.yearRoutes!, lineColorExpr), lineColorExpr];
  }
  return lineColorExpr;
}

/**
 * The route lines', selected route's and frequent-service overlay's colours. CIV-6107: while Live is on the
 * local layers take the live gaps' colours too (the network's, and the picked route's slower direction on the
 * selected layers: its list dot's figure); with Live off they go back to their own scheduled colour property.
 */
function applyRouteColors(map: maplibregl.Map, has: RouteLayerPresence, lineColorExpr: any, frequentServiceView: boolean, colorMode: ColorVisionMode, liveColours?: { network: any; selected: any }) {
  if (has.hasOverviewRoutes) map.setPaintProperty('overview-routes-layer', 'line-color', lineColorExpr);
  if (has.hasRoutes) map.setPaintProperty('routes-layer', 'line-color', lineColorExpr);
  if (map.getLayer('selected-route-layer')) {
    map.setPaintProperty('selected-route-layer', 'line-color', liveColours ? liveColours.selected : lineColorExpr);
    setLineWidth(map, 'selected-route-layer', SELECTED_ROUTE_WIDTH_BY_ZOOM);
  }
  if (map.getLayer('local-routes-layer')) map.setPaintProperty('local-routes-layer', 'line-color', (liveColours ? liveColours.network : ['get', 'localHeadwayColor']) as any);
  if (map.getLayer('selected-local-route-layer')) map.setPaintProperty('selected-local-route-layer', 'line-color', (liveColours ? liveColours.selected : ['get', 'localHeadwayColor']) as any);
  if (frequentServiceView && map.getLayer('frequent-service-routes-layer')) {
    map.setPaintProperty('frequent-service-routes-layer', 'line-color', frequentServiceColorExpression(colorMode) as any);
  }
}

function setSelectedRouteOpacity(map: maplibregl.Map, value: unknown) {
  for (const id of SELECTED_ROUTE_LAYERS) if (map.getLayer(id)) map.setPaintProperty(id, 'line-opacity', value as any);
}

type FadeState = Parameters<typeof selectedRouteFadeMatch>[0];

type RoutePaintInput = Pick<RouteStylingInput,
  'historyOverlay' | 'focusAgencySlugs' | 'focusRoutes' | 'selectedRoute' | 'hoveredSearchRoute' | 'onDemandFocus'
  | 'hoveredBranch' | 'selectedStop' | 'routesForStop' | 'colorMode' | 'colorVisionFriendly' | 'frequencySegmentOverlay'> & {
  stopLayers: Record<string, GeoJSON.FeatureCollection> | undefined;
  fadeState: FadeState;
  fadeMatch: any;
  headwayExpr: any;
  gateHeadwayExpr: any;
};

/**
 * Opacity and width by route state (focused vs dimmed). When a route is selected we keep other lines visible and
 * clickable (hit layer still covers them) so the network context stays readable and you can click another line to
 * switch — not a near-invisible ghost layer.
 */
function applyRoutePaint(map: maplibregl.Map, has: RouteLayerPresence, input: RoutePaintInput) {
  const {
    historyOverlay, focusAgencySlugs, focusRoutes, selectedRoute, hoveredSearchRoute, onDemandFocus, hoveredBranch,
    selectedStop, routesForStop, colorMode, fadeState, fadeMatch, gateHeadwayExpr,
  } = input;
  // The selected route is drawn again above every line (selected-route-layer), so a hovered branch
  // row also dims that layer's other branches (below); every other state draws it at full strength (#1064).
  // CIV-6749: its section colours (beta) dim with it, or another branch's sections stayed bright over its faded line.
  setSelectedRouteOpacity(map, 1);
  // The focused route's width and opacity and the faded lines': one rule for a picked route,
  // a search hover and History's route (CIV-1117), routeStyle's selectedRouteFade (CIV-3837).
  const headway = { expr: gateHeadwayExpr, mode: colorMode };
  if (historyOverlay?.routeShortName) {
    // History uses its own route selection state; its route gets the Frequency map's fade.
    setRouteLayerFade(map, fadeMatch, headway);
    if (map.getLayer('history-routes-layer')) {
      // The routes drawn on their own shape carry no frequency to hide by, so they keep the flat fade, at the same widths.
      const ownShapeMatch = ['==', ['get', 'routeShortName'], historyOverlay.routeShortName];
      const ownShapeFade = selectedRouteFade(ownShapeMatch);
      map.setPaintProperty('history-routes-layer', 'line-opacity', ownShapeFade.opacity as any);
      setLineWidth(map, 'history-routes-layer', ownShapeFade.width);
    }
  } else if (historyOverlay?.slug || studioAgencyFocus(fadeState)) {
    // History agency selection keeps the whole agency visible while dimming
    // the surrounding network, matching route-level focus without hiding context. Studio with no page open does the
    // same for its remembered agency (#1744).
    const historyAgencyMatch: any = ['in', ['get', 'agencySlug'], ['literal', historyOverlay?.slug ? historyOverlaySlugs(historyOverlay) : focusAgencySlugs!]];
    setRouteLayerPaint(map, 'line-opacity', buildFocusCase(historyAgencyMatch, 1.0, DIM_OPACITY) as any);
    // The agency's lines at the regular route widths, the rest dimmed.
    setRouteLayerWidth(map, agencyFocusWidth(historyAgencyMatch));
    if (map.getLayer('history-routes-layer')) {
      map.setPaintProperty('history-routes-layer', 'line-opacity', 1);
      setLineWidth(map, 'history-routes-layer', ROUTE_LINE_WIDTH_BY_ZOOM);
    }
  } else if (focusRoutes?.length) {
    // The selected route's own fade (below), for the set of routes at once.
    setRouteLayerFade(map, fadeMatch, headway);
  } else if (selectedRoute) {
    const selKey = selectedRoute;
    const routeMatch: any = routeKeyMatchExpression(selKey);
    if (hoveredBranch?.isCore) {
      // The clipped shared-hover-segments overlay is the only bright geometry for a
      // combined-row hover. Never brighten the full route as a proxy for the shared section.
      setRouteLayerPaint(map, 'line-opacity', [
        'case', routeMatch, 0.4, DIM_OPACITY,
      ]);
      setRouteLayerWidth(map, hoveredCoreRowWidth(routeMatch));
    } else if (hoveredBranch) {
      // #1064, CIV-5558, CIV-5564: the hovered row's own line, or the line its trips ride (hoveredLineMatch).
      const branchMatch: any = ['all', routeMatch, ...hoveredLineMatch(hoveredBranch)];
      setRouteLayerPaint(map, 'line-opacity', [
        'case', branchMatch, 1.0, routeMatch, 0.4, DIM_OPACITY,
      ]);
      if (map.getLayer('route-segments-layer')) map.setPaintProperty('route-segments-layer', 'line-opacity', hoveredRowOverlayOpacity(branchMatch, routeMatch) as any);
      setRouteLayerWidth(map, hoveredBranchWidth(branchMatch, routeMatch));
      setSelectedRouteOpacity(map, ['case', branchMatch, 1, 0.25]);
    } else {
      // Same fade as History's route and search hover: the selected route stands out
      // and the rest of the network stays faintly visible and clickable.
      setRouteLayerFade(map, fadeMatch, headway);
    }
  } else if (hoveredSearchRoute || onDemandFocus) {
    // Hovering a search result spotlights that route and fades the rest. A selected
    // on-demand zone/service matches no fixed route, so the same fade dims every route.
    setRouteLayerFade(map, fadeMatch, headway);
  } else if (selectedStop && routesForStop?.siblingIdsByAgency) {
    applyStopFocusPaint(map, input.stopLayers, routesForStop.siblingIdsByAgency, hoveredBranch);
  } else {
    applyDefaultRoutePaint(map, has, input);
  }
}

/** A selected stop: its serving routes stand out (a hovered destination row more so), the rest dim. */
function applyStopFocusPaint(
  map: maplibregl.Map, stopLayers: Record<string, GeoJSON.FeatureCollection> | undefined,
  siblingIdsByAgency: Record<string, Set<string>>, hoveredBranch: HoveredBranch | null,
) {
  const servingMatch = buildServingStopMatchExpression(stopLayers, siblingIdsByAgency);
  let stopFocusOpacity: any;
  let stopFocusWidth: any;
  if (hoveredBranch?.routeKey) {
    // A stop card destination row is hovered (CIV-918): that route and direction stand out, the stop's
    // other routes fade, and the rest stays dim, as on the route card. Its route line or a Nearby routes
    // row: the whole route (CIV-1053).
    const branchMatch: any = ['all',
      routeKeyMatchExpression(hoveredBranch.routeKey),
      ...(hoveredBranch.directionId != null ? [['==', ['get', 'directionId'], hoveredBranch.directionId]] : []),
      ...(hoveredBranch.headsign ? [['==', ['get', 'headsign'], hoveredBranch.headsign]] : []),
    ];
    stopFocusOpacity = ['case', branchMatch, 1.0, servingMatch, 0.4, DIM_OPACITY];
    setRouteLayerPaint(map, 'line-opacity', stopFocusOpacity);
    stopFocusWidth = hoveredBranchWidth(branchMatch, servingMatch);
    setRouteLayerWidth(map, stopFocusWidth);
  } else {
    stopFocusOpacity = ['case', servingMatch, 1.0, DIM_OPACITY];
    setRouteLayerPaint(map, 'line-opacity', stopFocusOpacity);
    stopFocusWidth = stopServingWidth(servingMatch);
    setRouteLayerWidth(map, stopFocusWidth);
  }
  // The section colours (beta) fade with the route lines they sit on (CIV-1058).
  if (map.getLayer('route-segments-layer')) {
    map.setPaintProperty('route-segments-layer', 'line-opacity', stopFocusOpacity);
    setLineWidth(map, 'route-segments-layer', stopFocusWidth);
  }
}

/** Nothing focused: the regular widths and the zoom-gated opacity, partial-match routes dimmed (#317). */
function applyDefaultRoutePaint(
  map: maplibregl.Map, has: RouteLayerPresence,
  { colorVisionFriendly, headwayExpr, gateHeadwayExpr, frequencySegmentOverlay }: RoutePaintInput,
) {
  setRouteLayerWidth(map, colorVisionFriendly
    ? buildFriendlyRouteWidthExpression(headwayExpr)
    : ROUTE_LINE_WIDTH_BY_ZOOM);
  // Dim routes that only pass the active frequency filter because part of their stops
  // qualify (#317) -- the bright frequency-qualifying-segments-layer overlay above draws
  // the real qualifying stretch on top, so the full-length base line reads as background
  // context, not a (wrong) claim that the whole route runs at that frequency. Scoped to
  // this default state only: a selected/hovered/stop-focused route already gets its own
  // full-geometry-at-full-opacity treatment above by design (a selected route is drawn only
  // when it passes the map's filters, #1504), so this doesn't need to layer on top of those too.
  if (frequencySegmentOverlay.partialMatches.length > 0) {
    const partialMatch = buildPartialMatchFilterExpression(frequencySegmentOverlay.partialMatches);
    if (has.hasRoutes) {
      map.setPaintProperty('routes-layer', 'line-opacity', buildDefaultRouteLineOpacityExpression(gateHeadwayExpr, partialMatch) as any);
    }
    if (has.hasOverviewRoutes) {
      map.setPaintProperty('overview-routes-layer', 'line-opacity', buildDefaultRouteLineOpacityExpression(gateHeadwayExpr, partialMatch) as any);
    }
    if (has.hasLocalRoutes) map.setPaintProperty('local-routes-layer', 'line-opacity', 0.9);
  } else {
    if (has.hasRoutes) map.setPaintProperty('routes-layer', 'line-opacity', buildDefaultRouteLineOpacityExpression(gateHeadwayExpr) as any);
    if (has.hasOverviewRoutes) map.setPaintProperty('overview-routes-layer', 'line-opacity', buildDefaultRouteLineOpacityExpression(gateHeadwayExpr) as any);
    if (has.hasLocalRoutes) map.setPaintProperty('local-routes-layer', 'line-opacity', 0.9);
  }
}

/**
 * Night and Frequent Service draw their own overlay layers: fade the other lines behind a route
 * selected in that view with the shared focus paint, else back to the layer's own paint.
 */
function applyResearchOverlayPaint(map: maplibregl.Map, nightServiceView: boolean, frequentServiceView: boolean, selectedRoute: string | null) {
  for (const overlay of RESEARCH_OVERLAY_LAYERS) {
    if (!map.getLayer(overlay.id)) continue;
    const viewOn = overlay.view === 'night' ? nightServiceView : frequentServiceView;
    const paint = researchOverlayPaint(overlay.width, viewOn ? selectedRoute : null);
    map.setPaintProperty(overlay.id, 'line-opacity', paint.opacity as any);
    setLineWidth(map, overlay.id, paint.width);
  }
}

/**
 * The bright qualifying-segment overlay only makes sense alongside the dimmed-base-route
 * treatment above (default state, nothing else focused) -- otherwise it would draw a bright
 * "this part qualifies" line over routes a selection/hover/stop-focus state has already
 * dimmed for an unrelated reason, or fight a route's own full-opacity focused treatment.
 */
function isDefaultRouteFocusState({
  historyOverlay, focusAgencySlugs, selectedRoute, hoveredSearchRoute, onDemandFocus, nightServiceView,
  frequentServiceView, liveRoutesOnly, selectedStop, routesForStop,
}: Pick<RouteStylingInput, 'historyOverlay' | 'focusAgencySlugs' | 'selectedRoute' | 'hoveredSearchRoute' | 'onDemandFocus'
  | 'nightServiceView' | 'frequentServiceView' | 'liveRoutesOnly' | 'selectedStop' | 'routesForStop'>): boolean {
  return !historyOverlay
    && !focusAgencySlugs?.length
    && !selectedRoute
    && !hoveredSearchRoute
    && !onDemandFocus
    && !nightServiceView
    && !frequentServiceView
    // Live draws only its own routes. The overlay is hidden, not recomputed, so leaving Live
    // doesn't redo it inside the route change (that left Live on screen with the URL at "/").
    && !liveRoutesOnly
    && !(selectedStop && routesForStop?.siblingIdsByAgency);
}

/** Stops visibility: hubs, consolidated or every stop by zoom tier, plus the selected stop's siblings. */
export function applyStopVisibility(
  map: maplibregl.Map, hasStops: boolean,
  { showRouteLayers, stopZoomTier, selectedStop, routesForStop, lightMode }: Pick<RouteStylingInput, 'showRouteLayers' | 'stopZoomTier' | 'selectedStop' | 'routesForStop' | 'lightMode'>,
) {
  if (hasStops) {
    // The picked stop's dot takes the accent colour: the paint case on its agencySlug::stopId key (stopStyle).
    const dot = stopDotPaint(lightMode, selectedStop);
    map.setPaintProperty('stops-layer', 'circle-color', dot['circle-color'] as any);
    map.setPaintProperty('stops-layer', 'circle-stroke-color', dot['circle-stroke-color'] as any);
    if (!showRouteLayers) {
      map.setFilter('stops-layer', ['==', ['get', 'agencySlug'], ''] as any);
    } else {
      const showAllDetailed = stopZoomTier === 3;
      const showConsolidated = stopZoomTier === 2;
      // CIV-2025: at regional zoom, hubs show whatever their mode (rail stops showed there because they were rail).
      const showHubs = stopZoomTier === 1;

      const allSiblingStopIds = routesForStop?.siblingIdsByAgency
        ? Object.values(routesForStop.siblingIdsByAgency).flatMap(set => Array.from(set))
        : [];

      const baseVisibility = showAllDetailed
        ? ['all']
        : showConsolidated
          ? ['==', ['get', 'isHubRef'], true]
          : showHubs
            ? ['==', ['get', 'isHub'], true]
            : ['==', ['get', 'stopId'], ''];

      const filterExpr = (selectedStop && allSiblingStopIds.length > 0)
        ? [
            'any',
            baseVisibility,
            [
              'all',
              ['in', ['get', 'agencySlug'], ['literal', Object.keys(routesForStop?.siblingIdsByAgency || {})]],
              ['in', ['get', 'stopId'], ['literal', allSiblingStopIds]]
            ]
          ]
        : baseVisibility;

      map.setFilter('stops-layer', ['all', filterExpr] as any);
    }
  }
}

export function useRouteStyling(
  mapRef: React.RefObject<maplibregl.Map | null>,
  mapLoaded: boolean,
  {
    agencies, layers, q, period, maxHeadway, tileFilter, selectedRoute, hoveredSearchRoute, hoveredBranch,
    selectedStop, routesForStop, lightMode, stopZoomTier, showRouteLayers, liveRoutesOnly, filterToAgencies,
    agencyFilterSlugs, nightServiceView, frequentServiceView, historyOverlay, frequencySegmentOverlay,
    frequencySegmentOverlayRef, colorMode, colorVisionFriendly, onDemandFocus, focusRoutes, focusAgencySlugs, liveGaps, onlyRoutes,
  }: RouteStylingInput,
) {
  // Update Vector Tile Styling & Filters dynamically on parameters change
  // CIV-4184 (#2188): the effect reads the agency layers only for a selected stop's serving routes, so an agency finishing
  // its load (search prefetches while typing) doesn't rerun every route filter and paint call when no stop is selected.
  const stopLayers = selectedStop && routesForStop?.siblingIdsByAgency ? layers : undefined;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const has = routeLayerPresence(map);

    // Filters routes matching search / active status. Set to null to show all.
    const ql = (q || '').trim().toLowerCase();
    // Headway expression for zoom gate only (progressive reveal by zoom level).
    const headwayExpr: any = tileEffectiveHeadwayExpr(period);
    // CIV-4678: the zoom gate (opacity and click target) reads this, so a limited or irregular line the filter shows draws whole.
    const gateHeadwayExpr: any = tileDrawGateHeadwayExpr(period);
    const { routeFilter, historyYearAgencyMatch } = buildRouteFilter({
      ql, agencies, tileFilter, frequencySegmentOverlay, showRouteLayers, nightServiceView,
      frequentServiceView, filterToAgencies, agencyFilterSlugs, historyOverlay, liveRoutesOnly, onlyRoutes,
    });

    const hoveredDirection = hoveredDirectionOf(hoveredBranch, selectedRoute);
    // Live and History draw their own routes, never the frequency filter's stretches.
    applySelectedRouteFilters(map, routeFilter, selectedRoute, liveRoutesOnly, hoveredDirection, liveRoutesOnly || historyOverlay ? [] : frequencySegmentOverlay.sharedStretchRoutes);
    // CIV-3824: the lines a selected-route fade picks out (History's route, a picked route, ...), one answer for the route
    // lines and the section colours over them.
    const fadeState = { historyOverlay, focusAgencySlugs, focusRoutes, selectedRoute, hoveredSearchRoute, onDemandFocus };
    const fadeMatch: any = selectedRouteFadeMatch(fadeState);
    applyRouteSegmentsPaint(map, fadeMatch, focusAgencySlugs, historyOverlay);
    // CIV-6107: in Live every line takes the live gaps' colours (grey with no reading, never the schedule's): the
    // section colours over the lines are scheduled grades, so they stand down while Live is on and return with it off.
    const liveColours = liveRoutesOnly || liveGaps ? liveNetworkColours(liveGaps ?? {}, colorMode) : null;
    const liveLines = liveColours ? {
      network: buildLiveGapColourExpression(liveColours.directions, NOT_MEASURED_LINE_COLOUR),
      selected: buildLiveGapColourExpression(liveColours.routes, NOT_MEASURED_LINE_COLOUR),
      rank: buildLiveGapRankExpression(liveColours.directions),
    } : undefined;
    applyLiveContextPaint(map, period, colorMode, !lightMode, selectedRoute, liveLines);
    // The map's own route lines follow only in main Live; Studio draws its page's lines over them.
    const mainLive = liveRoutesOnly ? liveLines : undefined;
    for (const id of ['route-segments-layer', 'selected-route-segments-layer']) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', liveRoutesOnly ? 'none' : 'visible');
    }
    applyRouteLayerFilters(map, has, {
      routeFilter, lightMode, period, maxHeadway, fadeMatch, liveRoutesOnly, headwayExpr, gateHeadwayExpr, nightServiceView, frequentServiceView,
      liveRankExpr: mainLive?.rank, onlyRoutes, historyOverlay, hoveredDirection,
    });

    if (has.hasOverviewRoutes || has.hasRoutes || has.hasLocalRoutes || has.hasFrequentRoutes) {
      const lineColorExpr = mainLive?.network ?? buildLineColorExpr(nightServiceView, frequentServiceView, period, colorMode, historyYearAgencyMatch, historyOverlay, !lightMode);
      applyRouteColors(map, has, lineColorExpr, frequentServiceView, colorMode, mainLive);
      applyRoutePaint(map, has, {
        historyOverlay, focusAgencySlugs, focusRoutes, selectedRoute, hoveredSearchRoute, onDemandFocus, hoveredBranch,
        selectedStop, routesForStop, colorMode, colorVisionFriendly, frequencySegmentOverlay, stopLayers, fadeState,
        fadeMatch, headwayExpr, gateHeadwayExpr,
      });
      applyResearchOverlayPaint(map, nightServiceView, frequentServiceView, selectedRoute);
      const defaultFocus = isDefaultRouteFocusState({
        historyOverlay, focusAgencySlugs, selectedRoute, hoveredSearchRoute, onDemandFocus, nightServiceView,
        frequentServiceView, liveRoutesOnly, selectedStop, routesForStop,
      });
      if (map.getLayer('frequency-qualifying-segments-layer')) {
        map.setLayoutProperty('frequency-qualifying-segments-layer', 'visibility', defaultFocus ? 'visible' : 'none');
      }
    }

    applyStopVisibility(map, has.hasStops, { showRouteLayers, stopZoomTier, selectedStop, routesForStop, lightMode });
  }, [mapLoaded, q, selectedRoute, focusRoutes, hoveredSearchRoute, hoveredBranch, selectedStop, routesForStop, lightMode, maxHeadway, stopZoomTier, showRouteLayers, liveRoutesOnly, filterToAgencies, agencyFilterSlugs, agencies, tileFilter, nightServiceView, frequentServiceView, historyOverlay, stopLayers, frequencySegmentOverlay, colorMode, onDemandFocus, focusAgencySlugs, colorVisionFriendly, mapRef, period, liveGaps, onlyRoutes]);

  // Force-reset route paint when selection clears (guards against stuck highlight state).
  useEffect(() => {
    const map = mapRef.current;
    // A selected on-demand zone keeps its own route fade from the main styling effect.
    if (!map || !mapLoaded || selectedRoute || historyOverlay || onDemandFocus) return;
    resetRoutesLayerDefaultPaint(map, period, frequencySegmentOverlayRef.current.partialMatches);
    // CIV-5032: runs when a selection clears, reading the period then; a period change alone is repainted by the main effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRoute, mapLoaded, historyOverlay, onDemandFocus, mapRef, frequencySegmentOverlayRef]);
}
