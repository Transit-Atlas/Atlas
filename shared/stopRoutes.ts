import type { ShapeProperties, TimePeriod } from './cardTypes';
import { branchDisplayPeriodHeadway, buildRouteFacts, buildRouteStopMetric, metricValueForPeriod, type HeadwayMetric, type RouteLabel } from './routeFacts';
import { buildSharedStopIndex } from './sharedStops';
import { partPeriodText, periodEdgeText } from './effectiveHeadway';
import { stopBranchReading } from './branchReadings';
import { BRANCH_READINGS_ENABLED } from './rules/flags';
import { noNumberRowLabel } from './noticeCopy';
import { routeCardSharedStretchEdge } from './routeCardRows';
import { hasRegularServiceInPeriod, hasStretchRoles, routeContract } from './stretchCard';
import { overnightRowNumber } from './routeCardRowValue';
import { agencyNames } from './agencyName';
import { rowOwnTreatment, rowTrips, unsteadyDirectionFallback } from './rowTrips';
import { compareRouteNumber } from './sortCompare';
import { noTripsInPeriod } from './stopRoutePeriods';
import { routeCardNoNumberWords } from './routeCardNotices';
import type { DayType } from './dayTypes';
import type { PeriodKey } from './config';
import { frequencyShown } from './frequencyDisplay';
import { stretchRowWithoutOwnTrips } from './ownDepartures';
import { keptRowWords } from './keptRowWords';

/**
 * The stop card's routes and destination rows, and the rule for the frequency each row shows (CIV-997). One
 * place, with tests, so the stop card never states a destination as more frequent than it is (CIV-918).
 */

export interface StopBranch {
  rKey: string;
  headsign: string | null;
  /** The route's departures at the stop, pooled across its patterns where they share it (CIV-82). */
  service: HeadwayMetric;
  /** The branch's own value for the period, as its route card row shows it (CIV-918). */
  rowHeadway?: number | null;
  directionId: number;
  /** #934: part-period wording shown in place of a number, as on the route card's row. */
  periodText?: string;
  /**
   * CIV-1251 row 8: where the stop is on the direction's shared stretch (two or more of its destinations serve it) and that
   * stretch starts late or ends early, its own words and spacing for the stop card's Shared stretch row, as the route card.
   */
  sharedEdge?: { text: string; every: number };
  /**
   * CIV-1764 (DECISIONS 2026-10-31, #1267): Overnight on data with the night verdict. The row shows exactly what the route card's
   * Overnight row shows (rowHeadway: the route's Night Service number on a lit row of a passing direction, else none), never the
   * stop's own 2-6 AM departures, so the stop card cannot say "every 71" beside Night Service 30 (TTC 301).
   */
  overnightCard?: true;
  /**
   * #1667 (Ryan, 2026-11-21, "1"): where patterns share the stop unevenly, the merged list's typical wait, the low end of a
   * range whose top is the stop's value (its longest gap): MBTA 16 at Columbia Rd @ Seaver St, PM peak, every 11-21.
   */
  rangeLow?: number;
  /**
   * CIV-3745: the row's words come only from its measuring stop (its last stop has none), so its trips still count toward the
   * route's own line at the stop, as they did before it had words: a line never goes because a destination gained them
   * (Ryan's CIV-3676 answer, 2026-12-02: a row that would go stays on the card).
   */
  poolsWithWords?: true;
  /**
   * The row's trips in the period and their hours ("2 trips from 9–11 AM"), read where the row has no figure then (CIV-3966,
   * Ryan 2026-12-04 picked 1), in the route card's kept-row words; the no-number word where it has no trips by hour.
   */
  tripsText?: string;
}

export interface StopRoute {
  shortName: string;
  /** What the row shows (route facts' label, CIV-984); the short name is only the route's identity. */
  label: RouteLabel;
  longName: string;
  agencyName: string;
  agencySlug?: string;
  routeType?: number;
  branches: StopBranch[];
  /**
   * #1278: the route has trips at this stop in the period (its routePeriodBits) but no stop row, since it has no number
   * there (#750). It has no branches; the card lists it with the route card's own words (routeCardNoNumberWords).
   */
  noNumber?: { rKey: string; text: string };
}

/**
 * The route's headline, standing in where the stop has no all-day value of its own. CIV-1204: none where the headline's
 * window has no regular cadence (the route card's verdict), so it never reads as "every N".
 */
export function headlineStandIn(p: Pick<ShapeProperties, 'headway' | 'headlineNoRegular'>): number | null {
  return p.headlineNoRegular ? null : p.headway ?? null;
}

/** The stop's own value for a branch in the period: every trip of the direction at the stop, pooled where patterns share it. */
export function stopBranchHeadway(branch: StopBranch, period: TimePeriod): number | null {
  return metricValueForPeriod(branch.service, period);
}

/**
 * #2125: the stop's figure for the period only where it has one of its own. A thin period (under MIN_SCHEDULE_DEPARTURES
 * departures) has none, the pipeline withholds it, and metricValueForPeriod then falls back to the stop's all-day value,
 * which is not what runs in that period (VTA 23 late: 2 trips, the line read "every 15"). The route line reads this.
 */
export function stopPeriodFigure(branch: StopBranch, period: TimePeriod): number | null {
  if (period !== 'all' && typeof branch.service.byPeriod?.[period as keyof NonNullable<StopBranch['service']['byPeriod']>] !== 'number') return null;
  return stopBranchHeadway(branch, period);
}

/**
 * CIV-3861: the pattern has no trips at the stop in the period: the stop's published wait for the period is empty (null)
 * and it has no figure there. Older data (Sonoma County 20 at Santa Rosa Transit Mall, late and overnight) passes the
 * route's own service check, so the row read the stop's all-day "every 60" in periods it doesn't run at all.
 */
export function noTripsAtStopInPeriod(p: ShapeProperties, stopId: string, period: TimePeriod): boolean {
  if (period === 'all') return false;
  const wait = p.stopPeriodCoverageHeadways?.[stopId];
  return wait != null && period in wait && wait[period as PeriodKey] == null && typeof p.stopPeriodHeadways?.[stopId]?.[period as PeriodKey] !== 'number';
}

/**
 * The value a destination row shows: the less frequent of the branch's own value and the stop's value. The
 * stop's value counts every trip of the direction (504A and 504B together at King and Bay) and the branch's
 * route-wide value can count trips that don't reach this stop, so taking the larger never overstates.
 * A part-period row shows words instead (null).
 * CIV-3966 (#2153): the stop's value is its figure for the period only (stopPeriodFigure), never the all-day figure standing
 * in for a period with none: NJT 113 "to New York Parkway Exp" runs only in the AM peak at Watchung Ave at E 4th St and read
 * "every 17" at midday from its all-day figure.
 */
export function stopRowHeadway(branch: StopBranch, period: TimePeriod): number | null {
  return stopCardFigure(branch, period, 'row');
}

/** Where a stop-card figure is read: a destination row, the route line's pooled stop value, or the ordering of routes. */
type FigureUse = 'row' | 'line-pool' | 'ordering';

/**
 * The one place the stop-card figure is picked from its three sources: the stop's own figure (stopPeriodFigure, or stopBranchHeadway
 * for ordering), the route row's (branch.rowHeadway) and the Night Service verdict overnight (also branch.rowHeadway, flagged
 * overnightCard). Precedence, once:
 *  1. Overnight with the night verdict (overnightCard): the verdict's number is the whole answer for a row and for ordering,
 *     never the stop's own 2-6 AM departures (CIV-1764); the route line has no pooled number of its own then.
 *  2. A row with part-period words has no number (row); on the line, only where the words come from the measuring stop alone
 *     (poolsWithWords, CIV-3745) does its stop figure still pool.
 *  3. The stop's own figure for the period, never the all-day figure standing in (#2125, CIV-3966): where the stop has one
 *     value but not for this period, the row has no number, nor the route row's in its place (NJT 165 at stop 1273, AM peak).
 *  4. A row takes the less frequent (larger) of the stop's figure and the route row's; either alone when the other is missing.
 *     The route line and ordering read the stop's figure only.
 */
function stopCardFigure(branch: StopBranch, period: TimePeriod, use: FigureUse): number | null {
  if (use === 'ordering') return branch.overnightCard ? branch.rowHeadway ?? null : stopBranchHeadway(branch, period);
  if (use === 'line-pool') return (branch.periodText && !branch.poolsWithWords) || branch.overnightCard ? null : stopPeriodFigure(branch, period);
  if (branch.periodText) return null;
  if (branch.overnightCard) return branch.rowHeadway ?? null;
  const atStop = stopPeriodFigure(branch, period);
  if (atStop == null && stopBranchHeadway(branch, period) != null) return null;
  const own = branch.rowHeadway ?? null;
  if (own == null) return atStop;
  if (atStop == null) return own;
  return Math.max(own, atStop);
}

/** #1667: the low end of the row's range, where the row shows the stop's value and frequencyShown shows a range (CIV-3746). */
export function stopRowRangeLow(branch: StopBranch, period: TimePeriod): number | null {
  const hw = stopRowHeadway(branch, period);
  if (branch.rangeLow == null || hw == null || branch.overnightCard || hw !== stopPeriodFigure(branch, period)) return null;
  return frequencyShown(branch.rangeLow, hw)?.top != null ? branch.rangeLow : null;
}

/**
 * The value on a route's own line: the stop's best value, only where it is better than every destination row
 * (the route's patterns share the stop, so the route comes more often than any one destination); else none.
 */
export function stopRouteLineHeadway(branches: readonly StopBranch[], period: TimePeriod): number | null {
  const numbers = (list: readonly StopBranch[]) => list.map(b => stopRowHeadway(b, period)).filter((hw): hw is number => hw != null);
  // CIV-3745: where every row has words, the rows whose words come only from their measuring stop are compared by their
  // numbers, so the line doesn't go just because they gained words (OC Transpo 6 at Elgin / Queen, PM peak).
  const plain = numbers(branches);
  const rows = plain.length > 0 ? plain : numbers(branches.filter(b => b.poolsWithWords).map(b => ({ ...b, periodText: undefined })));
  // CIV-1764: Overnight has no Shared stretch number of the stop's own (the route card's Overnight is one number).
  const pooledValues = branches.map(b => stopCardFigure(b, period, 'line-pool')).filter((hw): hw is number => hw != null);
  const pooled = pooledValues.length > 0 ? Math.min(...pooledValues) : null;
  return pooled != null && rows.length > 0 && pooled < Math.min(...rows) ? pooled : null;
}

/** The stop's best value across a route's branches, for ordering the stop card's routes. */
export function stopRouteBestHeadway(branches: readonly StopBranch[], period: TimePeriod): number | null {
  const vals = branches.map(b => stopCardFigure(b, period, 'ordering')).filter((h): h is number => h != null);
  return vals.length ? Math.min(...vals) : null;
}

/** Why the stop card leaves a feature's row off (null: it is kept), in the order the reasons are checked. */
export type StopRowSkip =
  | 'route-not-at-stop'
  | 'other-day'
  | 'no-regular-service'
  | 'no-own-service'
  | 'ownless-row'
  | 'unsteady-direction'
  | 'no-figure-at-stop'
  | 'no-matching-stop';

/**
 * #2121 (an agency's ownDeparturesAtStop): a row the origin count drops is kept when its own trips pass the stop at least
 * 3 times in the period and the pipeline published its own value there.
 */
function keptByOwnTripsAtStop(p: ShapeProperties, period: PeriodKey, siblingIds: Set<string>): boolean {
  return p.stopOwnDepartures != null && !stretchRowWithoutOwnTrips(p, period, siblingIds)
    && [...siblingIds].some(id => p.stopOwnPeriodHeadways?.[id]?.[period] != null);
}

/**
 * The one check for every reason a feature gets no row. Called before the stop is matched (no `match`) and again once it is
 * (with `match`). The reasons keep their references: the part-period words of #934 and the kept-line of CIV-3745 (periodText,
 * keepLine) rescue a row from the service reasons only.
 */
function stopRowSkipReason(
  p: ShapeProperties,
  period: TimePeriod,
  c: {
    routeIds: Set<string>;
    day: string;
    periodText?: string;
    keepLine?: boolean;
    trips?: ReturnType<typeof rowTrips>;
    /** #2121: the stop and its siblings, where an agency's ownDeparturesAtStop counts a row's own trips. */
    siblingIds?: Set<string>;
    match?: { stopHw: number | undefined; matchingStopId: string | undefined };
  },
): StopRowSkip | null {
  if (!c.match && c.trips === undefined) {
    if (!p.routeId || !c.routeIds.has(p.routeId)) return 'route-not-at-stop';
    if (p.day !== undefined && p.day !== c.day) return 'other-day';
    return null;
  }
  if (!c.match) {
    const trips = c.trips!;
    if (c.periodText || c.keepLine) return null;
    // #750: no cadence for a period the route card says has no regular cadence.
    if (!hasRegularServiceInPeriod(p, period)) return 'no-regular-service';
    // CIV-1069 (rowTrips): the destination has no service of its own and its value is other headsigns' trips.
    if (trips.noOwnService) return 'no-own-service';
    // #1904: a main or tail row's own trips don't run in the period and the route card gives it no number either.
    if (period !== 'all' && period !== 'overnight' && stretchRowWithoutOwnTrips(p, period as PeriodKey) && branchDisplayPeriodHeadway(p, period) == null
      && !(c.siblingIds && keptByOwnTripsAtStop(p, period as PeriodKey, c.siblingIds))) return 'ownless-row';
    // #962: the card's row reads its unsteady direction's worst wait as no regular service.
    if (unsteadyDirectionFallback(p, period, trips)) return 'unsteady-direction';
    return null;
  }
  if (c.match.stopHw == null && !c.periodText && !c.keepLine) return 'no-figure-at-stop';
  if (!c.match.matchingStopId) return 'no-matching-stop';
  return null;
}

/** Every route that serves the stop (or its siblings) in the day and period, with one branch per direction and destination. */
export function buildStopRoutes({ siblingIdsByAgency, routesByAgency, routePeriodBitsByAgency, layers, day, period, branchReadings = BRANCH_READINGS_ENABLED }: {
  siblingIdsByAgency: Record<string, Set<string>>;
  routesByAgency: Record<string, Set<string>>;
  /** CIV-1052: each route's routePeriodBits at the stop and its siblings (undefined where a stop has no field). */
  routePeriodBitsByAgency?: Record<string, Map<string, Array<number | undefined>>>;
  layers: Record<string, GeoJSON.FeatureCollection>;
  day: string;
  period: TimePeriod;
  /** CIV-1959 B3: a stop on a branch shows its piece's reading, tail words or the no-number words. */
  branchReadings?: boolean;
}): StopRoute[] {
  type Branch = { stopId?: string; rKey: string; headsign: string | null; service: ReturnType<typeof buildRouteStopMetric>; rowHeadway: number | null; directionId: number; periodText?: string; sharedEdge?: { text: string; every: number }; dirKey: string; patterns: number; served: number; overnightCard?: true; rangeLow?: number; poolsWithWords?: true; tripsText?: string };

  const routeMap = new Map<string, { shortName: string; label: RouteLabel; longName: string; agencyName: string; agencySlug: string; routeType?: number; branches: Map<string, Branch> }>();
  // Pooled values at shared stops (CIV-82), so the stop card agrees with the map and route card.
  const sharedIndexBySlug = new Map(Object.entries(layers).map(([slug, fc]) => [slug, buildSharedStopIndex(fc.features)]));
  // Every destination each route's direction has at the stop in the day, whatever the period (CIV-1080).
  const headsignsAtStop = new Map<string, Set<string>>();
  // CIV-1251 row 8: each route-direction's features for the day, for the route card's own Shared stretch decision.
  const directionFeaturesByKey = new Map<string, ShapeProperties[]>();
  // CIV-1764: each route-day's Overnight contract, read only where the route card reads its Overnight row (stretch data).
  const overnightByRoute = new Map<string, { contract: ReturnType<typeof routeContract> } | null>();
  const routeOvernight = (slug: string, fc: GeoJSON.FeatureCollection, p: ShapeProperties) => {
    const key = `${slug}::${p.routeId}::${p.day ?? ''}`;
    if (!overnightByRoute.has(key)) {
      const features = fc.features.map(f => f.properties as unknown as ShapeProperties).filter(x => x.routeId === p.routeId && x.day === p.day && (x as { stopId?: unknown }).stopId == null);
      overnightByRoute.set(key, hasStretchRoles(features) ? { contract: routeContract(features, 'overnight') } : null);
    }
    return overnightByRoute.get(key)!;
  };


  for (const [slug, fc] of Object.entries(layers)) {
    const siblingIds = siblingIdsByAgency[slug] || new Set<string>();
    if (siblingIds.size === 0) continue;

    // Get all routeIds served by any sibling stop in this agency directly from currentStop.routesByAgency
    const routeIds = routesByAgency[slug] || new Set<string>();

    for (const f of fc.features) {
      const p = f.properties as unknown as ShapeProperties;
      if (stopRowSkipReason(p, period, { routeIds, day }) != null) continue;
      const dirKey = `${slug}::${p.routeId}::${(p as any).directionId ?? 0}`;
      if ((p as any).stopId == null) (directionFeaturesByKey.get(dirKey) ?? directionFeaturesByKey.set(dirKey, []).get(dirKey)!).push(p);
      if ([...siblingIds].some(sId => p.stopHeadways?.[sId] != null)) {
        (headsignsAtStop.get(dirKey) ?? headsignsAtStop.set(dirKey, new Set()).get(dirKey)!).add(p.headsign ?? '');
      }
      // #934: a direction the route only runs on one side of the period shows the route card's
      // words ("every 12 min until 9:37 AM") instead of a cadence, at a stop its shape serves.
      // #1228: only where the route card's row has the words too (rowTrips): a destination with no trips of its own
      // in the period never reads its stretch's "from 5:34 AM" (TTC 100 to Pape, weekday overnight).
      // CIV-995 (b): the stop card keeps the row's own trips; only the route card reads the stretch's values.
      // CIV-3128 (#1914): with branch readings, the row's own late start or early end is worded as on the route card
      // (rowOwnEdgeText): TTC 102 "Steeles via Dynamic Dr" reads "every 12 min until 10:20 AM" at midday, not a bare "every 12"
      // for trips that end at 10:20.
      const trips = rowTrips(p, period, { stretch: false });
      const periodText = trips.partPeriod != null ? partPeriodText(p, period) : branchReadings ? rowOwnEdgeText(p, period) : undefined;
      // No cadence at the stop for a period the route card says has no regular cadence (#750), where the
      // destination has no service of its own and its value is other headsigns' trips (CIV-1069, rowTrips), or where the
      // card's row reads its unsteady direction's worst wait as no regular service (#962).
      // #1904: nor where a main or tail row's own trips don't run in the period (the pipeline leaves those rows unmarked, as
      // the route card reads their stretch): the stop card reads own trips, so the row would show every trip passing the stop
      // under one destination's name (TTC 102 midday "to Sheppard every 7" from 12 trips a day). The direction's other trips
      // keep their rows, and the Shared stretch row carries the pooled number.
      // Only a row with no number of its own: one the route card gives a number keeps it.
      // #2121: an agency's ownDeparturesAtStop counts the row's own trips at this stop (stopOwnDepartures), not at their
      // origin: RIPTA 60's W Main Rd trips pass stop 1340 at 06:46, 07:46 and 08:56, but the first leaves its origin before 6.
      // A row kept that way needs its own value there too, so it never reads the stop's pooled one.
      const ownAtStop = period !== 'all' && period !== 'overnight' && branchDisplayPeriodHeadway(p, period) == null
        && stretchRowWithoutOwnTrips(p, period as PeriodKey) && keptByOwnTripsAtStop(p, period as PeriodKey, siblingIds);
      const keepLine = !periodText && branchReadings && keepsLineWithoutWords(p, period);
      if (stopRowSkipReason(p, period, { routeIds, day, periodText, keepLine, trips, siblingIds }) != null) continue;

      // Only include features whose shape actually covers any of the sibling stops.
      // CIV-3734 (#2076, Ryan picked "1"): a station's card is the same whichever platform was clicked. Among the station's
      // stops the row serves, it reads the one with the most frequent value (the order the stops are listed in, which starts
      // at the clicked one, no longer decides): BART Yellow at SFIA evening reads Y10-2's "Shared stretch every 15 min" from
      // either platform.
      let stopHw: number | undefined = undefined;
      let matchingStopId: string | undefined = undefined;
      for (const sId of [...siblingIds].sort()) {
        const service = buildRouteStopMetric(p, sId, sharedIndexBySlug.get(slug));
        const hw = metricValueForPeriod(service, period);
        if (hw != null ? stopHw == null || hw < stopHw : !matchingStopId && (periodText || keepLine) && p.stopHeadways?.[sId] != null) {
          stopHw = hw ?? undefined;
          matchingStopId = sId;
        }
      }
      if (stopRowSkipReason(p, period, { routeIds, day, periodText, keepLine, trips, match: { stopHw, matchingStopId } }) != null || !matchingStopId) continue;
      // CIV-3861: whether this pattern has trips at the stop in the period; a row none of whose patterns do is left off below.
      // Overnight on night-verdict data reads the route card's row instead (CIV-1764).
      const served = periodText || keepLine || (period === 'overnight' && p.directionFilterHeadwayByPeriod !== undefined) || !noTripsAtStopInPeriod(p, matchingStopId, period) ? 1 : 0;

      const dirId = (p as any).directionId ?? 0;
      const facts = buildRouteFacts(p, slug);
      const routeShortName = facts.shortName;
      if (!routeMap.has(routeShortName)) {
        routeMap.set(routeShortName, {
          shortName: routeShortName,
          label: facts.label,
          longName: facts.longName || '',
          agencyName: agencyNames(facts.agencyName).name,
          agencySlug: slug,
          routeType: facts.routeType,
          branches: new Map(),
        });
      }
      const entry = routeMap.get(routeShortName)!;
      const branchKey = `${dirId}::${p.headsign ?? ''}`;
      // CIV-1764: Overnight reads the route card's Overnight row (the night verdict) where the data carries it, as the card does.
      const overnight = period === 'overnight' && p.directionFilterHeadwayByPeriod !== undefined ? routeOvernight(slug, fc, p) : null;
      // Prefer stop-specific headway over feature headway; keep the best (lowest) when deduping.
      const service = buildRouteStopMetric(p, matchingStopId, sharedIndexBySlug.get(slug));
      // #1667: the range's low end only where the stop shows its own published value (not a shared-stretch pooled one).
      const rangeLow = period !== 'all' && metricValueForPeriod(service, period) === p.stopPeriodHeadways?.[matchingStopId]?.[period]
        ? p.stopPeriodRangeLows?.[matchingStopId]?.[period] ?? undefined : undefined;
      const standIn = headlineStandIn(p);
      const newHeadway = service.value ?? standIn;
      const existing = entry.branches.get(branchKey);
      const patterns = (existing?.patterns ?? 0) + 1;
      const servedPatterns = (existing?.served ?? 0) + served;
      if (existing) { existing.patterns = patterns; existing.served = servedPatterns; }
      if (!existing || (newHeadway != null && (existing.service.value == null || newHeadway < existing.service.value))) {
        entry.branches.set(branchKey, {
          rKey: facts.key,
          headsign: p.headsign ?? null,
          service: service.value == null && standIn != null && !periodText
            ? { ...service, value: standIn, provenance: 'all-day-summary' }
            : service,
          // A destination row says how often that destination comes (CIV-918): the branch's own value, the
          // same number its row on the route card shows. The stop's value counts every trip of the
          // direction (504A and 504B together at King and Bay), so it would overstate a destination.
          // #2121: a row kept by its own trips at the stop reads those trips there (RIPTA 60 W Main Rd, not the stop's pooled 31).
          rowHeadway: overnight ? overnightRowNumber(p, overnight.contract)
            : ownAtStop ? p.stopOwnPeriodHeadways?.[matchingStopId]?.[period as PeriodKey]
              ?? Math.min(...[...siblingIds].map(id => p.stopOwnPeriodHeadways?.[id]?.[period as PeriodKey] ?? Infinity))
            : branchDisplayPeriodHeadway(p, period),
          directionId: dirId,
          ...(overnight ? { overnightCard: true as const } : {}),
          // The card's Overnight row has no part-period words (DECISIONS 2026-10-31), so neither does the stop's.
          ...(periodText && !overnight ? { periodText } : {}),
          ...(periodText && !overnight && trips.partPeriod == null && lastStopEdgeText(p, period) == null ? { poolsWithWords: true as const } : {}),
          stopId: matchingStopId,
          ...(period !== 'all' ? { tripsText: keptRowWords(p, period, noNumberRowLabel({ nightView: false })) } : {}),
          dirKey,
          patterns,
          served: servedPatterns,
          ...(rangeLow != null ? { rangeLow } : {}),
        });
      }
    }
  }
  // CIV-1251 row 8: the Shared stretch row's time where the route card shows it (routeCardSharedStretchEdge, the card's own
  // decision), at a stop on the shared stretch (two or more of the direction's destinations serve it), so the same time is
  // never on two lines.
  const sharedEdgeByKey = new Map<string, ReturnType<typeof routeCardSharedStretchEdge>>();
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      if (!sharedEdgeByKey.has(b.dirKey)) {
        const features = directionFeaturesByKey.get(b.dirKey) ?? [];
        sharedEdgeByKey.set(b.dirKey, (headsignsAtStop.get(b.dirKey)?.size ?? 0) >= 2 ? routeCardSharedStretchEdge(features, b.directionId, period) : undefined);
      }
      const edge = sharedEdgeByKey.get(b.dirKey);
      if (edge && !b.overnightCard) b.sharedEdge = { text: periodEdgeText(edge), every: edge.every };
    }
  }
  // CIV-1959 B3 (BRANCH_READINGS_ENABLED): a stop on a branch shows its own piece, never the trunk's figure.
  if (branchReadings && period !== 'all') {
    for (const entry of routeMap.values()) {
      for (const b of entry.branches.values()) {
        const reading = b.stopId ? stopBranchReading(directionFeaturesByKey.get(b.dirKey), b.stopId, period) : null;
        if (!reading) continue;
        if (reading.periodText != null) { b.periodText = reading.periodText; b.rowHeadway = null; delete b.poolsWithWords; }
        else if (reading.rowHeadway != null) b.rowHeadway = reading.rowHeadway;
      }
    }
  }
  // Two patterns to one destination (TTC 29's two northbound trips to Wilson, from either loop) are one row, and
  // each pattern's own value counts only half its trips (CIV-1080). Where the direction has no other destination at
  // the stop, every trip of the direction there goes to it, so the row is the stop's own pooled value.
  // CIV-3910 (#2138): never the Overnight row, whose number is the route's Night Service number (CIV-1764), not a pattern's
  // own trips; nulling it dropped Overnight from SFMTA 38 to Transit Center at Geary & St Joseph's.
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      const only = headsignsAtStop.get(b.dirKey);
      if (b.patterns > 1 && !b.periodText && !b.overnightCard && only?.size === 1 && only.has(b.headsign ?? '')) b.rowHeadway = null;
    }
  }
  // CIV-3861: a destination none of whose patterns has trips at the stop in the period gets no row (Ryan, 2026-11-03: a route
  // with no trips here in the period is left off the card). Older data passes the route's own service check: Sonoma County 20
  // at Santa Rosa Transit Mall read "every 60" late and overnight with no buses. The other rows read exactly as before, and so
  // does every Shared stretch line: where leaving a row off would change or drop a direction's line (the card's, with its two-row
  // test, or the route's), the rows stay as they are (CTA 146 toward Solidarity Dr at Roosevelt, midday, keeps "every 10").
  const directionLine = (list: Branch[]) => (list.length > 1 ? stopRouteLineHeadway(list as StopBranch[], period) : null);
  const routeLine = (list: Branch[]) => (list.length > 0 ? stopRouteLineHeadway(list as StopBranch[], period) : null);
  for (const [name, entry] of routeMap) {
    const all = [...entry.branches.values()];
    if (!all.some(b => b.served === 0)) continue;
    const kept = all.filter(b => {
      if (b.served > 0) return true;
      const dir = all.filter(x => x.directionId === b.directionId);
      const dirServed = dir.filter(x => x.served > 0);
      return directionLine(dir) !== directionLine(dirServed) || routeLine(dir) !== routeLine(dirServed);
    });
    const final = kept.length < all.length && routeLine(kept) !== routeLine(all) ? all : kept;
    for (const [key, b] of entry.branches) if (!final.includes(b)) entry.branches.delete(key);
    if (entry.branches.size === 0) routeMap.delete(name);
  }
  // A route that serves the stop but has no trips here in the whole period is left off the card (Ryan, 2026-11-03,
  // reversing CIV-1052's "No trips from" row); if none of the stop's routes run, the card shows N35.
  // #1278: the stop's own route with trips here in the period that got no row (#750: no number in the period) is listed
  // with the route card's words for the period, where every stop point proves the trips (TTC 110 Sunday AM, 7:52 first trip),
  // or with "Irregular" where the card has no words for it (CIV-3747).
  const noNumber = new Map<string, StopRoute>();
  if (period !== 'all') {
    for (const [slug, fc] of Object.entries(layers)) {
      const bitsByRoute = routePeriodBitsByAgency?.[slug];
      if (!bitsByRoute) continue;
      for (const rid of routesByAgency[slug] ?? []) {
        if (noTripsInPeriod(bitsByRoute.get(rid) ?? [], day as DayType, period as PeriodKey) !== false) continue;
        const features = fc.features
          .map(f => f.properties as unknown as ShapeProperties)
          .filter(p => (p as any).stopId == null && p.routeId === rid && p.day === day);
        if (features.length === 0) continue;
        const facts = buildRouteFacts(features[0], slug);
        if (routeMap.has(facts.shortName) || noNumber.has(facts.shortName)) continue;
        // CIV-3747 (DECISIONS 2026-11-27, CIV-3136: every card row with no number reads "Irregular"): where the route card has
        // no words for it (another stop or direction gives it a number), the route still runs here in the period, so it is
        // listed with the card's no-number label, never left off (AC Transit 696 at Broadway & College Av, weekday midday,
        // read "No routes stop here").
        const text = routeCardNoNumberWords(features, period) ?? noNumberRowLabel({ nightView: false });
        noNumber.set(facts.shortName, {
          shortName: facts.shortName,
          label: facts.label,
          longName: facts.longName || '',
          agencyName: agencyNames(facts.agencyName).name,
          agencySlug: slug,
          routeType: facts.routeType,
          branches: [],
          noNumber: { rKey: facts.key, text },
        });
      }
    }
  }
  return [...Array.from(routeMap.entries())
    .sort(([a], [b]) => compareRouteNumber(a, b))
    .map(([, v]) => ({
      shortName: v.shortName,
      label: v.label,
      longName: v.longName,
      agencyName: v.agencyName,
      agencySlug: v.agencySlug,
      routeType: v.routeType,
      branches: Array.from(v.branches.values())
        .sort((a, b) => a.directionId - b.directionId || (a.service.value ?? Infinity) - (b.service.value ?? Infinity))
        .map(b => ({ rKey: b.rKey, headsign: b.headsign, service: b.service, rowHeadway: b.rowHeadway, directionId: b.directionId, ...(b.periodText ? { periodText: b.periodText } : {}), ...(b.sharedEdge ? { sharedEdge: b.sharedEdge } : {}), ...(b.overnightCard ? { overnightCard: b.overnightCard } : {}), ...(b.rangeLow != null ? { rangeLow: b.rangeLow } : {}), ...(b.poolsWithWords ? { poolsWithWords: b.poolsWithWords } : {}), ...(b.tripsText ? { tripsText: b.tripsText } : {}) })),
    })), ...[...noNumber.values()].sort((a, b) => compareRouteNumber(a.shortName, b.shortName))];
}

/**
 * The agencies a stop card names: those of its listed routes, in order; where no route runs in the period (N35,
 * CIV-1310), the clicked stop's own agency, so the card still says whose stop it is.
 */
export function stopCardAgencies(
  routes: ReadonlyArray<Pick<StopRoute, 'agencyName'>>,
  selectedStop: string | null,
  agencies: ReadonlyArray<Parameters<typeof agencyNames>[0] & { slug: string }>,
): string[] {
  const names = [...new Set(routes.map(r => r.agencyName))];
  if (names.length > 0 || !selectedStop) return names;
  const own = agencies.find(a => a.slug === selectedStop.split('::')[0]);
  return own ? [agencyNames(own).name] : [];
}

/**
 * CIV-3128 (#1914): the route card's words for a row whose own trips start or stop inside the period (its rowPeriodEdge, CIV-1959
 * B3 follow-up), as the card reads them (rowTrips with branch readings, or the piece treatment rowOwnTreatment). Only the from /
 * until words: the card's other own-trip words (one gap) say nothing a bare number overstates, so the stop card keeps its number.
 */
export function rowOwnEdgeText(p: ShapeProperties, period: TimePeriod): string | undefined {
  if (period === 'all') return undefined;
  // CIV-3745 (#2078): a main or tail row reads its own trips' edge at its measuring stop, where the data has it, not at its
  // last stop, which short-turning trips never reach (KCM 7 toward Downtown at Rainier Ave S & S Andover St, weekday PM peak:
  // "every 11 min until 5:51 PM, then every 19 min" where every 8 pass).
  const atMeasuringStop = measuringStopEdges(p);
  if (atMeasuringStop) {
    const own = atMeasuringStop[period];
    return own && (own.from != null || own.until != null) ? periodEdgeText(own) : undefined;
  }
  return lastStopEdgeText(p, period);
}

const measuringStopEdges = (p: ShapeProperties) => (p as { rowMeasuringStopEdge?: ShapeProperties['rowPeriodEdge'] }).rowMeasuringStopEdge;

/**
 * CIV-3745 (manager pick 1, 2026-12-01: a route never vanishes from a stop it serves): a row the stop card used to list only
 * because its last stop had from / until words, and whose measuring stop has none, keeps its line with its plain number.
 */
export function keepsLineWithoutWords(p: ShapeProperties, period: TimePeriod): boolean {
  return period !== 'all' && measuringStopEdges(p) != null && rowOwnEdgeText(p, period) == null && lastStopEdgeText(p, period) != null;
}

/** The row's own from / until words at its last stop (rowPeriodEdge), as the route card words them. */
function lastStopEdgeText(p: ShapeProperties, period: TimePeriod): string | undefined {
  if (period === 'all') return undefined;
  const edge = p.rowPeriodEdge?.[period];
  if (!edge || (edge.from == null && edge.until == null)) return undefined;
  const card = rowTrips(p, period, { stretch: false, branchReadings: true });
  if (card.partPeriod != null) return card.partPeriod === periodEdgeText(edge) ? card.partPeriod : undefined;
  const own = rowOwnTreatment(p, period);
  return own?.t === 'tail' ? periodEdgeText(own) : undefined;
}
