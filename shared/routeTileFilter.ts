import type { PeriodKey } from './config.js';
import { evaluateMapFilter, headwayFilterApplies, routeFilterTileProps } from './routeHeadwayFilter.js';
import { NO_HEADWAY_LIMIT } from './rules/limits.js';
import { effectiveMode, type EffectiveModeInput } from './modes.js';
import { buildModeFilterClause, buildTileHeadwayFilterClause, routeKeyMatchExpression, tileDrawGateHeadwayExpr, tileLimitedServiceExpr, tilePeriodServiceExpr, tileShownByIrregularFilterExpr } from './tileFilterExprs.js';

type PeriodFilter = PeriodKey | 'all';

export interface HoveredDirection { routeKey: string; directionId: number }

/** The direction a hovered card row draws: its own route's (a route card's rows leave the route out: the selected one). */
export function hoveredDirectionOf(
  hovered: { routeKey?: string; directionId?: number } | null | undefined, selectedRoute: string | null | undefined,
): HoveredDirection | null {
  const routeKey = hovered?.routeKey ?? selectedRoute;
  return hovered?.directionId != null && routeKey ? { routeKey, directionId: hovered.directionId } : null;
}

/** The lines drawn while a card row is hovered. The section colours over them read it too (CIV-6749). */
export function hoveredDirectionClause({ routeKey, directionId }: HoveredDirection): unknown[] {
  return ['case', routeKeyMatchExpression(routeKey), ['==', ['get', 'directionId'], directionId], ['==', ['get', 'directionId'], 0]];
}

export interface RouteTileFilterInput {
  agencies: ReadonlySet<string>;
  day: string;
  modes: Set<number>;
  period: PeriodFilter;
  maxHeadway: number;
  hideSpan?: boolean;
  hideLimitedService?: boolean;
  /** With a selected route, show only the hovered branch's direction for it; every other route draws direction 0. */
  hoveredDirection?: HoveredDirection | null;
  /** routeFeaturePassesMapFilter only: the lines the map draws faded pass too (partPeriodLineFilter), for the counts. */
  partPeriodLines?: boolean;
}

/**
 * The routes layers' map filter: the tile side of passesRouteFilter (src/hooks/useIntervalStats.ts),
 * built from the same clause expressions the in-memory predicate pairs with (CIV-1011 #8):
 * agency, day, irregular (isHiddenByIrregularFilter), limited service (isLimitedService), mode
 * (effectiveMode) and the frequency filter (featurePassesHeadwayFilter evaluates this very clause).
 * routeFilterParity.test.ts checks that both sides agree on published features.
 */
export function buildRouteTileFilter(input: RouteTileFilterInput): unknown[] {
  if (input.agencies.size === 0) return ['==', ['get', 'agencySlug'], ''];
  const clauses: unknown[] = [
    ['in', ['get', 'agencySlug'], ['literal', Array.from(input.agencies)]],
    ['==', ['get', 'day'], input.day],
  ];
  if (input.hoveredDirection) clauses.push(hoveredDirectionClause(input.hoveredDirection));
  if (input.hideSpan) clauses.push(tileShownByIrregularFilterExpr());
  if (input.hideLimitedService) clauses.push(['!', tileLimitedServiceExpr()]);
  const modeClause = buildModeFilterClause(input.modes);
  if (modeClause) clauses.push(modeClause);
  // Frequency = All with a period still drops routes with no service in it.
  if (headwayFilterApplies(input.period, input.maxHeadway)) {
    clauses.push(buildTileHeadwayFilterClause(input.period, input.maxHeadway));
  }
  return clauses.length === 1 ? clauses[0] as unknown[] : ['all', ...clauses];
}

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
export function partPeriodLineFilter(period: PeriodFilter, routeFilter: unknown, maxHeadway: number): unknown {
  if (period === 'all' || period === 'overnight' || maxHeadway !== Infinity) return NO_PART_PERIOD_LINES;
  const marked = ['==', ['get', `ppl_${period}`], true];
  const undrawn = ['>', tileDrawGateHeadwayExpr(period), NO_HEADWAY_LIMIT];
  const filter = swapClause(routeFilter, tilePeriodServiceExpr(period), ['literal', true]);
  return filter ? ['all', filter, marked, undrawn] : ['all', marked, undrawn];
}

const filterCache = new Map<string, unknown[]>();
const filterCacheBySet = new WeakMap<ReadonlySet<string>, Map<string, unknown[]>>();

/**
 * The one route predicate (CIV-1135): whether a route feature passes the map's route filter, by evaluating the very
 * expression the map draws with (buildRouteTileFilter) on the feature's tile view. The route counter, the agency
 * lists and the local GeoJSON fallback call this, so they count exactly the routes the map draws. The mode clause is
 * the one part read in JS (effectiveMode, the function its expression mirrors; routeFilterParity.test.ts holds the two
 * equal), since its string operators are beyond the small evaluator. `agencySlug` stands in for a loaded feature that
 * lacks the stamp the tiles carry.
 */
export function routeFeaturePassesMapFilter(props: object, input: RouteTileFilterInput, agencySlug?: string): boolean {
  // CIV-1598: the expression is found by the agency Set first, so the agency list (every agency, about 700, by
  // default) is sorted into the key once per Set, not on every feature check. Doing that per check made one pass over
  // the loaded features (30,000 near Toronto) take about 0.3 s: the pause after clicking Compare and after each change
  // to a Compare side. The agency selection is React state, replaced (never edited in place) when it changes.
  let bySet = filterCacheBySet.get(input.agencies);
  if (!bySet) filterCacheBySet.set(input.agencies, bySet = new Map());
  const settings = JSON.stringify([input.day, input.period, String(input.maxHeadway), !!input.hideSpan, !!input.hideLimitedService, input.hoveredDirection ?? null, !!input.partPeriodLines]);
  let expr = bySet.get(settings);
  if (!expr) {
    const key = JSON.stringify([[...input.agencies].sort(), input.day, input.period, String(input.maxHeadway), !!input.hideSpan, !!input.hideLimitedService, input.hoveredDirection ?? null, !!input.partPeriodLines]);
    expr = filterCache.get(key);
    if (!expr) {
      expr = buildRouteTileFilter({ ...input, modes: new Set() });
      if (input.partPeriodLines) expr = ['any', expr, partPeriodLineFilter(input.period, expr, input.maxHeadway)];
      if (filterCache.size > 32) filterCache.clear();
      filterCache.set(key, expr);
    }
    if (bySet.size > 32) bySet.clear();
    bySet.set(settings, expr);
  }
  const view = routeFilterTileProps(props);
  if (!evaluateMapFilter(expr, agencySlug && view.agencySlug == null ? { ...view, agencySlug } : view)) return false;
  if (input.modes.size === 0) return true;
  const p = props as EffectiveModeInput & { agencySlug?: string };
  return input.modes.has(effectiveMode({ ...p, agencySlug: p.agencySlug ?? agencySlug }));
}
