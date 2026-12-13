/**
 * The one frequency-filter rule (owner rule, non-negotiable):
 *
 *   When the user filters to "every N min or less" for a period, a route passes only if every
 *   direction meets N in that period. The worst direction decides. A route's busiest stretch,
 *   short-turn, or shared-trunk value must never make it pass.
 *
 * The rule is defined once, as the MapLibre expression in tileFilterExprs.ts (the PMTiles map
 * cannot call JavaScript, so the expression has to be the source of truth). Every in-memory
 * surface — route counts, the agency list, the selected-route notice, the partial-route overlay,
 * route-card dimming, the local GeoJSON fallback — evaluates that same expression here instead of
 * re-deriving a headway from its own fields. That makes "the map shows it" and "the app counts
 * it" the same decision by construction.
 *
 * Busiest-stretch values (min-stop, headsign trunk, shared-core cadence) remain display-only.
 * A route may show the stretches that themselves pass; it never makes the whole route pass
 * (CIV-82): the shared-stretch overlay judges each stop with featurePassesHeadwayFilter below,
 * and the route's own pass/fail never changes.
 */
import { stampSteadyRowHeadways } from './steadyCardRows';
import { TRUNK_FILTER_ENABLED, type PeriodKey } from './config.js';
import { flattenPeriodHeadwayProps, NO_PERIOD_SERVICE_TILE_VALUE } from './pmtilesProps.js';
import { buildTileHeadwayFilterClause, tileEffectiveHeadwayExpr, tileFilterColourHeadwayExpr } from './tileFilterExprs.js';
import { clearTooFewNoStretchPeriods, stampWorstDirectionHeadways } from './worstDirection.js';
import { edgeWaitBit, PUBLIC_TIER_MAXES } from './rules/frequency.js';

export type HeadwayFilterPeriod = PeriodKey | 'all';

type Props = Record<string, unknown>;

const tileViewCache = new WeakMap<object, Props>();

/**
 * Bring loaded route features in line with what the PMTiles build writes, so the in-memory and
 * tile decisions read the same inputs: legacy max-gap → coverage fallback, then the route-wide
 * worst-direction stamps. Mirrors pipeline/prepareAgencyRoutesForTiles.ts.
 */
export function normalizeRouteFilterFeatures(features: Array<{ properties?: Props | null }>): void {
  for (const f of features) {
    const props = f.properties;
    if (props && props.periodCoverageHeadway == null && props.maxGapByPeriod != null) {
      props.periodCoverageHeadway = props.maxGapByPeriod;
    }
  }
  stampWorstDirectionHeadways(features as Parameters<typeof stampWorstDirectionHeadways>[0]);
  clearTooFewNoStretchPeriods(features as Parameters<typeof clearTooFewNoStretchPeriods>[0]);
  // CIV-3748: steady card rows' own numbers, after the route values they are measured against.
  stampSteadyRowHeadways(features as Parameters<typeof stampSteadyRowHeadways>[0]);
  // The stamp reads the card's model, which caches each line's tile view; drop those so the next read sees the stamp.
  for (const f of features) if (f.properties) tileViewCache.delete(f.properties);
}


/**
 * The feature's properties as a PMTiles feature carries them: period maps flattened to
 * `wdph_<period>`-style keys (explicit no-service → sentinel), nulls and nested objects dropped
 * (MVT has neither).
 */
export function routeFilterTileProps(props: object): Props {
  const cached = tileViewCache.get(props);
  if (cached) return cached;
  const flat: Props = { ...(props as Props) };
  if (flat.periodCoverageHeadway == null && flat.maxGapByPeriod != null) {
    flat.periodCoverageHeadway = flat.maxGapByPeriod;
  }
  flattenPeriodHeadwayProps(flat);
  const view: Props = {};
  for (const [key, value] of Object.entries(flat)) {
    if (value == null || typeof value === 'object') continue;
    view[key] = value;
  }
  tileViewCache.set(props, view);
  return view;
}

class ExpressionTypeError extends Error {}

/**
 * Evaluates the subset of MapLibre expression operators used by the headway filter, with the same
 * semantics MapLibre applies to PMTiles features (missing → null; ordering comparisons on a
 * non-number are a runtime error, which a layer filter treats as false).
 */
function evaluate(expr: unknown, props: Props): unknown {
  if (!Array.isArray(expr)) return expr;
  const [op, ...args] = expr as [string, ...unknown[]];
  switch (op) {
    case 'literal':
      return args[0];
    case 'get':
      return Object.prototype.hasOwnProperty.call(props, args[0] as string) ? props[args[0] as string] : null;
    case 'has':
      return Object.prototype.hasOwnProperty.call(props, args[0] as string);
    case 'coalesce':
      for (const arg of args) {
        const value = evaluate(arg, props);
        if (value != null) return value;
      }
      return null;
    case 'case':
      for (let i = 0; i + 1 < args.length; i += 2) {
        if (evaluate(args[i], props) === true) return evaluate(args[i + 1], props);
      }
      return evaluate(args[args.length - 1], props);
    case 'all':
      return args.every(arg => evaluate(arg, props) === true);
    case 'any':
      return args.some(arg => evaluate(arg, props) === true);
    case '!':
      return evaluate(args[0], props) !== true;
    case '==':
      return evaluate(args[0], props) === evaluate(args[1], props);
    case '!=':
      return evaluate(args[0], props) !== evaluate(args[1], props);
    case 'in': {
      // ['in', needle, ['literal', [...]]]: the route filter's agency allowlist.
      const haystack = evaluate(args[1], props);
      return Array.isArray(haystack) && haystack.includes(evaluate(args[0], props));
    }
    case '<':
    case '<=':
    case '>':
    case '>=': {
      const a = evaluate(args[0], props);
      const b = evaluate(args[1], props);
      if (typeof a !== 'number' || typeof b !== 'number') throw new ExpressionTypeError(`${op} expects numbers`);
      return op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b;
    }
    // CIV-238: the edge-wait mask reads one bit, floor(mask / bit) % 2, as MapLibre evaluates it.
    case '/':
    case '%': {
      const a = evaluate(args[0], props);
      const b = evaluate(args[1], props);
      if (typeof a !== 'number' || typeof b !== 'number') throw new ExpressionTypeError(`${op} expects numbers`);
      return op === '/' ? a / b : a % b;
    }
    case 'floor': {
      const a = evaluate(args[0], props);
      if (typeof a !== 'number') throw new ExpressionTypeError('floor expects a number');
      return Math.floor(a);
    }
    default:
      throw new Error(`routeHeadwayFilter: unsupported expression operator "${op}"`);
  }
}

/**
 * Whether a feature's tile view passes a whole map filter expression, as a MapLibre layer filter decides it (a
 * runtime type error is false). The route counter evaluates the map's own route filter with this (CIV-1135).
 */
export function evaluateMapFilter(expr: unknown, props: Props): boolean {
  try {
    return evaluate(expr, props) === true;
  } catch (err) {
    if (err instanceof ExpressionTypeError) return false;
    throw err;
  }
}

/** Whether any frequency clause applies (All day + All frequencies adds none to the map filter). */
export function headwayFilterApplies(period: HeadwayFilterPeriod | undefined, maxHeadway: number): boolean {
  return maxHeadway !== Infinity || (period != null && period !== 'all');
}

/**
 * The route's filter headway for a period: the worst-direction sustained value the map filter
 * compares against the threshold. Null when the route has no qualifying service in the period.
 */
const effectiveHeadwayExprCache = new Map<string, unknown[]>();

export function routeFilterHeadway(props: object, period: HeadwayFilterPeriod, trunk: boolean = TRUNK_FILTER_ENABLED): number | null {
  try {
    // The expression is fixed per period and rule (CIV-1822: trunk or not); build it once (the shared-stretch overlay
    // evaluates it for every stop).
    const cacheKey = `${period}:${trunk}`;
    let expr = effectiveHeadwayExprCache.get(cacheKey);
    if (!expr) { expr = tileEffectiveHeadwayExpr(period, trunk); effectiveHeadwayExprCache.set(cacheKey, expr); }
    const value = evaluate(expr, routeFilterTileProps(props));
    return typeof value === 'number' && value < NO_PERIOD_SERVICE_TILE_VALUE ? value : null;
  } catch (err) {
    if (err instanceof ExpressionTypeError) return null;
    throw err;
  }
}

const colourHeadwayExprCache = new Map<string, unknown[]>();

/**
 * CIV-3685: the headway a route's line, dot or badge is coloured by: the map's colour expression
 * (tileFilterColourHeadwayExpr), so the colour follows the filter, edge-wait mask and midday cap included. Null where the
 * route has no qualifying service in the period. Colour only; numbers keep routeFilterHeadway.
 */
export function routeFilterColourHeadway(props: object, period: HeadwayFilterPeriod, trunk: boolean = TRUNK_FILTER_ENABLED): number | null {
  try {
    const cacheKey = `${period}:${trunk}`;
    let expr = colourHeadwayExprCache.get(cacheKey);
    if (!expr) { expr = tileFilterColourHeadwayExpr(period, trunk); colourHeadwayExprCache.set(cacheKey, expr); }
    const value = evaluate(expr, routeFilterTileProps(props));
    return typeof value === 'number' && value < NO_PERIOD_SERVICE_TILE_VALUE ? value : null;
  } catch (err) {
    if (err instanceof ExpressionTypeError) return null;
    throw err;
  }
}

/**
 * Whether one route feature (a direction/branch shape) passes the frequency filter. Identical to
 * the PMTiles layer filter clause for the same feature.
 */
export function featurePassesHeadwayFilter(props: object, period: HeadwayFilterPeriod | undefined, maxHeadway: number, trunk: boolean = TRUNK_FILTER_ENABLED): boolean {
  if (!headwayFilterApplies(period, maxHeadway)) return true;
  try {
    return evaluate(buildTileHeadwayFilterClause(period, maxHeadway, trunk), routeFilterTileProps(props)) === true;
  } catch (err) {
    if (err instanceof ExpressionTypeError) return false;
    throw err;
  }
}

/**
 * Whether a route (all of its direction/branch features) passes the frequency filter for a day.
 *
 * Worst-direction values are stamped route-wide on every feature, so a feature can only pass
 * when every direction's sustained service meets the threshold. Individual features can still
 * fail on their own (an unsustained short-turn or an irregular span pattern in the period); those
 * are hidden on the map, but they do not make the route's regular service fail. "Some feature
 * passes" is therefore exactly "the map draws this route" and exactly the worst-direction rule.
 */
export function routePassesHeadwayFilter(
  features: ReadonlyArray<object>,
  period: HeadwayFilterPeriod | undefined,
  day: string | undefined,
  maxHeadway: number,
  trunk: boolean = TRUNK_FILTER_ENABLED,
): boolean {
  return features.some(props => {
    const featureDay = (props as Props).day;
    if (day != null && featureDay != null && featureDay !== day) return false;
    return featurePassesHeadwayFilter(props, period, maxHeadway, trunk);
  });
}

/**
 * CIV-2014: a route's filter reading for one period, kept as two numbers so a list that holds no rows (the Atlas Studio
 * MCP's route summaries and ranking) decides "every N or better" exactly as routePassesHeadwayFilter does for the map:
 * `wait` is the lowest value the filter compares (null where the route has none), and `breaks` holds the edgeWaitBit of
 * each public grade the route's wait meets but its first or last wait in the period breaks (CIV-238), so it fails that grade.
 */
export interface RouteFilterReading { wait: number | null; breaks: number }

export function routeFilterReading(
  features: ReadonlyArray<object>,
  period: PeriodKey,
  day?: string,
  trunk: boolean = TRUNK_FILTER_ENABLED,
): RouteFilterReading {
  const onDay = features.filter(props => { const d = (props as Props).day; return day == null || d == null || d === day; });
  let wait: number | null = null;
  for (const props of onDay) {
    const value = routeFilterHeadway(props, period, trunk);
    if (value != null && (wait == null || value < wait)) wait = value;
  }
  let breaks = 0;
  if (wait != null) {
    for (const grade of PUBLIC_TIER_MAXES) {
      if (wait <= grade && !routePassesHeadwayFilter(onDay, period, undefined, grade, trunk)) breaks |= edgeWaitBit(grade)!;
    }
  }
  return { wait, breaks };
}

/** Whether a reading passes "every N min or less": routePassesHeadwayFilter's answer for the features it was read from. */
export function readingPassesHeadwayFilter(reading: RouteFilterReading, maxHeadway: number): boolean {
  if (reading.wait == null || reading.wait > maxHeadway) return false;
  const bit = edgeWaitBit(maxHeadway);
  return bit == null || (reading.breaks & bit) === 0;
}

/**
 * CIV-3695 (#2069): the fastest frequency tier (≤10, ≤15, ≤20, ≤30 or ≤60 min) the map's frequency filter keeps a reading
 * at, by readingPassesHeadwayFilter; null where it passes none. A wait of 15 whose last wait breaks ≤15, ≤20 and ≤30
 * (OC Transpo 1 weekday late) is kept at ≤60.
 */
export function readingKeptAt(reading: RouteFilterReading): number | null {
  return PUBLIC_TIER_MAXES.find(grade => readingPassesHeadwayFilter(reading, grade)) ?? null;
}
