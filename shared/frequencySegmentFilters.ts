import type { AgencyLayers, ShapeProperties, TimePeriod } from './cardTypes';
import type { FrequencySegmentRouteKey, SharedStretchRouteKey } from './frequencySegments';
import { isHiddenByIrregularFilter } from './irregularRoutes';
import { routeGroupKey } from './routeGroupKey';
import { splitRouteKey } from './routeKey';
import { cardIrregularLines } from './routeListRange';

/**
 * The selected route's shared-stretch-only features (#850): it fails the frequency filter, so its own line is off the map
 * and only its CIV-82 shared stretch is drawn. Selected, it still draws that stretch and nothing more (CIV-6767): branches
 * stay hidden (CIV-6137), as a selected route obeys the map's filters (#1504).
 */
function selectedSharedStretchRoutes(
  keys: readonly SharedStretchRouteKey[],
  selectedRoute: string | null | undefined,
): FrequencySegmentRouteKey[] {
  if (!selectedRoute || keys.length === 0) return [];
  const { agencySlug, routeId, routeBranch } = splitRouteKey(selectedRoute);
  return keys.filter(k => k.agencySlug === agencySlug
    && k.routeId === routeId
    && (routeBranch === undefined || (k.routeBranch ?? '') === routeBranch));
}

/** The picked route's passing stretches among the frequency-qualifying-segments pieces, where they are all it draws (CIV-6767). */
export function selectedStretchFilter(keys: readonly SharedStretchRouteKey[], selectedRoute: string | null | undefined): any {
  const own = selectedSharedStretchRoutes(keys, selectedRoute);
  return own.length > 0 ? buildPartialMatchFilterExpression(own) : ['==', ['get', 'routeId'], ''];
}

/** MapLibre filter expression matching exactly the partial-match route features (direction + headsign + day scoped). */
export function buildPartialMatchFilterExpression(keys: FrequencySegmentRouteKey[]): any {
  if (keys.length === 0) return false;
  return ['any', ...keys.map(k => ['all',
    ['==', ['get', 'agencySlug'], k.agencySlug],
    ['==', ['get', 'routeId'], k.routeId],
    ['==', ['get', 'directionId'], k.directionId],
    ['==', ['coalesce', ['get', 'headsign'], ''], k.headsign ?? ''],
    ['==', ['coalesce', ['get', 'day'], ''], k.day ?? ''],
  ])];
}

/**
 * routes-layer's own tileFilter excludes a route whose worst-direction headway fails the active
 * frequency filter -- by design (#314/#315), same reasoning as passesRouteFilter/filteredLayers.
 * Partial matches are now limited to routes that already pass that route-level check, so pull
 * those specific features back into the layer's filter only to keep their dimmed remainder
 * available, or the
 * "dimmed remainder" line-opacity case expression has nothing to apply to (the feature was never
 * in the layer to begin with) and hovering/selecting one -- which needs the base feature present
 * to highlight -- shows nothing instead of the expected full-route highlight.
 */
export function broadenFilterForPartialMatches(baseFilter: any, partialMatches: FrequencySegmentRouteKey[]): any {
  if (partialMatches.length === 0) return baseFilter;
  return ['any', baseFilter, buildPartialMatchFilterExpression(partialMatches)];
}

/**
 * CIV-2925 (Ryan, 2026-11-24, "1"): with "hide irregular routes" on, the lines whose card reads "Irregular" in the period
 * (cardIrregularLines, the card's own model) leave the map, the route count and the lists too, so all of them and the card
 * read one value. Lines the irregular setting already hides are left to it. Each line maps to its agency's slug.
 */
export function cardIrregularFeatures(layers: AgencyLayers, period: TimePeriod): Map<ShapeProperties, string> {
  const out = new Map<ShapeProperties, string>();
  if (period === 'all') return out;
  for (const [slug, fc] of Object.entries(layers)) {
    for (const [p, lineSlug] of agencyCardIrregularLines(slug, fc, period)) out.set(p, lineSlug);
  }
  return out;
}

/**
 * CIV-4193: one agency's card-irregular lines per period, kept per agency collection (a collection never changes once loaded),
 * so an agency joining the map, or a second reader (the map and the counts), doesn't rebuild every agency's card model.
 */
const agencyIrregularCache = new WeakMap<GeoJSON.FeatureCollection, Map<string, Map<ShapeProperties, string>>>();

function agencyCardIrregularLines(slug: string, fc: GeoJSON.FeatureCollection, period: TimePeriod): Map<ShapeProperties, string> {
  let byPeriod = agencyIrregularCache.get(fc);
  const key = `${slug}|${period}`;
  const cached = byPeriod?.get(key);
  if (cached) return cached;
  const lines = new Map<ShapeProperties, string>();
  const groups = new Map<string, ShapeProperties[]>();
  for (const f of fc.features) {
    if (f.geometry?.type !== 'LineString') continue;
    const p = f.properties as unknown as ShapeProperties;
    if (isHiddenByIrregularFilter(p as never)) continue;
    const k = `${routeGroupKey(p.routeShortName ?? null, p.routeId)}|${p.day ?? ''}`;
    const group = groups.get(k);
    if (group) group.push(p);
    else groups.set(k, [p]);
  }
  // CIV-6770: the count and the lists look a line up here, and the card can hand back a stand-in for one (missingDirectionRow),
  // so the feed's own lines are listed, matched the way the map matches them (cardIrregularRouteKeys).
  const lineKey = (p: ShapeProperties) => JSON.stringify([p.routeId, p.directionId, p.headsign ?? null]);
  for (const rows of groups.values()) {
    const irregular = new Set([...cardIrregularLines(rows, period)].map(lineKey));
    if (irregular.size) for (const p of rows) if (irregular.has(lineKey(p))) lines.set(p, p.agencySlug ?? slug);
  }
  if (!byPeriod) agencyIrregularCache.set(fc, byPeriod = new Map());
  byPeriod.set(key, lines);
  return lines;
}

/** cardIrregularFeatures as the map's route keys, for its tile filter. */
export function cardIrregularRouteKeys(lines: ReadonlyMap<ShapeProperties, string>): FrequencySegmentRouteKey[] {
  return [...lines].map(([p, slug]) => ({ agencySlug: slug, routeId: p.routeId, directionId: p.directionId, headsign: p.headsign ?? null, day: p.day ?? null }));
}
