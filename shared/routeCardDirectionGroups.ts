import type { ShapeProperties, TimePeriod } from './cardTypes';
import { labelDirectionGroups, sortDirectionGroupIds } from './directionLabel';
import { hasDirectionPeriodService, routeCardDisplayHeadway } from './effectiveHeadway';
import { dedupeCrossDirectionHeadsigns } from './crossDirectionDedup';
import { branchDisplayPeriodHeadway, buildRouteServiceSummary, metricValueForPeriod } from './routeFacts';
import { hasStretchRoles, notThroughRowSaysWhen, stretchRowFeatures, tailNotThroughPeriod, variantOnlyRow } from './stretchCard';
import { pooledMainStretch } from './routeCardTrunk';
import { rowRuleWords, rowStretchValue, rowTrips } from './rowTrips';
import { PUBLIC_TIER_MAXES } from './rules/frequency';
import { BRANCH_READINGS_ENABLED } from './rules/flags';
import { directionPieceTreatments } from './branchReadings';
import type { PeriodKey } from './config';
import { firstMainStretch } from './routeReadingFields';
import { directionStretch } from './measuringStop';
import { ownTripsInPeriod } from './routeRuns';
import { ownDeparturesInPeriod, rowHasNoOwnTrips } from './ownDepartures';

export interface RouteCardDirectionGroup {
  dirId: number;
  realTier: ShapeProperties[];
  span: ShapeProperties[];
  boundLabel?: string;
  /** Every feature of the direction, when its rows come from the stretches. */
  directionFeatures?: ShapeProperties[];
  /** The direction's stretch features when none of them has a row in the period: the card reads its piece readings from
   *  them only where it would otherwise say "No trips" (TTC 304 Sunday AM eastbound runs every 6 by its pieces). */
  idleStretchFeatures?: ShapeProperties[];
  /** #1185: the one row of a main stretch several patterns to one destination share, and the pooled value it reads. */
  pooledMain?: { feature: ShapeProperties; headway: number };
  /** CIV-7057: a direction on a card read from start and end times, whose one row can leave out buses that share its stretch: its hour bars count them too. */
  wholeStretchBars?: true;
  /** CIV-6844: read for the route lists or the hide setting, which pick a row's destination without the card's own-number rule. */
  forList?: true;
}

/** An agency's per-route direction overrides, keyed by route short name (config `directionLabels`, `directionHeadsigns`). */
export interface RouteDirectionOverrides {
  directionLabels?: Record<string, string>;
  directionHeadsigns?: Record<string, string>;
}

/** The current route's direction overrides from its agency's config: one lookup for both (CIV-985). */
export function routeDirectionOverrides(
  agencies: ReadonlyArray<{ slug: string; directionLabels?: Record<string, Record<string, string>>; directionHeadsigns?: Record<string, Record<string, string>> }>,
  agencySlug: string | undefined,
  routeShortName: string | null | undefined,
): RouteDirectionOverrides {
  const agency = agencySlug ? agencies.find(a => a.slug === agencySlug) : undefined;
  const key = routeShortName ?? '';
  return { directionLabels: agency?.directionLabels?.[key], directionHeadsigns: agency?.directionHeadsigns?.[key] };
}

/**
 * The route card's direction groups (moved out of SidebarControls so tests and sweeps run the card's own rows).
 * Group directions by directionId so outbound/inbound are visually separated,
 * and collapse multiple span patterns in the same group into one row.
 */
export function buildDirectionGroups(
  currentRoute: { directions: ShapeProperties[] } | null | undefined,
  period: TimePeriod,
  directionLabelOverrides?: Record<string, string>,
  /** The agency's destination per GTFS direction_id where its trip headsign names the wrong end (RFTA HC, CIV-974). */
  directionHeadsigns?: Record<string, string>,
  /** The route lists and the hide setting (RouteCardDirectionGroup.forList). */
  forList = false,
): RouteCardDirectionGroup[] {
  if (!currentRoute) return [];
  if (directionHeadsigns) currentRoute = withDirectionHeadsigns(currentRoute, directionHeadsigns);
  const routeFeatures = (currentRoute as { features?: GeoJSON.Feature[] }).features ?? [];
  type Group = RouteCardDirectionGroup;
  const map = new Map<number, Group>();
  for (const d of currentRoute.directions) {
    const dirId = d.directionId ?? 0;
    if (!map.has(dirId)) map.set(dirId, { dirId, realTier: [], span: [], ...(forList ? { forList } : {}) });
    const g = map.get(dirId)!;
    // A span branch can still contain a numeric period gap when a few
    // short-turn trips are clustered together (e.g. LA Metro 182). The
    // pipeline marks that pattern as limited service; do not promote it to
    // a normal route-card row just because the gap is numerically defined.
    if (d.tier === 'span') {
      if (!spanRowIdle(d, period)) g.span.push(d);
    } else if (
      metricValueForPeriod(buildRouteServiceSummary(d).branch, period) != null
      || hasDirectionPeriodService(d, period)
      || originRowStays(d, period)
    ) {
      g.realTier.push(d);
    }
    // Else: normal (non-span) service that simply has no data for the
    // selected period — e.g. a daytime-only route viewed at 3am. Omit it
    // entirely rather than mislabeling it "limited service" (#227); a
    // route not running right now isn't the same as a genuinely
    // short-window/peak-only pattern.
  }
  // Frequency focus: when the data carries the stretch roles, a direction's rows are its main stretch and its tails (one row
  // each); variants such as short turns get no destination row. A direction with no main or tail feature keeps today's rows.
  for (const g of map.values()) {
    const directionFeatures = currentRoute.directions.filter(d => (d.directionId ?? 0) === g.dirId);
    if (!hasStretchRoles(directionFeatures)) continue;
    // #1818: a lettered family the card folds together (GRTC 1A, 1B, 1C) is several routes, each with its own main stretch
    // and tails; each member route gets its own stretch rows, as one route does, so no member's rows are dropped.
    const byRoute = new Map<string, ShapeProperties[]>();
    for (const d of directionFeatures) {
      const id = String(d.routeId ?? '');
      byRoute.set(id, [...(byRoute.get(id) ?? []), d]);
    }
    const members = [...byRoute.values()].filter(hasStretchRoles);
    const parts = members.length > 1 ? members.map(f => stretchRowsFor(f, period, false, forList)) : [stretchRowsFor(directionFeatures, period, true, forList)];
    const notThroughCount = parts.reduce((n, p) => n + p.notThrough, 0);
    const missingRow = parts.every(p => p.rows.length === 0) && notThroughCount > 0 ? missingDirectionRow(directionFeatures, period, forList) : null;
    const rows = missingRow ? [missingRow] : parts.flatMap(p => p.rows);
    if (parts.length === 1 && parts[0].pooledMain) g.pooledMain = parts[0].pooledMain;
    if (rows.length > 0 || notThroughCount > 0) { g.realTier = rows; g.span = []; g.directionFeatures = directionFeatures; }
    else if (g.realTier.length === 0) g.idleStretchFeatures = directionFeatures;
  }
  // Deduplicate realTier entries with the same headsign — keep the one with the best (lowest) headway.
  // Multiple shape variants can share the same headsign (e.g. different mid-route detours), producing
  // visually identical rows in the sidebar.
  for (const g of map.values()) {
    const seen = new Map<string, ShapeProperties>();
    // #1818: a folded family's member routes keep their own rows even where two share a destination.
    const severalRoutes = new Set(g.realTier.map(d => String(d.routeId ?? ''))).size > 1;
    for (const d of g.realTier) {
      // Normalize for dedup (post-clean from data) to handle any remaining variants
      const headsignKey = (d.headsign ?? '').trim().toLowerCase();
      const variantKey = d.routeVariant?.trim().toLowerCase();
      const rowKey = variantKey ? `${headsignKey}::${variantKey}` : headsignKey;
      const key = severalRoutes ? `${d.routeId}::${rowKey}` : rowKey;
      const existing = seen.get(key);
      const branchValue = branchDisplayPeriodHeadway(d, period) ?? Infinity;
      const existingValue = existing ? branchDisplayPeriodHeadway(existing, period) ?? Infinity : Infinity;
      if (!existing || branchValue < existingValue) seen.set(key, d);
    }
    g.realTier = Array.from(seen.values());
    g.realTier.sort((a, b) => {
      const aHeadway = routeCardDisplayHeadway(a, period) ?? Infinity;
      const bHeadway = routeCardDisplayHeadway(b, period) ?? Infinity;
      return aHeadway - bHeadway;
    });
  }
  const groups = Array.from(map.values());
  if (groups.length > 1 && routeFeatures.length > 0) {
    const dirIds = groups.map(g => g.dirId);
    const boundLabels = labelDirectionGroups(routeFeatures, dirIds, directionLabelOverrides);
    for (const g of groups) {
      const label = boundLabels.get(g.dirId);
      if (label) g.boundLabel = label;
    }
    const sortOrder = outboundFirst(sortDirectionGroupIds(routeFeatures, dirIds), boundLabels);
    groups.sort((a, b) => sortOrder.indexOf(a.dirId) - sortOrder.indexOf(b.dirId));
  }
  if (groups.length > 1 && routeFeatures.length > 0) {
    dedupeCrossDirectionHeadsigns(groups, routeFeatures);
  }
  return groups;
}

/** Every feature of a direction named in `headsigns` takes that destination, on the card's rows and in its line lookups. */
function withDirectionHeadsigns<T extends { directions: ShapeProperties[] }>(route: T, headsigns: Record<string, string>): T {
  const swap = (p: ShapeProperties): ShapeProperties => {
    const h = headsigns[String(p.directionId ?? 0)];
    return h ? { ...p, headsign: h } : p;
  };
  const features = (route as { features?: GeoJSON.Feature[] }).features;
  return {
    ...route,
    directions: route.directions.map(swap),
    ...(features ? { features: features.map(f => ({ ...f, properties: swap(f.properties as ShapeProperties) })) } : {}),
  };
}

/** An agency that names its directions Outbound and Inbound lists Outbound first, as its own pages do (RFTA, CIV-974). */
function outboundFirst(order: number[], labels: Map<number, string>): number[] {
  const out = order.find(id => labels.get(id) === 'Outbound');
  const inb = order.find(id => labels.get(id) === 'Inbound');
  if (out == null || inb == null) return order;
  return [out, ...order.filter(id => id !== out)];
}

/**
 * One route's rows from its stretch roles: its main stretch and its tails (one row each); variants such as short turns get
 * no destination row. `pool` lets a main stretch two destinations share read as one pooled row (#1185); a folded family
 * member (#1818) reads its own rows only.
 */
/**
 * #1857 (Ryan, 2026-11-26, "1": "Add the missing row, for directions running every 60 min or better"): when #1115 has hidden every
 * line of a direction (tails that stop mid-period) and the card's branch readings (CIV-1959 B3) give none of them its line back, a
 * direction whose main stretch runs every 60 min or better (the last public grade) keeps one row, read as its main stretch
 * (Winnipeg 31 weekday PM toward The Forks: every 28, no row before).
 */
function missingDirectionRow(directionFeatures: ShapeProperties[], period: TimePeriod, forList: boolean): ShapeProperties | null {
  if (period === 'all') return null;
  const key = period as PeriodKey;
  const tails = stretchRowFeatures(directionFeatures, period, forList).filter(d => d.stretchRole === 'tail');
  const hidden = tails.filter(d => tailNotThroughPeriod(d, period) && !notThroughRowSaysWhen(d, period));
  if (hidden.length === 0) return null;
  const pieces = BRANCH_READINGS_ENABLED ? directionPieceTreatments(directionFeatures, period) : null;
  if (pieces && [...pieces.branches.keys()].some(i => pieces.names.has(i) || tails.some(d => (d.stretchIndex ?? 0) === i))) return null;
  const main = firstMainStretch(directionFeatures);
  const every = main?.period?.[key];
  if (typeof every !== 'number' || every > PUBLIC_TIER_MAXES[PUBLIC_TIER_MAXES.length - 1] || (main?.noRegular ?? []).includes(key)) return null;
  // The row needs a name ("to <place>") and a number of its own: a row with neither would not say the direction runs every 60 or better.
  const row: ShapeProperties = { ...hidden[0], stretchRole: 'main' };
  return row.headsign?.trim() && routeCardDisplayHeadway(row, period) != null ? row : null;
}

/**
 * CIV-6822 (Atlas-Internal#2046): a one-off row that runs only some weekdays (partialWeekdayServiceByPeriod) and by the data has
 * no trips in the period: none starts then, none leaves a stop then (one from the period before, or on a path no row shows), and none is counted by hour or
 * at a stop. It is no "Irregular" row there (Vernon 41 ran 8 AM-3 PM and read "Irregular" at night). A row without the flag stays: its
 * trips by hour can miss some of its trips.
 */
export function spanRowIdle(d: ShapeProperties, period: TimePeriod): boolean {
  if (period === 'all' || d.partialWeekdayServiceByPeriod?.[period] !== false) return false;
  if (d.partialWeekdayLeavesInPeriods?.includes(period)) return false;
  if (Object.values(d.stopOwnDepartures ?? {}).some(stop => (stop[period] ?? 0) > 0)) return false;
  return ownDeparturesInPeriod((d.departuresByHour ?? {}) as Record<string, number>, period) === 0;
}

/**
 * CIV-3964 (agency setting originOwnTripRows only): an origin row the pipeline marked (originRowStays) keeps its row in every
 * period of a day it runs, so a period its own trips do not run reads "No trips" on that row (noTripsInPeriodGroups) instead of
 * the row dropping out and its sibling losing its "from" label (SFMTA 38 inbound from V.A. Hospital, Late and Overnight).
 */
export function originRowStays(d: ShapeProperties, period: TimePeriod): boolean {
  return d.originRowStays === true && (d.departuresInDay ?? 0) > 0;
}

function stretchRowsFor(directionFeatures: ShapeProperties[], period: TimePeriod, pool: boolean, forList: boolean): { rows: ShapeProperties[]; notThrough: number; pooledMain?: RouteCardDirectionGroup['pooledMain'] } {
  // #1115: a branch that does not run through the period has no row for it, unless the row says when it runs there from
  // its own trips (#1277, notThroughRowSaysWhen).
  const notThrough = stretchRowFeatures(directionFeatures, period, forList).filter(d => tailNotThroughPeriod(d, period) && !notThroughRowSaysWhen(d, period) && !originRowStays(d, period));
  let pooledMain: RouteCardDirectionGroup['pooledMain'] | undefined;
  let rows = stretchRowFeatures(directionFeatures, period, forList).filter(d => !notThrough.includes(d) && (
    metricValueForPeriod(buildRouteServiceSummary(d).branch, period) != null || hasDirectionPeriodService(d, period) || originRowStays(d, period)));
  // With tails, the shared main stretch is the trunk they hang off: it gets a row only when it has a cadence of its own to show.
  const variantRow = variantOnlyRow(directionFeatures);
  if (variantRow) rows = [variantRow];
  // CIV-3802: a main row the agency named keeps its row where its stretch has a figure, though its own trips have none.
  if (rows.some(d => d.stretchRole === 'tail')) rows = rows.filter(d => d.stretchRole !== 'main' || routeCardDisplayHeadway(d, period) != null || (d.stretchNamedRow === true && rowStretchValue(d, period) != null) || originRowStays(d, period));
  // #1185: a main stretch two destinations share gets a row per destination (under its "Shared stretch" row); one
  // destination keeps one row, which reads the pooled value (pooledMain).
  const pooled = variantRow || !pool ? null : pooledMainStretch(directionFeatures, period);
  if (pooled && pooled.destinations.length >= 2 && rows.some(d => d.stretchRole === 'main')) {
    rows = [...pooled.destinations, ...rows.filter(d => d.stretchRole !== 'main')];
  } else if (pooled && pooled.destinations.length === 1) {
    // #1909: never faster than the direction's own filter value, so the card cannot read better than the map (GO 40
    // southbound PM: the stretch pools to 15, the direction's filter value is 17).
    const feature = pooled.destinations[0];
    const directionValue = period !== 'all' ? feature.directionFilterHeadwayByPeriod?.[period as PeriodKey] : undefined;
    pooledMain = { feature, headway: typeof directionValue === 'number' ? Math.max(pooled.pooled, directionValue) : pooled.pooled };
    rows = rows.map(d => (d.stretchRole === 'main' ? pooled.destinations[0] : d));
  }
  return { rows, notThrough: notThrough.length, pooledMain };
}

/**
 * CIV-6218 (#1883): the direction's rows with trips in the period, for a card that would otherwise leave the direction out or say
 * "No trips": the rows it has, else its stretches', else the pattern with the most trips. Empty where nothing runs. A row with no
 * trips of its own in the period stays hidden (CIV-5144: Yakima 2 "to City Hall" at midday).
 */
export function runningRowsOf(group: RouteCardDirectionGroup, directions: readonly ShapeProperties[], period: TimePeriod): ShapeProperties[] {
  if (period === 'all') return [];
  const own = directions.filter(d => Number(d.directionId ?? 0) === Number(group.dirId) && !!d.headsign?.trim() && ownTripsInPeriod(d, period) > 0 && !rowHasNoOwnTrips(d, period));
  const listed = group.realTier.filter(d => own.includes(d));
  if (listed.length > 0) return listed;
  const stretches = stretchRowFeatures(own, period, group.forList);
  if (stretches.length > 0) return stretches;
  if (own.length > 0) return [own.reduce((a, b) => (ownTripsInPeriod(b, period) > ownTripsInPeriod(a, period) ? b : a))];
  // Every trip runs under another sign (OC Transpo 24 Saturday late: 2 trips to Blair, none to St-Laurent): the direction's main row, or its
  // busiest branch where it has none (SEPTA 63 Sunday overnight), stands for them, and the card leaves its destination out. A short trip's
  // row doesn't (Yakima 2 "to City Hall" counts the whole route's trips).
  const other = directions.filter(d => Number(d.directionId ?? 0) === Number(group.dirId) && ownTripsInPeriod(d, period) > 0 && d.stretchRole !== 'variant');
  return other.sort((a, b) => Number(b.stretchRole === 'main') - Number(a.stretchRole === 'main') || ownTripsInPeriod(b, period) - ownTripsInPeriod(a, period)).slice(0, 1);
}

/**
 * CIV-6218 (#1883): the direction's main row where its own trips have no figure in the period but its stretch reads one there, the figure the
 * map draws (King County 62 northbound, weekday evening: every 15 until 9:34 PM, then every 30; it said "No trips"). Null where it reads none.
 */
export function stretchReadRowOf(group: RouteCardDirectionGroup, directions: readonly ShapeProperties[], period: TimePeriod): ShapeProperties | null {
  if (period === 'all') return null;
  const main = stretchRowFeatures(directions.filter(d => Number(d.directionId ?? 0) === Number(group.dirId)), period, group.forList).find(d => d.stretchRole === 'main');
  if (!main || directionStretch(main)?.period?.[period as PeriodKey] == null) return null;
  const t = rowTrips(main, period, { stretch: true });
  return t.value != null || rowRuleWords(t) != null ? main : null;
}
