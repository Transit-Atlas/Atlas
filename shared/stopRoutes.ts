import type { ShapeProperties, TimePeriod } from './cardTypes';
import { branchDisplayPeriodHeadway, buildRouteFacts, buildRouteStopMetric, metricValueForPeriod, type RouteLabel } from './routeFacts';
import { buildSharedStopIndex } from './sharedStops';
import { partPeriodText, periodEdgeText, type PeriodEdge } from './effectiveHeadway';
import { stopBranchReading } from './branchReadings';
import { BRANCH_READINGS_ENABLED } from './rules/flags';
import { PERIOD_MINUTES } from './config';
import { noNumberRowLabel } from './noticeCopy';
import { routeCardSharedStretchEdge } from './routeCardRows';
import { hasRegularServiceInPeriod, hasStretchRoles, routeContract } from './stretchCard';
import { overnightRowNumber } from './routeCardRowValue';
import { ownOvernightTripsAt } from './stopOvernightOwn';
import { agencyNames } from './agencyName';
import { rowRuleWords, rowTrips, unsteadyDirectionFallback } from './rowTrips';
import { compareRouteNumber } from './sortCompare';
import { noTripsInPeriod } from './stopRoutePeriods';
import { endsOnlyAtStation } from './endOnlyStationLines';
import { routeCardNoNumberWords } from './routeCardNotices';
import type { DayType } from './dayTypes';
import type { PeriodKey } from './config';
import { ownDeparturesInPeriod, stretchRowWithoutOwnTrips } from './ownDepartures';
import { keptRowWords, loneTripWords } from './keptRowWords';
import { isHourInPeriod, MINUTES_PER_DAY } from './rules/periods';
import { rowOwnStop } from './measuringStop';
import { MIN_CARD_ROW_DEPARTURES, MIN_SCHEDULE_DEPARTURES } from './rules/frequency';
import { fewOwnTripsAtStop, keptByOwnTripsAtStop, noRowBusesLeave, variantOwnTripsRow } from './stopOwnTripsRows';
import { edgeHasTimes } from './periodEdge';
import { waitFitsEvery, type StopOffPace } from './stopEdges';
import { estimatedMinutesOfWords, isOffPace, keepsLineWithoutWords, lastStopEdgeText, measuringStopEdges, nearPeriodEdge, rowOwnEdgeAtStop, rowOwnWordsAtStop, rowOwnEdgeText, stopOnOnePathEdge, stopOwnEdgeText, stopPeriodEdge, substituteEdgeText, withLoneEdges } from './stopEdgeWords';
import { isLongWait } from './oneLongWait';
import { stopPeriodFigure, stopRowHeadway, stopRowNumber, stopRowRangeLow, stopRouteLineHeadway, type StopBranch } from './stopRowFigures';

export { stopPeriodFigure, stopRowHeadway, stopRowRangeLow, stopRouteLineHeadway, stopRouteDirectionGap, stopRouteBestHeadway, type StopBranch } from './stopRowFigures';

/**
 * The stop card's routes and destination rows, and the rule for the frequency each row shows (CIV-997). One
 * place, with tests, so the stop card never states a destination as more frequent than it is (CIV-918).
 */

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
 * The words of a row with no number at the card's stops, from its own trips there and its lone trips.
 * CIV-7055 (Atlas-Internal study civ-7045): on a row with lone trips there, no count of its own and a path that misses the stop, every
 * other count holds the lone trips already: its trips by hour, counted elsewhere on the route (Portland 2 at Riverside St + Hannaford,
 * Saturday 3-7 PM: 4 + 2 read "6 trips" where 2 leave), and the stop's own edge (Collier 24 at Basik & US 41, weekday midday: 1 + 1). So
 * they are never added to one: the larger of the edge and the lone trips is the count.
 */
function noNumberWords(p: ShapeProperties, stopId: string, period: PeriodKey, siblingIds: ReadonlySet<string>, lone: readonly number[]): string {
  const word = noNumberRowLabel({ nightView: false });
  const edge = stopPeriodEdge(p, stopId, period);
  const ids = [...siblingIds];
  // A trip a feed writes in clock time after midnight (0:46) is in the late part's last hours (24:46).
  const times = lone.map(mins => (period === 'late' && mins < 6 * 60 ? mins + MINUTES_PER_DAY : mins));
  const here = times.filter(mins => isHourInPeriod(Math.floor(mins / 60), period)).length;
  // A stop on the row's own path has its usual buses too, counted there or, on older data, not at all: the lone trips still add.
  if (!here || ids.some(id => p.stopOwnDepartures?.[id] != null || p.stopOrder?.includes(id))) {
    return keptRowWords(p, period, word, edge, lone, ownTripsAtStop(p, stopId, period), p.stopLoneInOwn?.[stopId]);
  }
  return edge && edge[2] > here ? keptRowWords(p, period, word, edge, lone, undefined, lone) : loneTripWords(times, period, word);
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
type Branch = { stopId?: string; /** CIV-7590: its ownEdge is the measuring stop's, by the build's mark (dropMarkedTimes). */ markedRow?: ShapeProperties; /** Its longest wait in the period at another platform it was brought in from (guardBroughtRows). */ broughtWait?: number; rKey: string; headsign: string | null; service: ReturnType<typeof buildRouteStopMetric>; rowHeadway: number | null; directionId: number; periodText?: string; /** Read on its own path (splitPathStop, CIV-6520), with too few buses here for a number. */ fewOnOwnPath?: true; /** CIV-7587: periodText is this stop's own, on one of the row's paths. */ onePathWords?: true; /** CIV-7588: its words here were a slowdown that was left out. */ slowdownWords?: true; estimatedMinutes?: readonly number[]; sharedEdge?: { text: string; every: number; estimated?: readonly number[] }; dirKey: string; patterns: number; served: number; overnightCard?: true; ownDestinationStop?: true; rangeLow?: number; poolsWithWords?: true; wordsAddTime?: true; ownEdge?: PeriodEdge; /** CIV-7588: the slowdowns its buses here don't run, and whether the direction's is one for all its buses here. */ offPace?: readonly StopOffPace[]; offPaceWaits?: readonly [own: number, all: number]; paceLeftOut?: readonly [own: number, all: number]; numberLeftOut?: number; sharedOffPace?: number; tripsText?: string; toward?: number; trips?: number; ownTripsAtStop?: true; endStopId?: string };
/** buildStopRoutes' routes by name, each with its rows by destination. */
type RouteMap = Map<string, { shortName: string; label: RouteLabel; longName: string; agencyName: string; agencySlug: string; routeType?: number; branches: Map<string, Branch> }>;

/**
 * CIV-1251 row 8: the Shared stretch row's time where the route card shows it (routeCardSharedStretchEdge, the card's own
 * decision), at a stop on the shared stretch (two or more of the direction's destinations serve it), so the same time is
 * never on two lines.
 */
function stampSharedEdges(routeMap: RouteMap, directionFeaturesByKey: Map<string, ShapeProperties[]>, headsignsAtStop: Map<string, Set<string>>, period: TimePeriod): void {
  const sharedEdgeByKey = new Map<string, ReturnType<typeof routeCardSharedStretchEdge>>();
  // CIV-7588: no slowdown on the line at a stop where the direction's buses don't run it (NJ Transit 113 at 16650, weekday evening).
  const offPace = new Set([...routeMap.values()].flatMap(e => [...e.branches.values()].filter(b => b.sharedOffPace != null).map(b => b.dirKey)));
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      if (!sharedEdgeByKey.has(b.dirKey)) {
        const features = directionFeaturesByKey.get(b.dirKey) ?? [];
        sharedEdgeByKey.set(b.dirKey, (headsignsAtStop.get(b.dirKey)?.size ?? 0) >= 2 ? routeCardSharedStretchEdge(features, b.directionId, period) : undefined);
      }
      const edge = sharedEdgeByKey.get(b.dirKey);
      if (edge && !b.overnightCard && !(edge.then != null && offPace.has(b.dirKey))) b.sharedEdge = { text: periodEdgeText(edge), every: edge.every, ...(edge.est?.length ? { estimated: edge.est } : {}) };
    }
  }
}

/**
 * CIV-6931: a row left with a bare number gets its own from / until (Branch.ownEdge), only where those words give the same number and the row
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

/** CIV-7590: whether any of a row's own buses leave one of these stops before the edge's first time or after its last; true where they can't be told. */
function leavesOutside(p: ShapeProperties, stopIds: Iterable<string>, period: PeriodKey, edge: PeriodEdge): boolean {
  // A row with no stops of its own in the data (NORTA 3's Saturday night trips) may call here: its trips by the hour tell.
  if (p.stopOwnDepartures == null && !p.stopOrder?.length) {
    const { start, end } = PERIOD_MINUTES[period];
    return Object.keys(p.departuresByHour ?? {}).map(h => Number(h) * 60).some(at => at + 60 > start && at < end
      && ((edge.from != null && at < edge.from - edge.every) || (edge.until != null && at + 60 > edge.until + edge.every)));
  }
  return [...stopIds].some(id => {
    const span = p.stopPeriodEdges?.[id]?.[period];
    if (noRowBusesLeave(p, id) || (!span && !((ownTripsAtStop(p, id, period) ?? 0) > 0))) return false;
    if (!span) return true;
    return (edge.from != null && span[0] < edge.from) || (edge.until != null && span[1] > edge.until);
  });
}

/**
 * CIV-7590: a time taken from the measuring stop by the build's mark is left out where the card would then hide a bus: one of the row's own at another
 * stop of the card (CTtransit 255 to Seymour, weekday PM peak: "until 5:51 PM" with a 6:59 bus across the street), or one of the direction's that
 * no line on the card shows (NORTA 3 at 1817, Saturday evening: "until 8:57 PM" with buses at 9:31, 10:11 and 10:51 PM).
 */
function dropMarkedTimes(routeMap: RouteMap, directionFeaturesByKey: Map<string, ShapeProperties[]>, read: ReadonlySet<ShapeProperties>, siblingIdsByAgency: Record<string, Set<string>>, period: PeriodKey): void {
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      const p = b.markedRow, edge = b.ownEdge;
      if (!p || !edge) continue;
      const stops = siblingIdsByAgency[b.dirKey.split('::')[0]] ?? new Set<string>();
      const others = [...stops].filter(id => id !== b.stopId && !p.stopPeriodEdges?.[id]?.same?.includes(period));
      const unlisted = (directionFeaturesByKey.get(b.dirKey) ?? []).filter(x => !read.has(x));
      if (leavesOutside(p, others, period, edge) || unlisted.some(x => leavesOutside(x, stops, period, edge))) delete b.ownEdge;
    }
  }
}

/**
 * CIV-7588: a number that takes a slowdown's place stays only where every wait of the row's own buses fits it, from the period's start to
 * its end; else the row says its trips and hours (Strategy). NJ Transit 123 at 27299, weekday midday: buses every 10 and then every 30,
 * and the bare number left was every 15.
 */
function dropNumbersThatDontFit(routeMap: RouteMap, period: TimePeriod): void {
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      const every = b.paceLeftOut && !b.overnightCard ? stopRowHeadway(b, period) : null;
      if (every == null || waitFitsEvery(b.paceLeftOut![0], every) || b.tripsText == null || b.tripsText === noNumberRowLabel({ nightView: false })) continue;
      if (!b.slowdownWords) b.numberLeftOut = every;
      b.rowHeadway = null;
      b.ownTripsAtStop = true;
    }
  }
}

/**
 * CIV-7668 (Strategy, 2026-12-26): stop lines, by name (agency::route id::direction|day|part of the day), that keep their words where another platform has
 * more of the line's trips. RTD GS at Downtown Boulder Station: 6:52 and 8:21 AM leave Gate 33700, and the lone 8:21 saved at Gate 18977 is almost
 * certainly the same bus, so the busier gate would count 3 trips. Goes with CIV-7277 step 1, which has this line as a test.
 */
export const KEEPS_FIRST_PLATFORM: ReadonlySet<string> = new Set(['rtd-denver::GS::1|Weekday|amPeak']);

/** A longest wait over an hour that is long beside the number shown (isLongWait): the number doesn't hold for the whole period. */
const outlastsNumber = (wait: number | null | undefined, shown: number | null | undefined): boolean =>
  wait != null && shown != null && wait > 60 && isLongWait(wait, shown);

/**
 * CIV-7668 (Strategy, 2026-12-26), until CIV-7598 settles every such line: a line brought in from another platform (Branch.broughtWait) never
 * brings a bare number its trips there don't keep up. Where its longest wait there is over an hour and a long one beside the number (isLongWait), it reads
 * "Irregular" (CTA Purple to Linden at Wilson, weekday evening: "every 12", from 4 trains that end at 7:43 PM).
 */
function guardBroughtRows(routeMap: RouteMap, period: TimePeriod): void {
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      const shown = b.broughtWait == null || b.periodText ? null : stopRowNumber(b, period);
      if (shown == null || !outlastsNumber(b.broughtWait, shown)) continue;
      b.periodText = noNumberRowLabel({ nightView: false });
      b.rowHeadway = null;
    }
  }
}

/** CIV-1959 B3 (BRANCH_READINGS_ENABLED): a stop on a branch shows its own piece, never the trunk's figure. */
function applyBranchReadings(routeMap: RouteMap, directionFeaturesByKey: Map<string, ShapeProperties[]>, period: TimePeriod): void {
  const noNumberWord = noNumberRowLabel({ nightView: false });
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      const reading = b.stopId ? stopBranchReading(directionFeaturesByKey.get(b.dirKey), b.stopId, period, b.offPace) : null;
      if (!reading) continue;
      if (reading.leftOut) { b.paceLeftOut = b.offPaceWaits; b.slowdownWords = true; }
      // CIV-6520: a row read on its own path keeps its count of the few buses that leave this stop (The Bus P76 at 3000851, weekday evening: "1 trip from 7–8 PM").
      if (b.fewOnOwnPath && reading.periodText === noNumberWord && b.tripsText != null && b.tripsText !== noNumberWord) { b.rowHeadway = null; continue; }
      if (reading.ownTrips && b.tripsText != null && b.tripsText !== noNumberWord) { b.rowHeadway = null; delete b.periodText; delete b.poolsWithWords; continue; }
      if (b.onePathWords && reading.periodText !== noNumberWord) { b.rowHeadway = null; continue; }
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
export function buildStopRoutes({ siblingIdsByAgency, routesByAgency, routePeriodBitsByAgency, layers, day, period, clicked, branchReadings = BRANCH_READINGS_ENABLED }: {
  siblingIdsByAgency: Record<string, Set<string>>;
  routesByAgency: Record<string, Set<string>>;
  /** CIV-1052: each route's routePeriodBits at the stop and its siblings (undefined where a stop has no field). */
  routePeriodBitsByAgency?: Record<string, Map<string, Array<number | undefined>>>;
  layers: Record<string, GeoJSON.FeatureCollection>;
  day: string;
  period: TimePeriod;
  /** CIV-7668: the clicked stop, and the stops its card reads without a known station's other platforms (guardBroughtRows). */
  clicked?: { slug: string; stopId: string; ownIds: ReadonlySet<string> };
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
  /** The rows a line on the card reads. */
  const read = new Set<ShapeProperties>();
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
      // CIV-7668: a platform the row has no trips at in the period is read only where it has none at any (WMATA Blue at Rosslyn on weekends
      // leaves one platform by day and the other in the evening; the idle one tied, won and took the row off the card). Overnight has its own verdict.
      const idle = (id: string) => period !== 'overnight' && noTripsAtStopInPeriod(p, id, period);
      // With equal waits, the platform more of the row's own trips leave from (Valley Metro B at Baseline/Central Ave, Sunday evening: 10 and 2).
      const moreOwn = (id: string, than: string | undefined) => than != null && period !== 'all' && period !== 'overnight'
        && !KEEPS_FIRST_PLATFORM.has(`${slug}::${p.routeId}::${p.directionId ?? 0}|${day}|${period}`)
        && (ownTripsAtStop(p, id, period) ?? 0) > (ownTripsAtStop(p, than, period) ?? 0)
        // Never for a number its trips there don't keep up: the card keeps the words it had (Walla Walla 300, weekday evening: "3 trips from 7–9 PM").
        && !outlastsNumber(p.stopPeriodCoverageHeadways?.[id]?.[period], stopHw);
      const platforms = [...siblingIds].sort();
      let repicked = false;
      for (const sId of [...platforms.filter(id => !idle(id)), ...platforms.filter(idle)]) {
        if (matchingStopId && idle(sId)) break;
        // #2271 (CIV-4429), CIV-6774: no destination where none of this row's buses leave.
        if (noRowBusesLeave(p, sId)) continue;
        const service = buildRouteStopMetric(p, sId, sharedIndexBySlug.get(slug));
        const hw = metricValueForPeriod(service, period);
        const fewHere = !periodText && !keepLine && period !== 'all' && period !== 'overnight' && (p.stopOwnDepartures?.[sId]?.[period as PeriodKey] ?? 0) > 0
          && fewOwnTripsAtStop(p, period, siblingIds);
        const ownOvernight = !periodText && !keepLine && ownOvernightTripsAt(p, period, sId);
        if (hw != null ? stopHw == null || hw < stopHw || (hw === stopHw && moreOwn(sId, matchingStopId)) : !matchingStopId && (((periodText || keepLine || fewHere) && p.stopHeadways?.[sId] != null) || ownOvernight)) {
          repicked = hw != null && hw === stopHw;
          stopHw = hw ?? undefined;
          matchingStopId = sId;
        }
      }
      // The row was read at an idle platform, or at an emptier one with the same wait, before CIV-7668.
      if (matchingStopId && !repicked && !idle(matchingStopId)) {
        repicked = platforms.some(id => {
          if (!idle(id) || noRowBusesLeave(p, id)) return false;
          const hw = metricValueForPeriod(buildRouteStopMetric(p, id, sharedIndexBySlug.get(slug)), period);
          return hw != null && (stopHw == null || hw < stopHw || (hw === stopHw && id < matchingStopId!));
        });
      }
      if (stopRowSkipReason(p, period, { routeIds, day, periodText, keepLine, trips, siblingIds, match: { stopHw, matchingStopId } }) != null || !matchingStopId) continue;
      // CIV-3861: whether this pattern has trips at the stop in the period; a row none of whose patterns do is left off below.
      // Overnight on night-verdict data reads the route card's row instead (CIV-1764).
      // A row kept for its line alone (keepLine) that can name no trips either goes by the same rule: at a stop none of its buses come
      // to in the period it only said "Irregular" (Chapel Hill FCX westbound at 8552246, weekday AM peak; CIV-3861).
      const tripsText = period === 'all' ? undefined : noNumberWords(p, matchingStopId, period, siblingIds, [...(lone.get(loneKey(slug, p))?.minutes ?? [])]);
      const namesTrips = tripsText !== noNumberRowLabel({ nightView: false });
      const served = !noOwnTripsHere(p, period, siblingIds)
        && (periodText || (keepLine && namesTrips) || (period === 'overnight' && p.directionFilterHeadwayByPeriod !== undefined) || !noTripsAtStopInPeriod(p, matchingStopId, period)) ? 1 : 0;

      // A line the fixes above moved to the clicked platform is new to its card too (CTA Purple at 30386: "Irregular" before CIV-7668).
      const brought = repicked || (clicked?.slug === slug && clicked.stopId !== matchingStopId && !clicked.ownIds.has(matchingStopId));
      const broughtWait = brought && period !== 'all' && period !== 'overnight' ? p.stopPeriodCoverageHeadways?.[matchingStopId]?.[period] : undefined;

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
      const refStop = rowOwnStop(p);
      const msEdge = period === 'all' ? undefined : measuringStopEdges(p)?.[period as PeriodKey];
      const measuringStopTime = periodText != null && edgeHasTimes(msEdge);
      // CIV-7588: a slowdown this row's own buses don't run at this stop is left out of its words.
      const stopEntry = p.stopPeriodEdges?.[matchingStopId], offPace = period === 'all' ? undefined : stopEntry?.offPace?.[period as PeriodKey], offPaceWaits = offPace && stopEntry?.offPaceWaits?.[period as PeriodKey];
      const wordsHere = periodText && !(measuringStopTime && refStop != null && !siblingIds.has(refStop) && newHeadway != null) ? periodText : undefined;
      const words = isOffPace(offPace, wordsHere) ? undefined : wordsHere;
      // CIV-4832 B: the row reads its own buses at this stop, where the data counts them (Overnight keeps the night verdict, CIV-1764).
      const ownTrips = overnight ? undefined : stopOwnTripsFigure(p, matchingStopId, period);
      // CIV-5390: where the row has no words of its own and its measuring stop has no trips in the period, its words at this stop.
      // CIV-5405: else the row's own from / until read where most of its trips pass. After the skip checks, so words only.
      const readOwnEdge = periodText == null && !overnight ? stopOwnEdgeText(p, matchingStopId, period) ?? substituteEdgeText(p, period, substituteBesideFigure(p, period, ownTrips)) : undefined;
      const ownEdgeWords = isOffPace(offPace, readOwnEdge) ? undefined : readOwnEdge;
      // CIV-4437: the stop's own first/last bus, else CIV-4430's rule; CIV-6221: its worked-out times from the edge that wrote the words.
      // CIV-6520: a row read on its own path has this stop's own edge, for all its buses here, where that is the pace the row shows here.
      const pathEdge = p.splitPathStop != null && period !== 'all' && !overnight && !lone.get(loneKey(slug, p))?.minutes?.size ? p.stopPeriodEdges?.[matchingStopId]?.ownEdge?.[period as PeriodKey] : undefined;
      // CIV-7587: at a stop only one of the row's paths serves, that path's own first / last bus, which no reading of the paths together replaces.
      const onePathEdge = p.splitPathStop != null || overnight || lone.get(loneKey(slug, p))?.minutes?.size ? undefined : stopOnOnePathEdge(p, matchingStopId, period);
      const ownPathEdge = edgeHasTimes(pathEdge) && newHeadway != null && Math.round(newHeadway) === Math.round(pathEdge.every) ? pathEdge : onePathEdge;
      const stopEdge = ownPathEdge ?? (periodText ? rowOwnEdgeAtStop(stopRow, period, matchingStopId, periodText, lone.get(loneKey(slug, p))?.minutes) : undefined);
      const atStopEdge = stopEdge && isOffPace(offPace, periodEdgeText(stopEdge)) ? undefined : stopEdge;
      // CIV-7590: words the build marks as the measuring stop's are only added to a number they agree with (addOwnTimes), so they never replace one.
      const sameTimes = p.stopPeriodEdges?.[matchingStopId]?.same?.includes(period as PeriodKey) === true;
      const marked = atStopEdge != null && !ownPathEdge && !words && !overnight && newHeadway != null && sameTimes;
      // CIV-6931: where the direction's words don't hold for this row, its own from / until does, with this stop's own time (Metra HC to Joliet at
      // Lemont, weekday PM peak: every 50 from 4:31 PM, not a bare every 50 for 3-7 PM).
      const rowEdge = !atStopEdge && !words && !ownEdgeWords && rowRuleWords(trips) != null && branchReadings && !overnight && newHeadway != null
        ? rowOwnWordsAtStop(p, period, matchingStopId, refStop != null && siblingIds.has(refStop), lone.get(loneKey(slug, p))?.minutes) : undefined;
      // Within one wait of the period's edge it is neither a late start nor an early end, as for the row's own words (rowOwnWordsAtStop).
      const ownEdge = marked ? (nearPeriodEdge(atStopEdge, period as PeriodKey) ? undefined : atStopEdge) : rowEdge && isOffPace(offPace, periodEdgeText(rowEdge)) ? undefined : rowEdge;
      // CIV-7588: the slowdown left out was this row's words here, so the row had no number for the route's own line to be compared with.
      const slowdownWords = isOffPace(offPace, stopEdge ? periodEdgeText(stopEdge) : wordsHere ?? readOwnEdge);
      const shown = atStopEdge && !marked ? periodEdgeText(atStopEdge) : words ?? ownEdgeWords;
      const shownEst = shown != null && !overnight ? estimatedMinutesOfWords(stopRow, period, matchingStopId, shown, marked ? undefined : atStopEdge) : undefined, shownWords = shown != null ? { periodText: shown, ...(shownEst ? { estimatedMinutes: shownEst } : {}) } : {};
      const existing = entry.branches.get(branchKey);
      read.add(p);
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
          ...(!overnight && (words ?? periodText ?? ownEdgeWords ?? atStopEdge) ? shownWords : {}),
          ...(onePathEdge && atStopEdge ? { onePathWords: true as const } : {}),
          ...(words && !overnight && rowRuleWords(trips) == null && lastStopEdgeText(p, period) == null ? { poolsWithWords: true as const } : {}),
          ...(ownEdge ? { ownEdge } : {}),
          ...(ownEdge && sameTimes ? { markedRow: p } : {}),
          ...(offPace ? { offPace, offPaceWaits } : {}),
          ...(offPaceWaits && [periodText, readOwnEdge, stopEdge && periodEdgeText(stopEdge), rowEdge && periodEdgeText(rowEdge)].some(w => isOffPace(offPace, w)) ? { paceLeftOut: offPaceWaits } : {}),
          ...(slowdownWords ? { slowdownWords: true as const } : {}),
          ...(period !== 'all' && stopEntry?.sharedOffPace?.[period as PeriodKey] != null ? { sharedOffPace: stopEntry.sharedOffPace[period as PeriodKey] } : {}),
          stopId: matchingStopId,
          ...(broughtWait != null ? { broughtWait } : {}),
          // #2109 (CIV-3852): the pooled value of the departures going to this destination at the stop (newer data only).
          ...(period !== 'all' && typeof p.stopPeriodDeparturesToward?.[matchingStopId]?.[period] === 'number' ? { toward: p.stopPeriodDeparturesToward[matchingStopId][period] as number } : {}),
          ...(tripsText !== undefined ? { tripsText } : {}),
          ...(p.splitPathStop != null && period !== 'all' && (ownTripsAtStop(p, matchingStopId, period as PeriodKey) ?? 0) < MIN_CARD_ROW_DEPARTURES ? { fewOnOwnPath: true } : {}),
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
  if (period !== 'all') { dropMarkedTimes(routeMap, directionFeaturesByKey, read, siblingIdsByAgency, period as PeriodKey); addOwnTimes(routeMap, period); dropNumbersThatDontFit(routeMap, period); }
  guardBroughtRows(routeMap, period);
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
        if (noTripsInPeriod(bitsByRoute.get(rid) ?? [], day as DayType, period as PeriodKey) !== false || endsOnlyAtStation(clicked, slug, rid, day, period)) continue;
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
        .map(b => ({ rKey: b.rKey, headsign: b.headsign, service: b.service, rowHeadway: b.rowHeadway, directionId: b.directionId, ...(b.periodText ? { periodText: b.periodText } : {}), ...(b.estimatedMinutes ? { estimatedMinutes: b.estimatedMinutes } : {}), ...(b.sharedEdge ? { sharedEdge: b.sharedEdge } : {}), ...(b.sharedOffPace != null ? { sharedOffPace: b.sharedOffPace } : {}), ...(b.paceLeftOut ? { paceLeftOut: b.paceLeftOut } : {}), ...(b.numberLeftOut != null ? { numberLeftOut: b.numberLeftOut } : {}), ...(b.overnightCard ? { overnightCard: b.overnightCard } : {}), ...(b.ownDestinationStop ? { ownDestinationStop: b.ownDestinationStop } : {}), ...(b.rangeLow != null ? { rangeLow: b.rangeLow } : {}), ...(b.poolsWithWords ? { poolsWithWords: b.poolsWithWords } : {}), ...(b.wordsAddTime ? { wordsAddTime: b.wordsAddTime } : {}), ...(b.tripsText ? { tripsText: b.tripsText } : {}), ...(b.ownTripsAtStop ? { ownTripsAtStop: b.ownTripsAtStop } : {}), ...(b.endStopId ? { endStopId: b.endStopId, ...endName(v.agencySlug, b.endStopId) } : {}) })),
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
