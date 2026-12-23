import type { ShapeProperties, TimePeriod } from './cardTypes';
import { branchDisplayPeriodHeadway, buildRouteFacts, buildRouteStopMetric, metricValueForPeriod, type HeadwayMetric, type RouteLabel } from './routeFacts';
import { buildSharedStopIndex } from './sharedStops';
import { partPeriodText, periodEdgeText, type PeriodEdge } from './effectiveHeadway';
import { stopBranchReading } from './branchReadings';
import { BRANCH_READINGS_ENABLED } from './rules/flags';
import { noNumberRowLabel } from './noticeCopy';
import { routeCardSharedStretchEdge } from './routeCardRows';
import { hasRegularServiceInPeriod, hasStretchRoles, routeContract } from './stretchCard';
import { overnightRowNumber } from './routeCardRowValue';
import { ownOvernightTripsAt } from './stopOvernightOwn';
import { agencyNames } from './agencyName';
import { rowRuleWords, rowTrips, unsteadyDirectionFallback } from './rowTrips';
import { compareRouteNumber } from './sortCompare';
import { noTripsInPeriod } from './stopRoutePeriods';
import { routeCardNoNumberWords } from './routeCardNotices';
import type { DayType } from './dayTypes';
import type { PeriodKey } from './config';
import { frequencyShown } from './frequencyDisplay';
import { ownDeparturesInPeriod, stretchRowWithoutOwnTrips } from './ownDepartures';
import { keptRowWords, loneTripWords } from './keptRowWords';
import { rowStretch } from './measuringStop';
import { MIN_SCHEDULE_DEPARTURES } from './rules/frequency';
import { fewOwnTripsAtStop, keptByOwnTripsAtStop, noRowBusesLeave, variantOwnTripsRow } from './stopOwnTripsRows';
import { edgeHasTimes } from './periodEdge';
import { estimatedMinutesOfWords, keepsLineWithoutWords, lastStopEdgeText, measuringStopEdges, rowOwnEdgeAtStop, rowOwnWordsAtStop, rowOwnEdgeText, stopOwnEdgeText, stopPeriodEdge, substituteEdgeText, withLoneEdges } from './stopEdgeWords';

/**
 * The stop card's routes and destination rows, and the rule for the frequency each row shows (CIV-997). One
 * place, with tests, so the stop card never states a destination as more frequent than it is (CIV-918).
 */

export interface StopBranch {
  rKey: string;
  headsign: string | null;
  /** CIV-5426 (#1623): the row's last stop (its end stop where set), for a destination where the feed's headsign names none. */
  endStopId?: string;
  /** CIV-5426: that stop's name where the layer has it (the map's stop points), so the card can name the destination. */
  endStopName?: string;
  /** The route's departures at the stop, pooled across its patterns where they share it (CIV-82). */
  service: HeadwayMetric;
  /** The branch's own value for the period, as its route card row shows it (CIV-918). */
  rowHeadway?: number | null;
  directionId: number;
  /** #934: part-period wording shown in place of a number, as on the route card's row. */
  periodText?: string;
  estimatedMinutes?: readonly number[]; // CIV-6221: periodText's clock times Atlas worked out (minutes); the card marks these 'about'
  /**
   * CIV-1251 row 8: where the stop is on the direction's shared stretch (two or more of its destinations serve it) and that
   * stretch starts late or ends early, its own words and spacing for the stop card's Shared stretch row, as the route card.
   */
  sharedEdge?: { text: string; every: number; /** CIV-6221: as estimatedMinutes, for the text. */ estimated?: readonly number[] };
  /**
   * CIV-1764 (DECISIONS 2026-10-31, #1267): Overnight on data with the night verdict. The row shows exactly what the route card's
   * Overnight row shows (rowHeadway: the route's Night Service number on a lit row of a passing direction, else none), never the
   * stop's own 2-6 AM departures, so the stop card cannot say "every 71" beside Night Service 30 (TTC 301).
   */
  overnightCard?: true;
  /** CIV-3928: the stop's value counts only this destination's buses (RouteProperties.stopValuesOwnDestination). */
  ownDestinationStop?: true;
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
  /** CIV-6794: the row's words are its own number with its own from / until time added, so the number still counts in the route line's figure. */
  wordsAddTime?: true;
  /**
   * The row's trips in the period and their hours ("2 trips from 9–11 AM"), read where the row has no figure then (CIV-3966,
   * Ryan 2026-12-04 picked 1), in the route card's kept-row words; the no-number word where it has no trips by hour.
   */
  tripsText?: string;
  /**
   * CIV-4832 B (Ryan, 2026-12-09, picked 1): the row's number is its own buses at this stop (stopOwnTripsFigure), alone: never
   * the route row's figure or the stop's pooled one in its place, so a row with too few buses here has no number.
   */
  ownTripsAtStop?: true;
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
  // CIV-4841: the stop-edges file says the row has no trips at this stop in the period.
  if (p.stopPeriodEdges?.[stopId]?.[period as PeriodKey]?.[2] === 0) return true;
  // CIV-5006 (#1544): the row's own destination's buses at this stop (CIV-4832 B, stopOwnDepartures) number none in the period
  // (Winnipeg BLUE to Downtown at stop 60029 read "16 trips from 6–9 AM" from its trips elsewhere on the route).
  const own = p.stopOwnDepartures?.[stopId];
  if (own != null && period !== 'overnight' && !((own[period as PeriodKey] ?? 0) > 0)) return true;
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
  if (use === 'line-pool') return (branch.periodText && !branch.poolsWithWords && !branch.wordsAddTime) || branch.overnightCard ? null : stopPeriodFigure(branch, period);
  if (branch.periodText) return null;
  if (branch.overnightCard) return branch.rowHeadway ?? null;
  if (branch.ownTripsAtStop) return branch.rowHeadway ?? null;
  const atStop = stopPeriodFigure(branch, period);
  if (atStop == null && stopBranchHeadway(branch, period) != null) return null;
  // CIV-3928 (NJ Transit only): a stop value that counts only the row's own destination shows, even below the row's own
  // figure: NJT 40 "North Arlington" at stop 2240, AM peak, every 35 (6 buses board there), not its own trips' 37.
  if (branch.ownDestinationStop && atStop != null) return atStop;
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

/** The row's number for comparing rows: a row whose words only add its own time to it (wordsAddTime) still has one. */
function stopRowNumber(branch: StopBranch, period: TimePeriod): number | null {
  return stopRowHeadway(branch.wordsAddTime ? { ...branch, periodText: undefined } : branch, period);
}

/**
 * The value on a route's own line: the stop's best value, only where it is better than every destination row
 * (the route's patterns share the stop, so the route comes more often than any one destination); else none.
 */
export function stopRouteLineHeadway(branches: readonly StopBranch[], period: TimePeriod): number | null {
  const numbers = (list: readonly StopBranch[]) => list.map(b => stopRowNumber(b, period)).filter((hw): hw is number => hw != null);
  // CIV-3745: where every row has words, the rows whose words come only from their measuring stop are compared by their
  // numbers, so the line doesn't go just because they gained words (OC Transpo 6 at Elgin / Queen, PM peak).
  const plain = numbers(branches);
  const rows = plain.length > 0 ? plain : numbers(branches.filter(b => b.poolsWithWords).map(b => ({ ...b, periodText: undefined })));
  // CIV-1764: Overnight has no Shared stretch number of the stop's own (the route card's Overnight is one number).
  const pooledValues = branches.map(b => stopCardFigure(b, period, 'line-pool')).filter((hw): hw is number => hw != null);
  const pooled = pooledValues.length > 0 ? Math.min(...pooledValues) : null;
  return pooled != null && rows.length > 0 && pooled < Math.min(...rows) ? pooled : null;
}

/**
 * CIV-5163 (Atlas-Internal#1594): the scheduled gap between any of a route's trips one way at a stop, for judging live gaps:
 * the route line's figure, or where the card shows its destination rows alone because the stop's own value is no better than
 * the best row (TTC 504 east at King & Spadina, PM peak: Distillery every 5, Broadview every 10, the stop every 5), that stop
 * value, which counts every trip there. Null where the stop has no value of its own.
 */
export function stopRouteDirectionGap(branches: readonly StopBranch[], period: TimePeriod): number | null {
  if (branches.length === 1) return stopRowNumber(branches[0], period);
  const line = stopRouteLineHeadway(branches, period);
  if (line != null) return line;
  const pooled = branches.map(b => stopCardFigure(b, period, 'line-pool')).filter((hw): hw is number => hw != null);
  return pooled.length ? Math.min(...pooled) : null;
}

/** The stop's best value across a route's branches, for ordering the stop card's routes. */
export function stopRouteBestHeadway(branches: readonly StopBranch[], period: TimePeriod): number | null {
  const vals = branches.map(b => stopCardFigure(b, period, 'ordering')).filter((h): h is number => h != null);
  return vals.length ? Math.min(...vals) : null;
}

/**
 * CIV-4832 B (Ryan, 2026-12-09, picked 1: "Stop card rows read their own buses at that stop, with a number only when 3 or
 * more buses come there"): the row's number from its own destination's buses at the stop in the period (stopOwnDepartures,
 * stopOwnPeriodHeadways); undefined where the data has no own count at the stop (older data keeps the route row's figure).
 * The minimum is the settled one (MIN_SCHEDULE_DEPARTURES: "A value needs 3 departures", #571, CIV-321), as Ryan's words say;
 * the route card's CIV-2232 4-trip minimum for waits over an hour is not applied here (not in his pick).
 */
export function stopOwnTripsFigure(p: ShapeProperties, stopId: string, period: TimePeriod): number | null | undefined {
  if (period === 'all' || period === 'overnight') return undefined;
  const counts = p.stopOwnDepartures?.[stopId];
  if (counts == null) return undefined;
  const key = period as PeriodKey;
  const trips = counts[key] ?? 0;
  const hw = p.stopOwnPeriodHeadways?.[stopId]?.[key];
  return trips < MIN_SCHEDULE_DEPARTURES || typeof hw !== 'number' ? null : hw;
}

/** The row's own buses at the stop in the period: 0 where the stop has counts and none in this period; undefined where it has no counts. */
function ownTripsAtStop(p: ShapeProperties, stopId: string, period: PeriodKey): number | undefined {
  const counts = p.stopOwnDepartures?.[stopId];
  return counts == null ? undefined : counts[period] ?? 0;
}

/**
 * CIV-5405: the data counts the row's own buses at the stop, or its first and last bus there, and has none in the period at any of
 * the stop's points the row serves. Firm, unlike noTripsAtStopInPeriod's older-data guess, so no words keep the row: CTA 125 to
 * Mies Van Der Rohe & Pearson at stop 4626, weekday midday, read "every 16 min until 9:33 AM" where only Chestnut's buses come.
 */
function noOwnTripsHere(p: ShapeProperties, period: TimePeriod, siblingIds: ReadonlySet<string>): boolean {
  if (period === 'all' || period === 'overnight') return false;
  const here = [...siblingIds].filter(id => p.stopHeadways?.[id] != null);
  return here.length > 0 && here.every(id => (ownTripsAtStop(p, id, period as PeriodKey) ?? p.stopPeriodEdges?.[id]?.[period as PeriodKey]?.[2]) === 0);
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
    /** #2121: the stop and its siblings, where every agency counts a row's own trips. */
    siblingIds?: Set<string>;
    /** CIV-6578: a destination kept by its own buses at the stop where its direction has no other row (variantOwnTripsRow). */
    ownTripsVariant?: boolean;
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
    if (c.periodText || c.keepLine || fewOwnTripsAtStop(p, period, c.siblingIds)) return null;
    // #750: no cadence for a period the route card says has no regular cadence.
    if (!hasRegularServiceInPeriod(p, period)) return 'no-regular-service';
    // CIV-1069 (rowTrips): the destination has no service of its own and its value is other headsigns' trips.
    if (trips.noOwnService && !c.ownTripsVariant) return 'no-own-service';
    // #1904: a main or tail row's own trips don't run in the period and the route card gives it no number either.
    if (period !== 'all' && period !== 'overnight' && stretchRowWithoutOwnTrips(p, period as PeriodKey) && branchDisplayPeriodHeadway(p, period) == null
      && !(c.siblingIds && keptByOwnTripsAtStop(p, period as PeriodKey, c.siblingIds))) return 'ownless-row';
    // #962: the card's row reads its unsteady direction's worst wait as no regular service.
    if (unsteadyDirectionFallback(p, period, trips)) return 'unsteady-direction';
    return null;
  }
  if (c.match.stopHw == null && !c.periodText && !c.keepLine && !fewOwnTripsAtStop(p, period, c.siblingIds)
    && !(c.match.matchingStopId && ownOvernightTripsAt(p, period, c.match.matchingStopId))) return 'no-figure-at-stop';
  if (!c.match.matchingStopId) return 'no-matching-stop';
  return null;
}

/** CIV-3852: a destination's own departures at a stop replace the row's figure only when they come at most this share of its wait. */
const TOWARD_MORE_OFTEN_BY = 0.8;

/** CIV-4537: one route direction's destination, the unit a stop's lone trips are counted under. */
/** A stop card route's names and agency, the same for its rows and its no-number line (CIV-5212). */
const stopRouteHead = (slug: string, facts: ReturnType<typeof buildRouteFacts>) => ({
  shortName: facts.shortName,
  label: facts.label,
  longName: facts.longName || '',
  agencyName: agencyNames(facts.agencyName).name,
  agencySlug: slug,
  routeType: facts.routeType,
});

const loneKey = (slug: string, p: ShapeProperties) => `${slug}::${p.routeId}::${(p as any).directionId ?? 0}::${p.headsign ?? ''}`;

/** A stop-card row as buildStopRoutes builds it (CIV-5640: top level so each stage can be its own function). */
type Branch = { stopId?: string; rKey: string; headsign: string | null; service: ReturnType<typeof buildRouteStopMetric>; rowHeadway: number | null; directionId: number; periodText?: string; estimatedMinutes?: readonly number[]; sharedEdge?: { text: string; every: number; estimated?: readonly number[] }; dirKey: string; patterns: number; served: number; overnightCard?: true; ownDestinationStop?: true; rangeLow?: number; poolsWithWords?: true; wordsAddTime?: true; ownEdge?: PeriodEdge; tripsText?: string; toward?: number; trips?: number; ownTripsAtStop?: true; endStopId?: string };
/** buildStopRoutes' routes by name, each with its rows by destination. */
type RouteMap = Map<string, { shortName: string; label: RouteLabel; longName: string; agencyName: string; agencySlug: string; routeType?: number; branches: Map<string, Branch> }>;

/**
 * CIV-1251 row 8: the Shared stretch row's time where the route card shows it (routeCardSharedStretchEdge, the card's own
 * decision), at a stop on the shared stretch (two or more of the direction's destinations serve it), so the same time is
 * never on two lines.
 */
function stampSharedEdges(routeMap: RouteMap, directionFeaturesByKey: Map<string, ShapeProperties[]>, headsignsAtStop: Map<string, Set<string>>, period: TimePeriod): void {
  const sharedEdgeByKey = new Map<string, ReturnType<typeof routeCardSharedStretchEdge>>();
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      if (!sharedEdgeByKey.has(b.dirKey)) {
        const features = directionFeaturesByKey.get(b.dirKey) ?? [];
        sharedEdgeByKey.set(b.dirKey, (headsignsAtStop.get(b.dirKey)?.size ?? 0) >= 2 ? routeCardSharedStretchEdge(features, b.directionId, period) : undefined);
      }
      const edge = sharedEdgeByKey.get(b.dirKey);
      if (edge && !b.overnightCard) b.sharedEdge = { text: periodEdgeText(edge), every: edge.every, ...(edge.est?.length ? { estimated: edge.est } : {}) };
    }
  }
}

/**
 * CIV-6794: a row left with a bare number gets its own from / until (Branch.ownEdge), only where those words give the same number and the row
 * shows no range: it adds a time and moves no figure. Never a row of several patterns with trips here: the time is one
 * pattern's, and another's buses may run outside it.
 */
function addOwnTimes(routeMap: RouteMap, period: TimePeriod): void {
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      if (!b.ownEdge || b.served > 1 || b.periodText || stopRowHeadway(b, period) !== b.ownEdge.every || stopRowRangeLow(b, period) != null) continue;
      b.periodText = periodEdgeText(b.ownEdge);
      b.wordsAddTime = true;
      if (b.ownEdge.est?.length) b.estimatedMinutes = b.ownEdge.est;
    }
  }
}

/** CIV-1959 B3 (BRANCH_READINGS_ENABLED): a stop on a branch shows its own piece, never the trunk's figure. */
function applyBranchReadings(routeMap: RouteMap, directionFeaturesByKey: Map<string, ShapeProperties[]>, period: TimePeriod): void {
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      const reading = b.stopId ? stopBranchReading(directionFeaturesByKey.get(b.dirKey), b.stopId, period) : null;
      if (!reading) continue;
      if (reading.periodText != null) { b.periodText = reading.periodText; b.rowHeadway = null; delete b.poolsWithWords; }
      else if (reading.rowHeadway != null && !b.ownTripsAtStop) b.rowHeadway = reading.rowHeadway;
    }
  }
}

/**
 * Two patterns to one destination (TTC 29's two northbound trips to Wilson, from either loop) are one row, and
 * each pattern's own value counts only half its trips (CIV-1080). Where the direction has no other destination at
 * the stop, every trip of the direction there goes to it, so the row is the stop's own pooled value.
 * CIV-3910 (#2138): never the Overnight row, whose number is the route's Night Service number (CIV-1764), not a pattern's
 * own trips; nulling it dropped Overnight from SFMTA 38 to Transit Center at Geary & St Joseph's.
 */
function poolOneDestinationRows(routeMap: RouteMap, headsignsAtStop: Map<string, Set<string>>, period: TimePeriod): void {
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      const only = headsignsAtStop.get(b.dirKey);
      // A row whose destination's departures at the stop come at least a fifth more often than its own figure reads them (LA Metro 108
      // toward Passons / Slauson, Sunday AM peak: 9 trips every 20 at the stop, the row's own pattern value 43), where the data
      // carries them, sole destination or not; a smaller gap is only two ways of counting the same trips.
      if (b.toward != null && !b.periodText && !b.overnightCard && b.rowHeadway != null && b.toward <= b.rowHeadway * TOWARD_MORE_OFTEN_BY) b.rowHeadway = b.toward;
      // CIV-4832 B: a one-pattern row reading its own buses at the stop already counts its destination's trips, so only the
      // fifth-shorter rule above (CIV-3852) changes it. A row merged from several patterns doesn't: the stop's own counts are per
      // pattern, so it read one pattern's buses (RIPTA 20 at Elmwood & Reservoir: every 30/40/30 while its trips there run every
      // 15/20/15; CIV-3852, #2109).
      if (b.ownTripsAtStop && b.patterns === 1) continue;
      if (b.patterns > 1 && !b.periodText && !b.overnightCard && only?.size === 1 && only.has(b.headsign ?? '')) {
        // #2109 (CIV-3852): only the departures that go to this destination where the data says which those are (short turns
        // before it left out); older data reads every trip at the stop.
        b.rowHeadway = b.toward ?? (b.ownTripsAtStop ? stopPeriodFigure(b, period) : null);
      }
    }
  }
}

/**
 * CIV-3861: a destination none of whose patterns has trips at the stop in the period gets no row (Ryan, 2026-11-03: a route
 * with no trips here in the period is left off the card). Older data passes the route's own service check: Sonoma County 20
 * at Santa Rosa Transit Mall read "every 60" late and overnight with no buses. The other rows read exactly as before, and so
 * does every Shared stretch line: where leaving a row off would change or drop a direction's line (the card's, with its two-row
 * test, or the route's), the rows stay as they are (CTA 146 toward Solidarity Dr at Roosevelt, midday, keeps "every 10").
 */
function dropUnservedRows(routeMap: RouteMap, period: TimePeriod): void {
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

  const routeMap: RouteMap = new Map();
  /** A route's entry in routeMap, made on first use (CIV-5212: the pattern rows and the lone-trip rows share it). */
  const routeEntry = (slug: string, facts: ReturnType<typeof buildRouteFacts>) => {
    let entry = routeMap.get(facts.shortName);
    if (!entry) {
      entry = { ...stopRouteHead(slug, facts), branches: new Map() };
      routeMap.set(facts.shortName, entry);
    }
    return entry;
  };
  // Pooled values at shared stops (CIV-82), so the stop card agrees with the map and route card.
  // CIV-5426 (#1623): the layers' stop points by id, to name a row's end stop where its headsign names no place (MiWay's 1xx
  // express routes, published with none, were dropped from the stop card for want of a label). Never the card's own stop.
  const stopNameBySlug = new Map(Object.entries(layers).map(([slug, fc]) => [slug, new Map(fc.features
    .filter(f => f.geometry?.type === 'Point' && (f.properties as { stopId?: unknown })?.stopId != null)
    .map(f => [String((f.properties as { stopId: unknown }).stopId), String((f.properties as { stopName?: unknown }).stopName ?? '')] as const))]));
  const endName = (slug: string, id: string) => {
    const name = siblingIdsByAgency[slug]?.has(id) ? '' : stopNameBySlug.get(slug)?.get(id) ?? '';
    return name ? { endStopName: name } : {};
  };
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

  // CIV-4537 (Ryan: "A trip that runs alone on its pattern that day never sets a route's frequency; it still shows as the first or
  // last trip and at its stops"): each route direction's lone trips at the stop (RouteProperties.stopLoneDepartures), by
  // destination. CIV-4659: the pipeline already counts them in the row's own stop figures (stopPeriodHeadways and the rest), so
  // they join only the trip words a row with no figure reads (StopRouteGroup shows the words only then), never a figure here.
  const lone = new Map<string, { slug: string; p: ShapeProperties; stopId: string; minutes: Set<number> }>();
  if (period !== 'all') {
    for (const [slug, fc] of Object.entries(layers)) {
      const siblingIds = siblingIdsByAgency[slug] || new Set<string>();
      const routeIds = routesByAgency[slug] || new Set<string>();
      for (const f of fc.features) {
        const p = f.properties as unknown as ShapeProperties;
        if (!p.stopLoneDepartures || stopRowSkipReason(p, period, { routeIds, day }) != null) continue;
        for (const sId of [...siblingIds].sort()) {
          const minutes = p.stopLoneDepartures[sId];
          if (!minutes?.length) continue;
          const key = loneKey(slug, p);
          const entry = lone.get(key) ?? lone.set(key, { slug, p, stopId: sId, minutes: new Set() }).get(key)!;
          for (const m of minutes) entry.minutes.add(m);
        }
      }
    }
  }

  for (const [slug, fc] of Object.entries(layers)) {
    const siblingIds = siblingIdsByAgency[slug] || new Set<string>();
    if (siblingIds.size === 0) continue;

    // Get all routeIds served by any sibling stop in this agency directly from currentStop.routesByAgency
    const routeIds = routesByAgency[slug] || new Set<string>();

    // #2121: a row kept only by its own trips at the stop (ownAtStop below) is read after every other feature, and only
    // where its destination has no row yet: it adds a row, never replaces or joins one.
    const queue = [...fc.features];
    const late = new Set<unknown>();
    const ownTripsVariants = new Set<unknown>();
    for (const f of queue) {
      const p = f.properties as unknown as ShapeProperties;
      if (stopRowSkipReason(p, period, { routeIds, day }) != null) continue;
      const dirKey = `${slug}::${p.routeId}::${(p as any).directionId ?? 0}`;
      // A late feature's direction list and headsign were recorded on its first pass.
      if (!late.has(f) && (p as any).stopId == null) (directionFeaturesByKey.get(dirKey) ?? directionFeaturesByKey.set(dirKey, []).get(dirKey)!).push(p);
      if (!late.has(f) && [...siblingIds].some(sId => p.stopHeadways?.[sId] != null && !noRowBusesLeave(p, sId))) {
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
      // CIV-4659: the row's own from / until edges are read over its own trips only; at the stop the lone trips count, so a lone 6:15 AM
      // trip makes "from 6:56 AM" read "from 6:15 AM" (the route card keeps its own edges).
      const stopRow = withLoneEdges(p, period, lone.get(loneKey(slug, p))?.minutes);
      const trips = rowTrips(stopRow, period, { stretch: false });
      const periodText = rowRuleWords(trips) != null ? partPeriodText(stopRow, period) : branchReadings ? rowOwnEdgeText(stopRow, period) : undefined;
      // No cadence at the stop for a period the route card says has no regular cadence (#750), where the
      // destination has no service of its own and its value is other headsigns' trips (CIV-1069, rowTrips), or where the
      // card's row reads its unsteady direction's worst wait as no regular service (#962).
      // #1904: nor where a main or tail row's own trips don't run in the period (the pipeline leaves those rows unmarked, as
      // the route card reads their stretch): the stop card reads own trips, so the row would show every trip passing the stop
      // under one destination's name (TTC 102 midday "to Sheppard every 7" from 12 trips a day). The direction's other trips
      // keep their rows, and the Shared stretch row carries the pooled number.
      // Only a row with no number of its own: one the route card gives a number keeps it.
      // #2121: every agency counts the row's own trips at this stop (stopOwnDepartures), not at their
      // origin: RIPTA 60's W Main Rd trips pass stop 1340 at 06:46, 07:46 and 08:56, but the first leaves its origin before 6.
      // A row kept that way needs its own value there too, so it never reads the stop's pooled one.
      // CIV-4832 B: every row with own counts at the stop reads them (stopOwnTripsFigure), so GO 27 Meadowvale GO at stop
      // 00019, weekday AM, reads its 3 buses there, every 24 (was the stop's 15).
      const keepLine = !periodText && branchReadings && keepsLineWithoutWords(p, period);
      const ownTripsVariant = ownTripsVariants.has(f);
      const skip = stopRowSkipReason(p, period, { routeIds, day, periodText, keepLine, trips, siblingIds, ownTripsVariant });
      if (skip === 'no-own-service' && !late.has(f) && variantOwnTripsRow(p, period, siblingIds)) { late.add(f); ownTripsVariants.add(f); queue.push(f); continue; }
      if (skip != null) continue;
      const ownAtStop = stopRowSkipReason(p, period, { routeIds, day, periodText, keepLine, trips }) === 'ownless-row';
      if (ownAtStop && !late.has(f)) { late.add(f); queue.push(f); continue; }

      // Only include features whose shape actually covers any of the sibling stops.
      // CIV-3734 (#2076, Ryan picked "1"): a station's card is the same whichever platform was clicked. Among the station's
      // stops the row serves, it reads the one with the most frequent value (the order the stops are listed in, which starts
      // at the clicked one, no longer decides): BART Yellow at SFIA evening reads Y10-2's "Shared stretch every 15 min" from
      // either platform.
      let stopHw: number | undefined = undefined;
      let matchingStopId: string | undefined = undefined;
      for (const sId of [...siblingIds].sort()) {
        // #2271 (CIV-4429), CIV-6774: no destination where none of this row's buses leave.
        if (noRowBusesLeave(p, sId)) continue;
        const service = buildRouteStopMetric(p, sId, sharedIndexBySlug.get(slug));
        const hw = metricValueForPeriod(service, period);
        const fewHere = !periodText && !keepLine && period !== 'all' && period !== 'overnight' && (p.stopOwnDepartures?.[sId]?.[period as PeriodKey] ?? 0) > 0
          && fewOwnTripsAtStop(p, period, siblingIds);
        const ownOvernight = !periodText && !keepLine && ownOvernightTripsAt(p, period, sId);
        if (hw != null ? stopHw == null || hw < stopHw : !matchingStopId && (((periodText || keepLine || fewHere) && p.stopHeadways?.[sId] != null) || ownOvernight)) {
          stopHw = hw ?? undefined;
          matchingStopId = sId;
        }
      }
      if (stopRowSkipReason(p, period, { routeIds, day, periodText, keepLine, trips, siblingIds, match: { stopHw, matchingStopId } }) != null || !matchingStopId) continue;
      // CIV-3861: whether this pattern has trips at the stop in the period; a row none of whose patterns do is left off below.
      // Overnight on night-verdict data reads the route card's row instead (CIV-1764).
      // A row kept for its line alone (keepLine) that can name no trips either goes by the same rule: at a stop none of its buses come
      // to in the period it only said "Irregular" (Chapel Hill FCX westbound at 8552246, weekday AM peak; CIV-3861).
      const tripsText = period === 'all' ? undefined : keptRowWords(p, period, noNumberRowLabel({ nightView: false }), stopPeriodEdge(p, matchingStopId, period), [...(lone.get(loneKey(slug, p))?.minutes ?? [])], ownTripsAtStop(p, matchingStopId, period), p.stopLoneInOwn?.[matchingStopId]);
      const namesTrips = tripsText !== noNumberRowLabel({ nightView: false });
      const served = !noOwnTripsHere(p, period, siblingIds)
        && (periodText || (keepLine && namesTrips) || (period === 'overnight' && p.directionFilterHeadwayByPeriod !== undefined) || !noTripsAtStopInPeriod(p, matchingStopId, period)) ? 1 : 0;

      const dirId = (p as any).directionId ?? 0;
      const facts = buildRouteFacts(p, slug);
      const entry = routeEntry(slug, facts);
      const branchKey = `${dirId}::${p.headsign ?? ''}`;
      if (late.has(f) && entry.branches.has(branchKey)) {
        // CIV-6526: its buses still stop here, so the destination's row is more than one pattern's and reads the stop's own figure
        // (poolOneDestinationRows): NFTA 2 toward Downtown, weekday evening, read one origin's 2 trips where 4 come every 60.
        // A variant kept only for its own buses (CIV-6578) leaves a destination already listed as it was.
        if (!ownTripsVariant && period !== 'all' && period !== 'overnight' && (ownTripsAtStop(p, matchingStopId, period as PeriodKey) ?? 0) > 0) entry.branches.get(branchKey)!.patterns += 1;
        continue;
      }
      if (ownTripsVariant && [...entry.branches.values()].some(b => b.directionId === dirId && b.served > 0)) continue;
      // CIV-1764: Overnight reads the route card's Overnight row (the night verdict) where the data carries it, as the card does.
      // CIV-6506: kept only for its own overnight buses, it reads its trips, never the direction's verdict (ownOvernightTripsAt).
      const ownOnly = stopHw == null && !periodText && !keepLine && ownOvernightTripsAt(p, period, matchingStopId);
      const overnight = period === 'overnight' && !ownOnly && p.directionFilterHeadwayByPeriod !== undefined ? routeOvernight(slug, fc, p) : null;
      // Prefer stop-specific headway over feature headway; keep the best (lowest) when deduping.
      const service = buildRouteStopMetric(p, matchingStopId, sharedIndexBySlug.get(slug));
      // #1667: the range's low end only where the stop shows its own published value (not a shared-stretch pooled one).
      const rangeLow = period !== 'all' && metricValueForPeriod(service, period) === p.stopPeriodHeadways?.[matchingStopId]?.[period]
        ? p.stopPeriodRangeLows?.[matchingStopId]?.[period] ?? undefined : undefined;
      const standIn = headlineStandIn(p);
      const newHeadway = service.value ?? standIn;
      // #2272 (CIV-4430): a main or tail row's "from/until" time read at its stretch's measuring stop (the CIV-3745 edge the
      // part-period and own-edge words both take) is that stop's clock time. At another station's stop it is wrong (Metro Transit 905 at Tamarack Rd:
      // "every 30 min until 12:26 AM" where the last bus passes at 12:40 AM), so there a row with a number keeps only the
      // number. Part-period words (#1228), last-stop words (#1904) and trip counts (CIV-3966) are untouched; real per-stop
      // times are CIV-4437.
      const refStop = rowStretch(p)?.refStop;
      const msEdge = period === 'all' ? undefined : measuringStopEdges(p)?.[period as PeriodKey];
      const measuringStopTime = periodText != null && edgeHasTimes(msEdge);
      const words = periodText && !(measuringStopTime && refStop != null && !siblingIds.has(refStop) && newHeadway != null) ? periodText : undefined;
      // CIV-4832 B: the row reads its own buses at this stop, where the data counts them (Overnight keeps the night verdict, CIV-1764).
      const ownTrips = overnight ? undefined : stopOwnTripsFigure(p, matchingStopId, period);
      // CIV-5390: where the row has no words of its own and its measuring stop has no trips in the period, its words at this stop.
      // CIV-5405: else the row's own from / until read where most of its trips pass. After the skip checks, so words only.
      const ownEdgeWords = periodText == null && !overnight ? stopOwnEdgeText(p, matchingStopId, period) ?? substituteEdgeText(p, period, substituteBesideFigure(p, period, ownTrips)) : undefined;
      // CIV-4437: the stop's own first/last bus, else CIV-4430's rule; CIV-6221: its worked-out times from the edge that wrote the words.
      const atStopEdge = periodText ? rowOwnEdgeAtStop(stopRow, period, matchingStopId, periodText, lone.get(loneKey(slug, p))?.minutes) : undefined;
      // CIV-6794: where the direction's words don't hold at this stop, the row's own from / until does, with this stop's own time (Metra UP-N to
      // Kenosha, weekday PM peak: the direction has early trains from Chicago, the Kenosha ones start at 4:39 PM at Glencoe).
      const ownEdge = !atStopEdge && !words && !ownEdgeWords && rowRuleWords(trips) != null && branchReadings && !overnight && newHeadway != null
        ? rowOwnWordsAtStop(stopRow, period, matchingStopId, refStop != null && siblingIds.has(refStop), lone.get(loneKey(slug, p))?.minutes) : undefined;
      const shown = atStopEdge ? periodEdgeText(atStopEdge) : words ?? ownEdgeWords;
      const shownEst = shown != null && !overnight ? estimatedMinutesOfWords(stopRow, period, matchingStopId, shown, atStopEdge) : undefined, shownWords = shown != null ? { periodText: shown, ...(shownEst ? { estimatedMinutes: shownEst } : {}) } : {};
      const existing = entry.branches.get(branchKey);
      const patterns = (existing?.patterns ?? 0) + 1;
      const servedPatterns = (existing?.served ?? 0) + served;
      if (existing) { existing.patterns = patterns; existing.served = servedPatterns; }
      // CIV-4223: two patterns to one destination with the same value: the row reads the one with more trips in the period, so its
      // words count them (rtcsnv 110 Saturday PM read "2 trips from 6-7 PM" from its short pattern, for a destination of 9).
      const moreTrips = existing != null && newHeadway != null && newHeadway === existing.service.value && period !== 'all'
        && ownDeparturesInPeriod(p.departuresByHour ?? {}, period as PeriodKey) > (existing.trips ?? 0);
      if (!existing || moreTrips || (newHeadway != null && (existing.service.value == null || newHeadway < existing.service.value))) {
        entry.branches.set(branchKey, {
          rKey: facts.key,
          headsign: p.headsign ?? null,
          ...(((p.stopOrder as string[] | undefined) ?? []).length ? { endStopId: (p.endStopId as string | undefined) ?? (p.stopOrder as string[])[(p.stopOrder as string[]).length - 1] } : {}),
          service: service.value == null && standIn != null && !periodText
            ? { ...service, value: standIn, provenance: 'all-day-summary' }
            : service,
          // A destination row says how often that destination comes (CIV-918): the branch's own value, the
          // same number its row on the route card shows. The stop's value counts every trip of the
          // direction (504A and 504B together at King and Bay), so it would overstate a destination.
          // #2121: a row kept by its own trips at the stop reads those trips there (RIPTA 60 W Main Rd, not the stop's pooled 31).
          rowHeadway: overnight ? overnightRowNumber(p, overnight.contract)
            : ownTrips !== undefined ? ownTrips
            : ownAtStop ? p.stopOwnPeriodHeadways?.[matchingStopId]?.[period as PeriodKey]
              ?? Math.min(...[...siblingIds].map(id => p.stopOwnPeriodHeadways?.[id]?.[period as PeriodKey] ?? Infinity))
            : branchDisplayPeriodHeadway(p, period),
          directionId: dirId,
          ...(overnight ? { overnightCard: true as const } : {}),
          ...(p.stopValuesOwnDestination === true ? { ownDestinationStop: true as const } : {}),
          ...(ownTrips !== undefined ? { ownTripsAtStop: true as const } : {}),
          // The card's Overnight row has no part-period words (DECISIONS 2026-10-31), so neither does the stop's.
          // CIV-4437: the stop's own first / last bus where the stop-edges file has it; else CIV-4430's rule (words above).
          ...(!overnight && (words ?? periodText ?? ownEdgeWords) ? shownWords : {}),
          ...(words && !overnight && rowRuleWords(trips) == null && lastStopEdgeText(p, period) == null ? { poolsWithWords: true as const } : {}),
          ...(ownEdge ? { ownEdge } : {}),
          stopId: matchingStopId,
          // #2109 (CIV-3852): the pooled value of the departures going to this destination at the stop (newer data only).
          ...(period !== 'all' && typeof p.stopPeriodDeparturesToward?.[matchingStopId]?.[period] === 'number' ? { toward: p.stopPeriodDeparturesToward[matchingStopId][period] as number } : {}),
          ...(tripsText !== undefined ? { tripsText } : {}),
          dirKey,
          patterns,
          served: servedPatterns,
          ...(rangeLow != null ? { rangeLow } : {}),
          ...(period !== 'all' ? { trips: ownDeparturesInPeriod(p.departuresByHour ?? {}, period as PeriodKey) } : {}),
        });
      }
    }
  }
  // CIV-4537: a stop whose only service for a route's direction is lone trips has no row above; it gets one with no figure that
  // reads those trips ("1 trip from 4–5 AM"), unless the period has none of them.
  for (const { slug, p, stopId, minutes } of lone.values()) {
    const dirId = (p as any).directionId ?? 0;
    const facts = buildRouteFacts(p, slug);
    const existing = routeMap.get(facts.shortName);
    // Only a row with trips here counts: a served-0 row is dropped below, which took the lone trips with it (Kingston 2's
    // 4:42 AM at St. Lawrence College read "Irregular" overnight).
    // CIV-5486 (#1700): by destination, not direction: another destination's row at the stop doesn't carry these trips (TTC 320 weekday
    // at 11902: Eglinton's 4:53 and 5:08 AM lone trips vanished once the Steeles row reached the stop).
    const own = existing?.branches.get(`${dirId}::${p.headsign ?? ''}`);
    if (own && own.served > 0) continue;
    const words = loneTripWords([...minutes], period, noNumberRowLabel({ nightView: false }));
    if (words === noNumberRowLabel({ nightView: false })) continue;
    const entry = existing ?? routeEntry(slug, facts);
    entry.branches.set(`${dirId}::${p.headsign ?? ''}`, {
      rKey: facts.key,
      headsign: p.headsign ?? null,
      service: { value: null, provenance: 'none' },
      rowHeadway: null,
      directionId: dirId,
      stopId,
      tripsText: words,
      dirKey: `${slug}::${p.routeId}::${dirId}`,
      patterns: 1,
      served: 1,
    });
  }
  stampSharedEdges(routeMap, directionFeaturesByKey, headsignsAtStop, period);
  // CIV-1959 B3 (BRANCH_READINGS_ENABLED): a stop on a branch shows its own piece, never the trunk's figure.
  if (branchReadings && period !== 'all') applyBranchReadings(routeMap, directionFeaturesByKey, period);
  poolOneDestinationRows(routeMap, headsignsAtStop, period);
  dropUnservedRows(routeMap, period);
  // Last, once every row's number is settled (NJ Transit 107's rows are pooled just above).
  if (period !== 'all') addOwnTimes(routeMap, period);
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
          ...stopRouteHead(slug, facts),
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
        .map(b => ({ rKey: b.rKey, headsign: b.headsign, service: b.service, rowHeadway: b.rowHeadway, directionId: b.directionId, ...(b.periodText ? { periodText: b.periodText } : {}), ...(b.estimatedMinutes ? { estimatedMinutes: b.estimatedMinutes } : {}), ...(b.sharedEdge ? { sharedEdge: b.sharedEdge } : {}), ...(b.overnightCard ? { overnightCard: b.overnightCard } : {}), ...(b.ownDestinationStop ? { ownDestinationStop: b.ownDestinationStop } : {}), ...(b.rangeLow != null ? { rangeLow: b.rangeLow } : {}), ...(b.poolsWithWords ? { poolsWithWords: b.poolsWithWords } : {}), ...(b.wordsAddTime ? { wordsAddTime: b.wordsAddTime } : {}), ...(b.tripsText ? { tripsText: b.tripsText } : {}), ...(b.ownTripsAtStop ? { ownTripsAtStop: b.ownTripsAtStop } : {}), ...(b.endStopId ? { endStopId: b.endStopId, ...endName(v.agencySlug, b.endStopId) } : {}) })),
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

// CIV-5414: the edge words moved to stopEdgeWords.ts; these stay importable from here.
export { rowOwnEdgeText, stopOwnEdgeText } from './stopEdgeWords';
export { stopRoutePeriodBits } from './stopRoutePeriods';

/**
 * CIV-5405: the stand-in until / from goes only beside a row the card gives a figure (rowTrips' value), never after "Irregular" or a
 * trip count. The row's raw headway is no guide: AVTA 785 weekday evening and CATA 08 Sunday AM peak carry one but read "Irregular"
 * and "2 trips from 8–9 AM" (dry run 49164540608). Read only where a stand-in exists, so other rows pay nothing.
 * Nor at a stop that counts the row's own buses (ownTrips a number, or null for 1 or 2: stopOwnTripsFigure). The pipeline read a
 * late start or early end from those buses (stopOwnEdgeText); where it found none, another stop's clock time is wrong here. GO 41 at
 * stop 00312, weekday late, said "until 12:59 AM" where its last bus is at 1:00 AM (CIV-6061); at stop 00144 it says "2 trips".
 */
export function substituteBesideFigure(p: ShapeProperties, period: TimePeriod, ownTrips: number | null | undefined): boolean {
  if (period === 'all' || p.rowSubstituteEdge?.[period as PeriodKey] == null) return false;
  if (ownTrips !== undefined) return false;
  return rowTrips(p, period).value != null;
}
