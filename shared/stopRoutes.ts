import type { ShapeProperties, TimePeriod } from './cardTypes';
import { branchDisplayPeriodHeadway, buildRouteFacts, buildRouteStopMetric, metricValueForPeriod, type RouteLabel } from './routeFacts';
import { buildSharedStopIndex } from './sharedStops';
import { partPeriodText, periodEdgeText } from './effectiveHeadway';
import { BRANCH_READINGS_ENABLED } from './rules/flags';
import { noNumberRowLabel } from './noticeCopy';
import { routeCardSharedStretchEdge } from './routeCardRows';
import { hasRegularServiceInPeriod, hasStretchRoles, routeContract } from './stretchCard';
import { overnightRowNumber } from './routeCardRowValue';
import { nightEdgeAt, nightTripsAt, ownOvernightTripsAt, readsNightCounts } from './stopOvernightOwn';
import { agencyNames } from './agencyName';
import { branchNamesPlace } from './format';
import { lonLatPoint, type LatLon } from './geoDistance';
import { lineEndOf, rowEndStopId, rowLoopsBackTo, withStationStops } from './rowEndStop';
import { rowRuleWords, rowTrips, unsteadyDirectionFallback } from './rowTrips';
import { compareRouteNumber } from './sortCompare';
import { inPlaceWords, noNumberWords } from './stopNoNumberWords';
import { linesCountEveryBus } from './idleStopRows';
import { dropRowsThatOnlyEnd, endsOnlyAtStation } from './endOnlyStationLines';
import { noTripsInPeriod } from './stopRoutePeriods';
import type { LeavingByAgency } from './leavingHours';
import { correctNoNumberLines, dropOtherNightsWords, keepLastLines } from './noNumberLines';
import { stopRowKeptAsMain } from './stopCardsKeptAsMain';
import { routeCardNoNumberWords } from './routeCardNotices';
import type { DayType } from './dayTypes';
import type { PeriodKey } from './config';
import { ownDeparturesInPeriod, stretchRowWithoutOwnTrips } from './ownDepartures';
import { loneTripWords } from './keptRowWords';
import { isHourInPeriod } from './rules/periods';
import { rowOwnStop } from './measuringStop';
import { MIN_CARD_ROW_DEPARTURES } from './rules/frequency';
import { dropMarkedTimes } from './stopMarkedTimes';
import { fewOwnTripsAtStop, keptByOwnTripsAtStop, noRowBusesLeave, ownTripsAtStop, variantOwnTripsRow } from './stopOwnTripsRows';
import { ownReadAt, stopOwnTripsFigure } from './stopOwnReads';
import { joinOwnReads, joinStopReads, stopRowsSayThreeTrips } from './stopThreeTrips';
import { fileHasMoreBuses, tripsKeptByName } from './tripsKeptAsWait';
import { edgeHasTimes } from './periodEdge';
import { dropWaitsOfFewBuses, stationsOfPoints, type StationOfStop } from './stopFewBuses';
import { estimatedMinutesOfWords, isOffPace, lateStartInstead, keepsLineWithoutWords, lastStopEdgeText, measuringStopEdges, nearPeriodEdge, rowOwnEdgeAtStop, rowOwnWordsAtStop, rowOwnEdgeText, stopOnOnePathEdge, stopOwnEdgeText, substituteBesideFigure, substituteEdgeText, withLoneEdges } from './stopEdgeWords';
import { leavingWhereOthersEnd, ownBusesLeave, rowLeavingFrom } from './stopLeavingValues';
import { keepTodaysNumbers, layersWithEveryBus } from './stopLeavingRows';
import { type StopBranch } from './stopRowFigures';
import { addOwnTimes, applyBranchReadings, dropNumbersThatDontFit, dropPooledRanges, dropUnevenSharedLines, dropUnservedRows, guardBroughtRows, hidesNightBuses, keepsCardWords, keepSharedTrips, keepsSharedLine, keepsTripCount, loneBusesOnce, namesFewerTrips, offPaceTripWords, outlastsNumber, poolOneDestinationRows, type Branch, type RouteHeads, type RouteMap } from './stopRowStages';
import { testRoutes } from './unevenStopRows';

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
   * CIV-7449: `own` is how many buses leave this stop, where the words count those and not the whole route's.
   */
  noNumber?: { rKey: string; text: string; own?: number };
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
export function noTripsAtStopInPeriod(p: ShapeProperties, stopId: string, period: TimePeriod, ownNight = period !== 'overnight' || readsNightCounts(p, period)): boolean {
  if (period === 'all' || (ownNight && stopRowKeptAsMain(p, period, stopId))) return false;
  const night = ownNight ? nightTripsAt(p, period, stopId) : undefined;
  if (night !== undefined) return night === 0;
  // CIV-4841: the stop-edges file says the row has no trips at this stop in the period.
  if (p.stopPeriodEdges?.[stopId]?.[period as PeriodKey]?.[2] === 0) return true;
  // CIV-5006 (#1544): the row's own destination's buses at this stop (CIV-4832 B, stopOwnDepartures) number none in the period
  // (Winnipeg BLUE to Downtown at stop 60029 read "16 trips from 6–9 AM" from its trips elsewhere on the route).
  const own = p.stopOwnDepartures?.[stopId] ?? (ownNight ? p.stopBranchDepartures?.[stopId] : undefined);
  if (own != null && (ownNight || period !== 'overnight') && !((own[period as PeriodKey] ?? 0) > 0)) return true;
  const wait = p.stopPeriodCoverageHeadways?.[stopId];
  return wait != null && period in wait && wait[period as PeriodKey] == null && typeof p.stopPeriodHeadways?.[stopId]?.[period as PeriodKey] !== 'number';
}

/**
 * The row's buses at a stop only a branch of it serves (CIV-7626); undefined elsewhere. Ahead of the stop-edges file, which can hold none
 * there where some leave (OC Transpo 39 to Place d'Orléans at 196, Sunday overnight, lost its row for 5 buses; CIV-7567).
 */
function branchTripsAtStop(p: ShapeProperties, stopId: string, period: PeriodKey): number | undefined {
  const counts = p.stopBranchDepartures?.[stopId];
  return counts == null ? undefined : counts[period] ?? 0;
}

/**
 * CIV-7567: whether the row's buses in the period are counted on the station's own record, which this card doesn't read. The file doesn't say
 * which bay they leave from, so a bay's own 0 proves nothing: OC Transpo 75 to Barrhaven Centre, weekday 2 to 6 AM, has 6 buses at
 * Lincoln Fields and none on any bay, and its line went from all 9 bays' cards.
 */
function busesOnStationOnly(p: ShapeProperties, period: TimePeriod, station: string | null | undefined, siblingIds: ReadonlySet<string>): boolean {
  if (!station || siblingIds.has(station) || period === 'all') return false;
  const night = nightTripsAt(p, period, station);
  return night === null || (night ?? ownTripsAtStop(p, station, period as PeriodKey) ?? branchTripsAtStop(p, station, period as PeriodKey) ?? 0) > 0;
}

/**
 * CIV-5405: the data counts the row's own buses at the stop, or its first and last bus there, and has none in the period at any of
 * the stop's points the row serves. Firm, unlike noTripsAtStopInPeriod's older-data guess, so no words keep the row: CTA 125 to
 * Mies Van Der Rohe & Pearson at stop 4626, weekday midday, read "every 16 min until 9:33 AM" where only Chestnut's buses come.
 * CIV-7626: a stop only a branch of the row serves has a count of its own (Pace 808 at Church/Madison, 3-7 PM: "every 58 min until 5:58
 * PM", last bus 1:17 PM).
 * CIV-7567: overnight too, where the row's number is the whole direction's (CIV-1764): OC Transpo 75 at Dominion, weekday, read
 * "every 42 min" for three destinations from 2 to 6 AM, and none of their buses come after 11:23 PM. A night's last buses can be on the next
 * day's list, so nightTripsAt is read first: SEPTA 63 to Overbrook Rail Station at 24439, Sunday, has four from 4:22 AM.
 */
function noOwnTripsHere(p: ShapeProperties, period: TimePeriod, siblingIds: ReadonlySet<string>, stationOf?: (stopId: string) => string | null | undefined): boolean {
  if (period === 'all' || (period === 'overnight' && !readsNightCounts(p, period))) return false;
  const here = [...siblingIds].filter(id => p.stopHeadways?.[id] != null || p.stopBranchDepartures?.[id] != null);
  if (stationOf && here.length > 0 && !noOwnTripsByDay(p, period, siblingIds) && here.some(id => busesOnStationOnly(p, period, stationOf(id), siblingIds))) return false;
  return here.length > 0 && here.every(id => !stopRowKeptAsMain(p, period, id) && (nightTripsAt(p, period, id) !== undefined ? nightTripsAt(p, period, id) : ownTripsAtStop(p, id, period as PeriodKey) ?? branchTripsAtStop(p, id, period as PeriodKey) ?? p.stopPeriodEdges?.[id]?.[period as PeriodKey]?.[2]) === 0);
}

/** The same before a branch's own stops and a night's own buses were read (CIV-7626, CIV-7567): whether the card listed the row then, so a route that loses its last one keeps a line. */
function noOwnTripsByDay(p: ShapeProperties, period: TimePeriod, siblingIds: ReadonlySet<string>): boolean {
  if (period === 'all' || period === 'overnight') return false;
  const here = [...siblingIds].filter(id => p.stopHeadways?.[id] != null);
  return here.length > 0 && here.every(id => (ownTripsAtStop(p, id, period) ?? p.stopPeriodEdges?.[id]?.[period]?.[2]) === 0);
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
    match?: { stopHw: number | undefined; matchingStopId: string | undefined; /** CIV-7591: kept by its own buses that leave (keptByLeaving). */ keptByLeaving?: boolean };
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
    if (!hasRegularServiceInPeriod(p, period) && !(c.ownTripsVariant && period === 'overnight')) return 'no-regular-service';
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
    && !c.match.keptByLeaving && !(c.match.matchingStopId && ownOvernightTripsAt(p, period, c.match.matchingStopId))) return 'no-figure-at-stop';
  if (!c.match.matchingStopId) return 'no-matching-stop';
  return null;
}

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

/**
 * CIV-1251 row 8: the Shared stretch row's time where the route card shows it (routeCardSharedStretchEdge, the card's own
 * decision), at a stop on the shared stretch (two or more of the direction's destinations serve it), so the same time is
 * never on two lines.
 */
function stampSharedEdges(routeMap: RouteMap, directionFeaturesByKey: Map<string, ShapeProperties[]>, headsignsAtStop: Map<string, Set<string>>, period: TimePeriod): void {
  const sharedEdgeByKey = new Map<string, ReturnType<typeof routeCardSharedStretchEdge>>();
  // CIV-7588: no change of pace on the line at a stop where the direction's buses don't run it (NJ Transit 113 at 16650, weekday evening).
  const offPace = new Set([...routeMap.values()].flatMap(e => [...e.branches.values()].filter(b => b.sharedOffPace != null).map(b => b.dirKey)));
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      if (!sharedEdgeByKey.has(b.dirKey)) {
        const features = directionFeaturesByKey.get(b.dirKey) ?? [];
        sharedEdgeByKey.set(b.dirKey, (headsignsAtStop.get(b.dirKey)?.size ?? 0) >= 2 ? routeCardSharedStretchEdge(features, b.directionId, period) : undefined);
      }
      const edge = sharedEdgeByKey.get(b.dirKey);
      const leftOut = edge != null && !b.overnightCard && (edge.then != null || edge.before != null) && offPace.has(b.dirKey);
      if (leftOut) b.sharedPaceLeftOut = true;
      if (leftOut && edge.before != null && edge.then == null) b.sharedStartLeftOut = true;
      if (edge && !b.overnightCard && !leftOut) b.sharedEdge = { text: periodEdgeText(edge), every: edge.every, ...(edge.est?.length ? { estimated: edge.est } : {}) };
    }
  }
}

/**
 * CIV-7668 (Strategy, 2026-12-26): stop lines, by name (agency::route id::direction|day|part of the day), that keep their words where another platform has
 * more of the line's trips. RTD GS at Downtown Boulder Station: 6:52 and 8:21 AM leave Gate 33700, and the lone 8:21 saved at Gate 18977 is almost
 * certainly the same bus, so the busier gate would count 3 trips. Goes with CIV-7277 step 1, which has this line as a test.
 */
export const KEEPS_FIRST_PLATFORM: ReadonlySet<string> = new Set(['rtd-denver::GS::1|Weekday|amPeak']);

/** What buildStopRoutes reads. */
export interface StopRoutesArgs {
  siblingIdsByAgency: Record<string, Set<string>>;
  routesByAgency: Record<string, Set<string>>;
  /** CIV-1052: each route's routePeriodBits at the stop and its siblings (undefined where a stop has no field). */
  routePeriodBitsByAgency?: Record<string, Map<string, Array<number | undefined>>>;
  /** CIV-7449: the buses leaving each stop by hour (the stop-edges file) and each stop's station, for a line with no figure. Without them it keeps the route card's words. */
  leavingByAgency?: LeavingByAgency;
  /** CIV-7593: each stop's station, where the layers hold no stop points to say it (Atlas Studio). */
  stationsByAgency?: Record<string, StationOfStop>;
  layers: Record<string, GeoJSON.FeatureCollection>;
  day: string;
  period: TimePeriod;
  /** CIV-7668: the clicked stop, and the stops its card reads without a known station's other platforms (guardBroughtRows). */
  clicked?: { slug: string; stopId: string; ownIds: ReadonlySet<string> };
  /** CIV-1959 B3: a stop on a branch shows its piece's reading, tail words or the no-number words. */
  branchReadings?: boolean;
}

/**
 * Every route that serves the stop (or its siblings) in the day and period, with one branch per direction and destination. Where some buses only end
 * at the stop its rows read the others, and keep today's number or words where leaving those out would make the row look more frequent or lose a true time (CIV-7591).
 */
export function buildStopRoutes(args: StopRoutesArgs): StopRoute[] {
  const routes = routesAtStop(args), { layers, siblingIdsByAgency, routesByAgency, day, period } = args;
  const everyBus = layersWithEveryBus(layers, routesByAgency, siblingIdsByAgency, day);
  if (!everyBus) return testRoutes(routes, period);
  const featuresOf = (slug: string, routeKey: string) => (layers[slug]?.features ?? []).map(f => f.properties as unknown as ShapeProperties)
    .filter(p => p.day === day && (p as { stopId?: unknown }).stopId == null && `${slug}::${p.routeId}` === routeKey);
  return testRoutes(keepTodaysNumbers(routes, routesAtStop({ ...args, layers: everyBus }), period, featuresOf, slug => siblingIdsByAgency[slug] ?? new Set()), period);
}

/** The stop's routes and rows on the figures it is given. */
function routesAtStop({ siblingIdsByAgency, routesByAgency, routePeriodBitsByAgency, leavingByAgency, stationsByAgency, layers, day, period, clicked, branchReadings = BRANCH_READINGS_ENABLED }: StopRoutesArgs): StopRoute[] {

  const routeMap: RouteMap = new Map();
  const stationsRead = new Map<string, StationOfStop>();
  /** An agency's stations by stop, read from its stop points where the caller gives none. */
  const stationsHere = (slug: string): StationOfStop => stationsRead.get(slug) ?? stationsRead.set(slug, stationsByAgency?.[slug] ?? stationsOfPoints(layers[slug].features)).get(slug)!;
  /** Each agency's own names for a number two of them share here (dropUnservedRows). */
  const heads: RouteHeads = new Map();
  /** A route's entry in routeMap, made on first use (CIV-5212: the pattern rows and the lone-trip rows share it). */
  const routeEntry = (slug: string, facts: ReturnType<typeof buildRouteFacts>) => {
    heads.set(`${slug}::${facts.shortName}`, stopRouteHead(slug, facts));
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
  // CIV-7795: the stop a row ends at; read from its line only where the sign names no place, as only those rows are named after it.
  const stopPoints = new Map<string, Map<string, LatLon>>();
  const pointsOf = (slug: string) => stopPoints.get(slug) ?? stopPoints.set(slug, new Map(layers[slug].features.flatMap(f => f.geometry?.type === 'Point' && f.properties?.stopId != null
    ? [[String(f.properties.stopId), lonLatPoint(f.geometry.coordinates)] as const] : []))).get(slug)!;
  // The card's stops and every stop of their station: a bus that ends at another platform goes nowhere from here (Brampton 11 at Lisgar GO).
  const stationStops = new Map<string, Set<string>>();
  const hereAndStation = (slug: string) => stationStops.get(slug) ?? stationStops.set(slug, withStationStops(siblingIdsByAgency[slug], layers[slug]?.features ?? [])).get(slug)!;
  const rowEnd = (slug: string, p: ShapeProperties, geometry: GeoJSON.Geometry | null): Pick<Branch, 'endStopId' | 'loopsHere' | 'endsHere'> => {
    if (branchNamesPlace(p.headsign, p.routeShortName ?? '', p.routeLongName ?? null)) return p.stopOrder?.length ? { endStopId: p.endStopId ?? p.stopOrder[p.stopOrder.length - 1] } : {};
    const endStopId = rowEndStopId(p, lineEndOf(geometry), pointsOf(slug), layers[slug].features.map(f => f.properties as unknown as ShapeProperties));
    return endStopId == null ? {} : { endStopId, ...(rowLoopsBackTo(p, endStopId, hereAndStation(slug)) ? { loopsHere: true as const } : hereAndStation(slug).has(endStopId) ? { endsHere: true as const } : {}) };
  };
  const endName = (slug: string, id: string) => {
    const name = hereAndStation(slug).has(id) ? '' : stopNameBySlug.get(slug)?.get(id) ?? '';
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
  type LoneTrips = { slug: string; p: ShapeProperties; geometry: GeoJSON.Geometry | null; stopId: string; minutes: Set<number>; byStop: Map<string, readonly number[]> };
  const lone = new Map<string, LoneTrips>();
  /** The routes with lone trips on the day's list that are another night's (CIV-7567). */
  const otherNights = new Set<string>();
  /** Those of them a night bus there goes past, for the card to weigh once its other lines are settled (TTC 334 to Kennedy at 14950, Saturday). */
  const idleLone: typeof lone = new Map();
  if (period !== 'all') {
    for (const [slug, fc] of Object.entries(layers)) {
      const siblingIds = siblingIdsByAgency[slug] || new Set<string>();
      const routeIds = routesByAgency[slug] || new Set<string>();
      for (const f of fc.features) {
        const p = f.properties as unknown as ShapeProperties;
        if (!p.stopLoneDepartures || stopRowSkipReason(p, period, { routeIds, day }) != null) continue;
        for (const sId of [...siblingIds].sort()) {
          const minutes = p.stopLoneDepartures[sId];
          // CIV-7567: the night's own count holds its lone trips too, so where it is 0 the day's list has another night's (SEPTA 68 at 356, Saturday). A
          // bay's can be on its station's record (OC Transpo 75 to Cambrian at Tunney's Pasture, Saturday).
          if (!minutes?.length) continue;
          const key = loneKey(slug, p), add = (to: typeof lone) => {
            const entry = to.get(key) ?? to.set(key, { slug, p, geometry: f.geometry, stopId: sId, minutes: new Set(), byStop: new Map() }).get(key)!;
            for (const m of minutes) entry.minutes.add(m);
            entry.byStop.set(sId, [...(entry.byStop.get(sId) ?? []), ...minutes]);
          };
          if ((nightTripsAt(p, period, sId) ?? nightTripsAt(p, period, leavingByAgency?.[slug]?.stationOf(sId) ?? sId)) === 0) { otherNights.add(buildRouteFacts(p, slug).shortName); if (period === 'overnight' && p.stopNightsElsewhere?.[sId]?.length) add(idleLone); continue; }
          add(lone);
        }
      }
    }
  }

  for (const [slug, fc] of Object.entries(layers)) {
    const siblingIds = siblingIdsByAgency[slug] || new Set<string>();
    if (siblingIds.size === 0) continue;
    const stationAt = leavingByAgency?.[slug]?.stationOf;

    // Get all routeIds served by any sibling stop in this agency directly from currentStop.routesByAgency
    const routeIds = routesByAgency[slug] || new Set<string>();

    // #2121: a row kept only by its own trips at the stop (ownAtStop below) is read after every other feature, and only
    // where its destination has no row yet: it adds a row, never replaces or joins one.
    const queue = [...fc.features];
    const late = new Set<unknown>();
    const ownTripsVariants = new Set<unknown>();
    for (const f of queue) {
      // CIV-7591: `p` counts only the buses that leave, `published` the ones the data gives. A row is listed or not by the published ones: leaving out
      // the buses that end here never adds a line.
      const published = f.properties as unknown as ShapeProperties;
      const p = rowLeavingFrom(published, siblingIds, period);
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
      const skip = stopRowSkipReason(published, period, { routeIds, day, periodText, keepLine, trips, siblingIds, ownTripsVariant });
      // CIV-7567: not where its lone trips are at one of a station's bays and its count on the station's own record, which holds them already:
      // together they'd count twice (GCRTA 28-28A at Stokes Windermere, Saturday overnight: 5 lone trips of its 7, "12 trips"). The lone trips read as before.
      const nights = readsNightCounts(p, period);
      const loneElsewhere = nights && !!lone.get(loneKey(slug, p)) && ![...siblingIds].some(id => ownOvernightTripsAt(published, period, id) && published.stopLoneDepartures?.[id]?.length);
      if ((skip === 'no-own-service' || (skip === 'no-regular-service' && nights)) && !late.has(f) && !loneElsewhere && variantOwnTripsRow(published, period, siblingIds)) { late.add(f); ownTripsVariants.add(f); queue.push(f); continue; }
      if (skip != null) continue;
      // CIV-7591: none of its buses leave here, so there is no line: Dayton 16 to Downtown at 3068, weekday 3-7 PM, read "Irregular" for one that ends.
      // Overnight it stays for now: the destinations whose buses do come are listed in its place (CIV-7567).
      if (p !== published && period !== 'overnight' && noOwnTripsHere(p, period, siblingIds, stationAt) && ![...(lone.get(loneKey(slug, p))?.minutes ?? [])].some(m => isHourInPeriod(Math.floor(m / 60), period as PeriodKey))) continue;
      const ownAtStop = stopRowSkipReason(published, period, { routeIds, day, periodText, keepLine, trips }) === 'ownless-row';
      if (ownAtStop && !late.has(f)) { late.add(f); queue.push(f); continue; }

      // Only include features whose shape actually covers any of the sibling stops.
      // CIV-3734 (#2076, Ryan picked "1"): a station's card is the same whichever platform was clicked. Among the station's
      // stops the row serves, it reads the one with the most frequent value (the order the stops are listed in, which starts
      // at the clicked one, no longer decides): BART Yellow at SFIA evening reads Y10-2's "Shared stretch every 15 min" from
      // either platform.
      const matchAt = (row: ShapeProperties, keptAt?: (sId: string) => boolean) => {
        let stopHw: number | undefined = undefined;
        let matchingStopId: string | undefined = undefined;
        // CIV-7668: a platform the row has no trips at in the period is read only where it has none at any (WMATA Blue at Rosslyn on weekends
        // leaves one platform by day and the other in the evening; the idle one tied, won and took the row off the card). Overnight has its own verdict.
        const idle = (id: string) => period !== 'overnight' && noTripsAtStopInPeriod(row, id, period);
        // With equal waits, the platform more of the row's own trips leave from (Valley Metro B at Baseline/Central Ave, Sunday evening: 10 and 2).
        const moreOwn = (id: string, than: string | undefined) => than != null && period !== 'all' && period !== 'overnight'
          && !KEEPS_FIRST_PLATFORM.has(`${slug}::${row.routeId}::${row.directionId ?? 0}|${day}|${period}`)
          && (ownTripsAtStop(row, id, period) ?? 0) > (ownTripsAtStop(row, than, period) ?? 0)
          // Never for a number its trips there don't keep up: the card keeps the words it had (Walla Walla 300, weekday evening: "3 trips from 7–9 PM").
          && !outlastsNumber(row.stopPeriodCoverageHeadways?.[id]?.[period], stopHw);
        const platforms = [...siblingIds].sort();
        let repicked = false;
        for (const sId of [...platforms.filter(id => !idle(id)), ...platforms.filter(idle)]) {
          if (matchingStopId && idle(sId)) break;
          // #2271 (CIV-4429), CIV-6774: no destination where none of this row's buses leave.
          if (noRowBusesLeave(row, sId)) continue;
          const service = buildRouteStopMetric(row, sId, sharedIndexBySlug.get(slug));
          const hw = metricValueForPeriod(service, period);
          const fewHere = !periodText && !keepLine && period !== 'all' && period !== 'overnight' && (row.stopOwnDepartures?.[sId]?.[period as PeriodKey] ?? 0) > 0
            && fewOwnTripsAtStop(row, period, siblingIds);
          const ownOvernight = !periodText && !keepLine && ownOvernightTripsAt(row, period, sId);
          if (hw != null ? stopHw == null || hw < stopHw || (hw === stopHw && moreOwn(sId, matchingStopId)) : !matchingStopId && (((periodText || keepLine || fewHere) && row.stopHeadways?.[sId] != null) || ownOvernight || keptAt?.(sId))) {
            repicked = hw != null && hw === stopHw;
            stopHw = hw ?? undefined;
            matchingStopId = sId;
          }
        }
        // The row was read at an idle platform, or at an emptier one with the same wait, before CIV-7668.
        if (matchingStopId && !repicked && !idle(matchingStopId)) {
          repicked = platforms.some(id => {
            if (!idle(id) || noRowBusesLeave(row, id)) return false;
            const hw = metricValueForPeriod(buildRouteStopMetric(row, id, sharedIndexBySlug.get(slug)), period);
            return hw != null && (stopHw == null || hw < stopHw || (hw === stopHw && id < matchingStopId!));
          });
        }
        const kept = matchingStopId != null && keptAt?.(matchingStopId) === true;
        return stopRowSkipReason(row, period, { routeIds, day, periodText, keepLine, trips, siblingIds, match: { stopHw, matchingStopId, keptByLeaving: kept } }) == null && matchingStopId
          ? { stopHw: stopHw as number | undefined, matchingStopId: matchingStopId as string, kept, repicked } : null;
      };
      const asPublished = p === published ? undefined : matchAt(published);
      const match = asPublished === null ? null : matchAt(p, asPublished && (sId => ownBusesLeave(p, period, sId)));
      if (!match) continue;
      const { stopHw, matchingStopId, repicked } = match;
      // CIV-7567: with no figure here and none of its buses on the day's own list, only the night's own count lists it, so it too goes in place of
      // another or not at all: CTA 62 to Archer & Neva at 326, Sunday, has 5 of the 6 buses the route's own line counts.
      if (!late.has(f) && period === 'overnight' && stopHw == null && !periodText && !keepLine && nightEdgeAt(p, matchingStopId) && !ownTripsAtStop(p, matchingStopId, period)) {
        late.add(f); ownTripsVariants.add(f); queue.push(f); continue;
      }
      // CIV-3861: whether this pattern has trips at the stop in the period; a row none of whose patterns do is left off below.
      // Overnight on night-verdict data reads the route card's row instead (CIV-1764).
      // A row kept for its line alone (keepLine) that can name no trips either goes by the same rule: at a stop none of its buses come
      // to in the period it only said "Irregular" (Chapel Hill FCX westbound at 8552246, weekday AM peak; CIV-3861).
      const inPlace = ownTripsVariant && nights;
      // CIV-7567: one listed in place of another gives the count of its own buses, in the hours the route's leave where those are all its own.
      const tripsText = period === 'all' ? undefined : inPlace ? inPlaceWords(p, matchingStopId, siblingIds, [...(lone.get(loneKey(slug, p))?.minutes ?? [])], leavingByAgency?.[slug], published) : noNumberWords(p, matchingStopId, period, siblingIds, [...(lone.get(loneKey(slug, p))?.minutes ?? [])], published);
      const namesTrips = tripsText !== noNumberRowLabel({ nightView: false });
      const named = periodText || (keepLine && namesTrips) || (period === 'overnight' && p.directionFilterHeadwayByPeriod !== undefined);
      const servedAt = (row: ShapeProperties, sId: string, kept = false) => !noOwnTripsHere(row, period, siblingIds, stationAt) && (named || kept || !noTripsAtStopInPeriod(row, sId, period));
      const listedStop = asPublished?.matchingStopId ?? matchingStopId;
      const served = servedAt(p, matchingStopId, match.kept) && (!asPublished || servedAt(published, listedStop)) ? 1 : 0;
      const listed = !inPlace && !noOwnTripsByDay(published, period, siblingIds) && (named || !noTripsAtStopInPeriod(published, listedStop, period, false)) ? 1 : 0;

      // A line the fixes above moved to the clicked platform is new to its card too (CTA Purple at 30386: "Irregular" before CIV-7668).
      const brought = repicked || (clicked?.slug === slug && clicked.stopId !== matchingStopId && !clicked.ownIds.has(matchingStopId));
      const broughtWait = brought && period !== 'all' && period !== 'overnight' ? p.stopPeriodCoverageHeadways?.[matchingStopId]?.[period] : undefined;

      const dirId = (p as any).directionId ?? 0;
      const facts = buildRouteFacts(p, slug);
      const branchKey = `${dirId}::${p.headsign ?? ''}`;
      // CIV-7567: overnight, only in place of a destination none of whose buses come, and then every destination that has some. Where no
      // destination had a row, the route's own line stays, which counts them all (CTA 9 at 929, Sunday: "4 trips from 2-4 AM").
      // Checked before the route is listed, or a row left out would give the card its agency's name (the subway's 4 read as Bee-Line's at 100018).
      if (inPlace && ![...routeMap.get(facts.shortName)?.branches.values() ?? []].some(b => b.noBus || b.inPlace)) continue;
      const entry = routeEntry(slug, facts);
      const sameSign = inPlace && !!entry.branches.get(branchKey)?.noBus;
      if (late.has(f) && entry.branches.has(branchKey) && !sameSign) {
        // CIV-6526: its buses still stop here, so the destination's row is more than one pattern's and reads the stop's own figure
        // (poolOneDestinationRows): NFTA 2 toward Downtown, weekday evening, read one origin's 2 trips where 4 come every 60.
        // A variant kept only for its own buses (CIV-6578) leaves a destination already listed as it was.
        if (!ownTripsVariant && period !== 'all' && period !== 'overnight' && (ownTripsAtStop(p, matchingStopId, period as PeriodKey) ?? 0) > 0) entry.branches.get(branchKey)!.patterns += 1;
        continue;
      }
      const inDirection = [...entry.branches.values()].filter(b => b.directionId === dirId);
      if (ownTripsVariant && inDirection.some(b => b.served > 0 && !b.inPlace)) continue;
      if (sameSign) entry.branches.delete(branchKey);
      // CIV-1764: Overnight reads the route card's Overnight row (the night verdict) where the data carries it, as the card does.
      // CIV-6506: kept only for its own overnight buses, it reads its trips, never the direction's verdict (ownOvernightTripsAt).
      const ownOnly = (inPlace || (stopHw == null && !periodText && !keepLine)) && ownOvernightTripsAt(p, period, matchingStopId);
      const overnight = period === 'overnight' && !ownOnly && p.directionFilterHeadwayByPeriod !== undefined ? routeOvernight(slug, fc, p) : null;
      // Prefer stop-specific headway over feature headway; keep the best (lowest) when deduping.
      const service = buildRouteStopMetric(p, matchingStopId, sharedIndexBySlug.get(slug));
      // #1667: the range's low end only where the stop shows its own published value (not a shared-stretch pooled one).
      // CIV-7591: where some of the row's own buses end here, its line reads the ones that leave. Where only other rows' do, it gains no
      // range from them (CTtransit 16203 to Foxon Rd at 4416).
      const leavesHere = overnight ? undefined : leavingWhereOthersEnd(p, period, matchingStopId);
      const lowEnd = period !== 'all' && metricValueForPeriod(service, period) === p.stopPeriodHeadways?.[matchingStopId]?.[period]
        ? p.stopPeriodRangeLows?.[matchingStopId]?.[period] ?? undefined : undefined;
      const rangeLow = leavesHere == null && lowEnd !== ((f.properties as unknown as ShapeProperties).stopPeriodRangeLows?.[matchingStopId]?.[period as PeriodKey] ?? undefined) ? undefined : lowEnd;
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
      // CIV-7588: a change of pace this row's own buses don't run at this stop is left out of its words.
      const stopEntry = p.stopPeriodEdges?.[matchingStopId], offPace = period === 'all' || keepsCardWords(slug, facts.shortName, p, matchingStopId, siblingIds, period) ? undefined : stopEntry?.offPace?.[period as PeriodKey], offPaceWaits = offPace && stopEntry?.offPaceWaits?.[period as PeriodKey];
      const keptTrips = period !== 'all' && keepsTripCount(slug, facts.shortName, p, matchingStopId, period, siblingIds), offPaceTrips = offPace && !keptTrips ? offPaceTripWords(p, matchingStopId, period as PeriodKey, lone.get(loneKey(slug, p))?.byStop, id => stationsHere(slug).get(id)) : undefined;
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
      const onePathEdge = leavesHere != null || p.splitPathStop != null || overnight || lone.get(loneKey(slug, p))?.minutes?.size ? undefined : stopOnOnePathEdge(p, matchingStopId, period);
      const ownPathEdge = edgeHasTimes(pathEdge) && newHeadway != null && Math.round(newHeadway) === Math.round(pathEdge.every) ? pathEdge : onePathEdge;
      const stopEdge = ownPathEdge ?? (periodText ? rowOwnEdgeAtStop(stopRow, period, matchingStopId, periodText, lone.get(loneKey(slug, p))?.minutes) : undefined);
      const atStopEdge = stopEdge && isOffPace(offPace, periodEdgeText(stopEdge)) ? undefined : stopEdge;
      // CIV-7591: its own from / until beside a wait the leaving buses keep, else how many there are and when. A lone trip its own times
      // don't hold could be earlier or later, so then none.
      const loneApart = [...(lone.get(loneKey(slug, p))?.minutes ?? [])].some(m => !p.stopLoneInOwn?.[matchingStopId]?.includes(m));
      const leavingOwn = leavesHere && ownTrips != null && !loneApart ? p.stopPeriodEdges?.[matchingStopId]?.ownEdge?.[period as PeriodKey] : undefined;
      const leavingEdge = leavingOwn && isOffPace(offPace, periodEdgeText(leavingOwn)) ? undefined : leavingOwn;
      // CIV-7590: words the build marks as the measuring stop's are only added to a number they agree with (addOwnTimes), so they never replace one.
      const sameTimes = p.stopPeriodEdges?.[matchingStopId]?.same?.includes(period as PeriodKey) === true;
      const marked = leavesHere == null && atStopEdge != null && !ownPathEdge && !words && !overnight && newHeadway != null && sameTimes;
      // CIV-6931: where the direction's words don't hold for this row, its own from / until does, with this stop's own time (Metra HC to Joliet at
      // Lemont, weekday PM peak: every 50 from 4:31 PM, not a bare every 50 for 3-7 PM).
      const rowEdge = !atStopEdge && !words && !ownEdgeWords && rowRuleWords(trips) != null && branchReadings && !overnight && newHeadway != null
        ? rowOwnWordsAtStop(p, period, matchingStopId, refStop != null && siblingIds.has(refStop), lone.get(loneKey(slug, p))?.minutes) : undefined;
      // Within one wait of the period's edge it is neither a late start nor an early end, as for the row's own words (rowOwnWordsAtStop).
      const ownEdge = marked ? (nearPeriodEdge(atStopEdge, period as PeriodKey) ? undefined : atStopEdge) : rowEdge && isOffPace(offPace, periodEdgeText(rowEdge)) ? undefined : rowEdge;
      // CIV-7588: the slowdown left out was this row's words here, so the row had no number for the route's own line to be compared with.
      const slowdownWords = isOffPace(offPace, leavesHere != null ? leavingOwn && periodEdgeText(leavingOwn) : stopEdge ? periodEdgeText(stopEdge) : wordsHere ?? readOwnEdge);
      const shown = leavesHere != null ? leavingEdge && periodEdgeText(leavingEdge) : atStopEdge && !marked ? periodEdgeText(atStopEdge) : words ?? ownEdgeWords;
      // CIV-7605: a slow start left out never leaves the number alone where this row's buses start late here (NJ Transit 113, weekday PM peak).
      const lateStart = shown == null && !overnight ? lateStartInstead(offPace, leavesHere != null ? [leavingOwn && periodEdgeText(leavingOwn)] : [periodText, readOwnEdge, stopEdge && periodEdgeText(stopEdge), rowEdge && periodEdgeText(rowEdge)]) : undefined;
      const shownEst = shown != null && !overnight ? estimatedMinutesOfWords(stopRow, period, matchingStopId, shown, leavingEdge ?? (marked ? undefined : atStopEdge)) : undefined;
      const shownWords = shown != null ? { periodText: shown, ...(shownEst ? { estimatedMinutes: shownEst } : {}) } : {};
      const existing = entry.branches.get(branchKey);
      read.add(p);
      const patterns = (existing?.patterns ?? 0) + 1;
      const servedPatterns = (existing?.served ?? 0) + served;
      // CIV-6924: every pattern's own buses here, so a row whose other patterns don't run in the period still counts as one.
      const ownRead = joinOwnReads(existing?.ownRead, ownReadAt(p, matchingStopId, period));
      const stopReads = joinStopReads(existing?.stopReads, siblingIds, id => ownReadAt(p, id, period));
      const noBus = !served && existing?.noBus !== false && noOwnTripsHere(p, period, siblingIds, stationAt);
      const elsewhere = period === 'overnight' ? [...siblingIds].flatMap(id => p.stopNightsElsewhere?.[id] ?? []) : [];
      // One of its patterns going there is enough to name it.
      const nightsElsewhere = !(period === 'overnight' && [...siblingIds].some(id => p.stopNightsElsewhere?.[id])) ? existing?.nightsElsewhere : existing?.nightsElsewhere ? elsewhere.filter(end => existing.nightsElsewhere!.includes(end)) : elsewhere;
      if (existing) { existing.patterns = patterns; existing.served = servedPatterns; existing.listed += listed; existing.noBus = noBus; existing.nightsElsewhere = nightsElsewhere; existing.ownRead = ownRead; existing.stopReads = stopReads; }
      // CIV-4223: two patterns to one destination with the same value: the row reads the one with more trips in the period, so its
      // words count them (rtcsnv 110 Saturday PM read "2 trips from 6-7 PM" from its short pattern, for a destination of 9).
      const moreTrips = existing != null && newHeadway != null && newHeadway === existing.service.value && period !== 'all'
        && ownDeparturesInPeriod(p.departuresByHour ?? {}, period as PeriodKey) > (existing.trips ?? 0);
      if (!existing || moreTrips || (newHeadway != null && (existing.service.value == null || newHeadway < existing.service.value))) {
        entry.branches.set(branchKey, {
          rKey: facts.key,
          headsign: p.headsign ?? null,
          ...rowEnd(slug, p, f.geometry),
          service: inPlace ? { value: null, provenance: 'none' } : service.value == null && standIn != null && !periodText
            ? { ...service, value: standIn, provenance: 'all-day-summary' }
            : service,
          // A destination row says how often that destination comes (CIV-918): the branch's own value, the
          // same number its row on the route card shows. The stop's value counts every trip of the
          // direction (504A and 504B together at King and Bay), so it would overstate a destination.
          // #2121: a row kept by its own trips at the stop reads those trips there (RIPTA 60 W Main Rd, not the stop's pooled 31).
          // CIV-7567: one listed in place of another gives its trips, never a wait (Strategy, 2026-12-26).
          rowHeadway: overnight ? overnightRowNumber(p, overnight.contract)
            : inPlace ? null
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
          ...(!overnight && (leavingEdge ?? words ?? periodText ?? ownEdgeWords ?? atStopEdge) ? shownWords : {}),
          ...(lateStart === 'trips' ? { startsLate: true as const } : lateStart ? { periodText: periodEdgeText(lateStart), ...(lateStart.est?.length ? { estimatedMinutes: lateStart.est } : {}) } : {}),
          ...(onePathEdge && atStopEdge ? { onePathWords: true as const } : {}),
          ...(words && leavesHere == null && !overnight && rowRuleWords(trips) == null && lastStopEdgeText(p, period) == null ? { poolsWithWords: true as const } : {}),
          ...(ownEdge && leavesHere == null ? { ownEdge } : {}),
          ...(ownEdge && leavesHere == null && sameTimes ? { markedRow: p } : {}),
          ...(offPace ? { offPace, offPaceWaits } : {}),
          ...(offPaceWaits && [periodText, readOwnEdge, stopEdge && periodEdgeText(stopEdge), rowEdge && periodEdgeText(rowEdge), leavingOwn && periodEdgeText(leavingOwn)].some(w => isOffPace(offPace, w)) ? { paceLeftOut: offPaceWaits } : {}),
          ...(slowdownWords ? { slowdownWords: true as const } : {}),
          ...(keepsSharedLine(slug, facts.shortName, p, siblingIds, period) ? { sharedKept: true as const } : period !== 'all' && stopEntry?.sharedOffPace?.[period as PeriodKey] != null ? { sharedOffPace: stopEntry.sharedOffPace[period as PeriodKey] } : {}),
          ...(period !== 'all' && stopEntry?.sharedTrips?.[period as PeriodKey] ? { sharedTrips: stopEntry.sharedTrips[period as PeriodKey] } : {}),
          stopId: matchingStopId,
          ...(broughtWait != null ? { broughtWait } : {}),
          // #2109 (CIV-3852): the pooled value of the departures going to this destination at the stop (newer data only).
          ...(period !== 'all' && typeof p.stopPeriodDeparturesToward?.[matchingStopId]?.[period] === 'number' ? { toward: p.stopPeriodDeparturesToward[matchingStopId][period] as number } : {}),
          // CIV-7605: a line left with its trips here gives its own destination's, each bus once, though two of the card's stops hold it.
          ...(tripsText !== undefined ? { tripsText: offPace && !inPlace && !keptTrips ? offPaceTrips
            ?? noNumberWords(p, matchingStopId, period as PeriodKey, siblingIds, loneBusesOnce(lone.get(loneKey(slug, p))?.byStop, matchingStopId), published) : tripsText } : {}),
          ...(namesFewerTrips(offPaceTrips, tripsText) ? { tripsFell: true as const } : {}),
          ...(p.splitPathStop != null && period !== 'all' && (ownTripsAtStop(p, matchingStopId, period as PeriodKey) ?? 0) < MIN_CARD_ROW_DEPARTURES ? { fewOnOwnPath: true } : {}),
          dirKey,
          patterns,
          served: servedPatterns,
          marks: p.stopUneven?.[matchingStopId],
          ownRead,
          stopReads,
          listed: (existing?.listed ?? 0) + (existing ? 0 : listed),
          noBus,
          ...(nightsElsewhere ? { nightsElsewhere } : {}),
          ...(inPlace ? { inPlace: true as const } : {}),
          ...(rangeLow != null ? { rangeLow } : {}),
          ...(period !== 'all' ? { trips: ownDeparturesInPeriod(p.departuresByHour ?? {}, period as PeriodKey), busesHere: ownTripsAtStop(p, matchingStopId, period as PeriodKey) } : {}),
        });
      }
    }
  }
  // CIV-4537: a stop whose only service for a route's direction is lone trips has no row above; it gets one with no figure that
  // reads those trips ("1 trip from 4–5 AM"), unless the period has none of them.
  /** A destination's row that reads its lone trips; none where the period has none of them. */
  const loneRow = ({ slug, p, geometry, stopId, minutes }: LoneTrips): Branch | null => {
    const dirId = (p as any).directionId ?? 0, words = loneTripWords([...minutes], period, noNumberRowLabel({ nightView: false }));
    if (words === noNumberRowLabel({ nightView: false })) return null;
    return {
      rKey: buildRouteFacts(p, slug).key,
      headsign: p.headsign ?? null,
      ...rowEnd(slug, p, geometry),
      service: { value: null, provenance: 'none' },
      rowHeadway: null,
      directionId: dirId,
      stopId,
      tripsText: words,
      // GO at West Harbour, weekday 3-7 PM: "every 45" was the wait between one train to Confederation and this one.
      ...(p.arriveOnlyStops?.includes(stopId) || leavingWhereOthersEnd(p, period, stopId) === 0 ? { loneWhereRowEnds: true as const } : {}),
      ...(period === 'overnight' && p.stopNightsElsewhere?.[stopId] ? { nightsElsewhere: p.stopNightsElsewhere[stopId] } : {}),
      dirKey: `${slug}::${p.routeId}::${dirId}`,
      patterns: 1,
      served: 1,
      listed: 1,
      ownRead: ownReadAt(p, stopId, period),
    };
  };
  for (const trips of lone.values()) {
    const { slug, p } = trips, dirId = (p as any).directionId ?? 0;
    const facts = buildRouteFacts(p, slug);
    const existing = routeMap.get(facts.shortName);
    // Only a row with trips here counts: a served-0 row is dropped below, which took the lone trips with it (Kingston 2's
    // 4:42 AM at St. Lawrence College read "Irregular" overnight).
    // CIV-5486 (#1700): by destination, not direction: another destination's row at the stop doesn't carry these trips (TTC 320 weekday
    // at 11902: Eglinton's 4:53 and 5:08 AM lone trips vanished once the Steeles row reached the stop).
    const own = existing?.branches.get(`${dirId}::${p.headsign ?? ''}`);
    if (own && own.served > 0) continue;
    const row = loneRow(trips);
    if (row) (existing ?? routeEntry(slug, facts)).branches.set(`${dirId}::${p.headsign ?? ''}`, row);
  }
  stampSharedEdges(routeMap, directionFeaturesByKey, headsignsAtStop, period);
  // CIV-1959 B3 (BRANCH_READINGS_ENABLED): a stop on a branch shows its own piece, never the trunk's figure.
  if (branchReadings && period !== 'all') applyBranchReadings(routeMap, directionFeaturesByKey, period);
  poolOneDestinationRows(routeMap, headsignsAtStop, period);
  const dropped = dropUnservedRows(routeMap, period, heads, (name, slug, left) => period !== 'all' && linesCountEveryBus(name, slug, left, { siblingIdsByAgency, routesByAgency, leavingByAgency, layers, day: day as DayType, period }));
  // CIV-7567: a line read from another night's lone trips stays as it was where it is all that shows a night bus (Strategy, 2026-12-30).
  const settled = new Map([...routeMap].map(([name, entry]) => [name, [...entry.branches.values()]]));
  for (const trips of idleLone.values()) {
    const name = buildRouteFacts(trips.p, trips.slug).shortName, key = `${(trips.p as any).directionId ?? 0}::${trips.p.headsign ?? ''}`, row = loneRow(trips);
    if (row && settled.has(name) && !routeMap.get(name)!.branches.has(key) && hidesNightBuses(row, settled.get(name)!, period)) routeMap.get(name)!.branches.set(key, row);
  }
  if (period !== 'all') dropPooledRanges(routeMap, directionFeaturesByKey, siblingIdsByAgency, day, period);
  // Last, once every row's number is settled (NJ Transit 107's rows are pooled just above).
  if (period !== 'all') {
    dropMarkedTimes(routeMap, directionFeaturesByKey, read, siblingIdsByAgency, period as PeriodKey);
    addOwnTimes(routeMap, period);
    // CIV-6924: after the times, so a row with one keeps its number; before the numbers that don't fit go, so its words count its own buses.
    for (const { agencySlug: slug, shortName, branches } of routeMap.values()) {
      const buses = { leavingByAgency, directionFeaturesByKey, siblingIds: siblingIdsByAgency[slug] ?? new Set<string>(), slug, shortName, day: day as DayType, period: period as PeriodKey }, rows = [...branches.values()];
      for (const b of rows) if (tripsKeptByName(b, buses, period)) b.keepsWait = true;
      stopRowsSayThreeTrips(rows, period, b => b.keepsWait || fileHasMoreBuses(b, buses));
    }
    dropNumbersThatDontFit(routeMap, period);
    dropWaitsOfFewBuses(routeMap, { layers, siblingIdsByAgency, stationsByAgency, directionFeaturesByKey, lone, period });
  }
  guardBroughtRows(routeMap, period);
  dropUnevenSharedLines(routeMap, day, period);
  keepSharedTrips(routeMap, period, day, siblingIdsByAgency);
  /** The routes left with no row whose card would have listed them; a route it wouldn't have goes by the rule below, as before. */
  const leftOff: RouteMap = new Map([...dropped].filter(([, entry]) => entry.branches.size > 0));
  if (period !== 'all') { addOwnTimes(leftOff, period); dropNumbersThatDontFit(leftOff, period); }
  // A route that serves the stop but has no trips here in the whole period is left off the card (Ryan, 2026-11-03,
  // reversing CIV-1052's "No trips from" row); if none of the stop's routes run, the card shows N35.
  // #1278: the stop's own route with trips here in the period that got no row (#750: no number in the period) is listed
  // with the route card's words for the period, where every stop point proves the trips (TTC 110 Sunday AM, 7:52 first trip),
  // or with "Irregular" where the card has no words for it (CIV-3747).
  const noNumber = new Map<string, StopRoute>();
  /** Each such line's agency and its route ids with buses here: one line can be several. */
  const noNumberIds = new Map<string, { slug: string; routeIds: string[] }>();
  if (period !== 'all') {
    for (const [slug, fc] of Object.entries(layers)) {
      const bitsByRoute = routePeriodBitsByAgency?.[slug];
      if (!bitsByRoute) continue;
      for (const rid of routesByAgency[slug] ?? []) {
        if (noTripsInPeriod(bitsByRoute.get(rid) ?? [], day as DayType, period as PeriodKey) !== false || endsOnlyAtStation(clicked, slug, rid, day, period, leavingByAgency?.[slug]?.hours != null)) continue;
        const features = fc.features
          .map(f => f.properties as unknown as ShapeProperties)
          .filter(p => (p as any).stopId == null && p.routeId === rid && p.day === day);
        if (features.length === 0) continue;
        const facts = buildRouteFacts(features[0], slug);
        if (routeMap.has(facts.shortName) || leftOff.has(facts.shortName)) continue;
        const line = noNumberIds.get(facts.shortName);
        if (line) { if (line.slug === slug) line.routeIds.push(rid); continue; }
        noNumberIds.set(facts.shortName, { slug, routeIds: [rid] });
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
    if (leftOff.size > 0) keepLastLines(leftOff, routeMap, noNumber, { siblingIdsByAgency, routesByAgency, routePeriodBitsByAgency, leavingByAgency, layers, day: day as DayType, period });
    if (leavingByAgency) correctNoNumberLines(noNumber, noNumberIds, { siblingIdsByAgency, routesByAgency, routePeriodBitsByAgency, leavingByAgency, layers, day: day as DayType, period, cardHasRows: routeMap.size > 0 });
    dropOtherNightsWords(noNumber, otherNights, noNumberIds, { siblingIdsByAgency, routesByAgency, routePeriodBitsByAgency, leavingByAgency, layers, day: day as DayType, period });
  }
  // Last, so a route it takes off isn't brought back as one with no number.
  dropRowsThatOnlyEnd(routeMap, day, period);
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
        .map((b, _i, all) => ({ rKey: b.rKey, headsign: b.headsign, service: b.service, rowHeadway: b.rowHeadway, directionId: b.directionId, ...(b.periodText ? { periodText: b.periodText } : {}), ...(b.estimatedMinutes ? { estimatedMinutes: b.estimatedMinutes } : {}), ...(b.sharedEdge ? { sharedEdge: b.sharedEdge } : {}), ...(b.sharedOffPace != null ? { sharedOffPace: b.sharedOffPace } : {}), ...(b.sharedKept ? { sharedKept: b.sharedKept } : {}), ...(b.sharedTripsText ? { sharedTripsText: b.sharedTripsText } : {}), ...(b.sharedNumberLeftOut ? { sharedNumberLeftOut: true as const } : {}), ...(b.sharesRange ? { sharesRange: true as const } : {}), ...(b.startsLate ? { startsLate: true as const } : {}), ...(b.paceLeftOut ? { paceLeftOut: b.paceLeftOut } : {}), ...(b.numberLeftOut != null ? { numberLeftOut: b.numberLeftOut } : {}), ...(b.overnightCard ? { overnightCard: b.overnightCard } : {}), ...(b.ownDestinationStop ? { ownDestinationStop: b.ownDestinationStop } : {}), ...(b.rangeLow != null ? { rangeLow: b.rangeLow } : {}), ...(all.some(o => o.marks) ? { unevenTest: { marks: b.keepsWait ? undefined : b.marks, readsToward: b.readsToward, served: b.served, dirKey: b.dirKey, stopReads: b.stopReads } } : {}), ...(b.poolsWithWords ? { poolsWithWords: b.poolsWithWords } : {}), ...(b.wordsAddTime ? { wordsAddTime: b.wordsAddTime } : {}), ...(b.tripsText ? { tripsText: b.tripsText } : {}), ...(b.ownTripsAtStop ? { ownTripsAtStop: b.ownTripsAtStop } : {}), ...(b.numberAsTrips != null ? { numberAsTrips: b.numberAsTrips } : {}), ...(b.endStopId ? { endStopId: b.endStopId, ...endName(v.agencySlug, b.endStopId) } : {}), ...(b.loopsHere ? { loopsHere: b.loopsHere } : {}), ...(b.lineRow ? { lineRow: b.lineRow } : {}) })),
    })), ...[...noNumber.values()].sort((a, b) => compareRouteNumber(a.shortName, b.shortName))];
}

// CIV-5414: the edge words moved to stopEdgeWords.ts; these stay importable from here.
export { rowOwnEdgeText, stopOwnEdgeText } from './stopEdgeWords';
export { stopRoutePeriodBits } from './stopRoutePeriods';
