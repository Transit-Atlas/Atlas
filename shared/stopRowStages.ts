import type { ShapeProperties, TimePeriod } from './cardTypes';
import { buildRouteStopMetric, type RouteLabel } from './routeFacts';
import { periodEdgeText, type PeriodEdge } from './effectiveHeadway';
import { stopBranchReading } from './branchReadings';
import type { PeriodKey } from './config';
import { MINUTES_PER_DAY } from './rules/periods';
import { keptRowWords, loneTripWords, tripsAtStopWords } from './keptRowWords';
import { noNumberRowLabel } from './noticeCopy';
import { ownTripsAtStop } from './stopOwnTripsRows';
import { isLongWait } from './oneLongWait';
import { waitFitsEvery, type SharedTrips, type StopOffPace } from './stopEdges';
import { stopPeriodFigure, stopRowHeadway, stopRowNumber, stopRowRangeLow, stopRouteLineHeadway, type StopBranch } from './stopRowFigures';

/**
 * The stop card's row type and the steps buildStopRoutes runs over its rows once they are read (split from
 * stopRoutes.ts, output unchanged).
 */

/** CIV-3852: a destination's own departures at a stop replace the row's figure only when they come at most this share of its wait. */
const TOWARD_MORE_OFTEN_BY = 0.8;

/** A stop-card row as buildStopRoutes builds it (CIV-5640: top level so each stage can be its own function). */
export type Branch = { stopId?: string; /** CIV-7590: its ownEdge is the measuring stop's, by the build's mark (dropMarkedTimes). */ markedRow?: ShapeProperties; /** Its longest wait in the period at another platform it was brought in from (guardBroughtRows). */ broughtWait?: number; rKey: string; headsign: string | null; service: ReturnType<typeof buildRouteStopMetric>; rowHeadway: number | null; directionId: number; periodText?: string; /** Read on its own path (splitPathStop, CIV-6520), with too few buses here for a number. */ fewOnOwnPath?: true; /** CIV-7587: periodText is this stop's own, on one of the row's paths. */ onePathWords?: true; /** CIV-7591: only lone trips leave this stop, where the row's other buses end. */ loneWhereRowEnds?: true; /** CIV-7588: its words here were a slowdown that was left out. */ slowdownWords?: true; estimatedMinutes?: readonly number[]; sharedEdge?: { text: string; every: number; estimated?: readonly number[] }; dirKey: string; patterns: number; served: number; /** `served` before a night's own buses and a branch's own stops were read. */ listed: number; /** Every pattern's buses here are counted, and none leave in the period (CIV-7626, CIV-7567). */ noBus?: boolean; /** Overnight, listed in place of one of those (CIV-7567). */ inPlace?: true; /** Where night buses go from here that its own don't (stopNightsElsewhere). */ nightsElsewhere?: readonly string[]; overnightCard?: true; ownDestinationStop?: true; rangeLow?: number; poolsWithWords?: true; wordsAddTime?: true; ownEdge?: PeriodEdge; /** CIV-7588: the slowdowns its buses here don't run, and whether the direction's is one for all its buses here. */ offPace?: readonly StopOffPace[]; offPaceWaits?: readonly [own: number, all: number]; paceLeftOut?: readonly [own: number, all: number]; numberLeftOut?: number; sharedOffPace?: number; /** By name (StopBranch). */ sharedKept?: true; tripsText?: string; toward?: number; trips?: number; ownTripsAtStop?: true; endStopId?: string; loopsHere?: true; endsHere?: true; lineRow?: StopBranch; sharesRange?: true; /** Its change of pace was left out (stampSharedEdges). */ sharedPaceLeftOut?: boolean; /** CIV-7605: of those, a slow start: a slowdown's line was gone before. */ sharedStartLeftOut?: true; /** CIV-7605: the direction's trips here, only where its Shared stretch line is left out, and what that line then says (StopBranch). */ sharedTrips?: SharedTrips; sharedTripsText?: string; /** By name (StopBranch). */ sharedNumberLeftOut?: true; /** Its trips fell to its own buses (StopBranch). */ tripsFell?: true; /** CIV-7605: no number, as its buses start late here (StopBranch). */ startsLate?: true; /** CIV-7605: its number was taken off as its own buses wait longer (StopBranch). */ waitLeftOut?: true; /** CIV-7605: on the card only because its own buses leave here (dropUnservedRows). */ heldByBuses?: boolean; /** Its own buses that leave this stop in the period, where the data counts them. */ busesHere?: number };
/** buildStopRoutes' routes by name, each with its rows by destination. */
export type RouteMap = Map<string, { shortName: string; label: RouteLabel; longName: string; agencyName: string; agencySlug: string; routeType?: number; branches: Map<string, Branch> }>;

/** A route's names and agency on the card, by agency::number. */
export type RouteHeads = Map<string, Omit<RouteMap extends Map<string, infer E> ? E : never, 'branches'>>;

/**
 * CIV-6931: a row left with a bare number gets its own from / until (Branch.ownEdge), only where those words give the same number and the row
 * shows no range: it adds a time and moves no figure. Never a row of several patterns with trips here: the time is one
 * pattern's, and another's buses may run outside it.
 */
export function addOwnTimes(routeMap: RouteMap, period: TimePeriod): void {
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      if (!b.ownEdge || b.served > 1 || b.periodText || stopRowHeadway(b, period) !== b.ownEdge.every || stopRowRangeLow(b, period) != null) continue;
      b.periodText = periodEdgeText(b.ownEdge);
      b.wordsAddTime = true;
      if (b.ownEdge.est?.length) b.estimatedMinutes = b.ownEdge.est;
    }
  }
}

/**
 * CIV-7588: a number that takes a slowdown's place stays only where every wait of the row's own buses fits it, from the period's start to
 * its end; else the row says its trips and hours (Strategy). NJ Transit 123 at 27299, weekday midday: buses every 10 and then every 30,
 * and the bare number left was every 15.
 */
export function dropNumbersThatDontFit(routeMap: RouteMap, period: TimePeriod): void {
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      const every = (b.paceLeftOut || b.heldByBuses) && !b.overnightCard ? stopRowHeadway(b, period) : null;
      if (every == null || (!b.heldByBuses && waitFitsEvery(b.paceLeftOut![0], every)) || b.tripsText == null || b.tripsText === noNumberRowLabel({ nightView: false })) continue;
      if (!b.slowdownWords) b.numberLeftOut = every;
      b.waitLeftOut = true;
      b.rowHeadway = null;
      b.ownTripsAtStop = true;
    }
  }
}

/** A longest wait over an hour that is long beside the number shown (isLongWait): the number doesn't hold for the whole period. */
export const outlastsNumber = (wait: number | null | undefined, shown: number | null | undefined): boolean =>
  wait != null && shown != null && wait > 60 && isLongWait(wait, shown);

/**
 * CIV-7668 (Strategy, 2026-12-26), until CIV-7598 settles every such line: a line brought in from another platform (Branch.broughtWait) never
 * brings a bare number its trips there don't keep up. Where its longest wait there is over an hour and a long one beside the number (isLongWait), it reads
 * "Irregular" (CTA Purple to Linden at Wilson, weekday evening: "every 12", from 4 trains that end at 7:43 PM).
 */
export function guardBroughtRows(routeMap: RouteMap, period: TimePeriod): void {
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
export function applyBranchReadings(routeMap: RouteMap, directionFeaturesByKey: Map<string, ShapeProperties[]>, period: TimePeriod): void {
  const noNumberWord = noNumberRowLabel({ nightView: false });
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      const reading = b.stopId && !b.inPlace ? stopBranchReading(directionFeaturesByKey.get(b.dirKey), b.stopId, period, b.offPace) : null;
      if (!reading) continue;
      if (reading.startsLate) b.startsLate = true;
      if (reading.leftOut) { b.paceLeftOut = b.offPaceWaits; b.slowdownWords = true; }
      // CIV-6520: a row read on its own path keeps its count of the few buses that leave this stop (The Bus P76 at 3000851, weekday evening: "1 trip from 7–8 PM").
      if (b.fewOnOwnPath && reading.periodText === noNumberWord && b.tripsText != null && b.tripsText !== noNumberWord) { b.rowHeadway = null; continue; }
      // CIV-7591: where the row's usual buses end, only its lone trips leave: how many and when, never a wait that counts the ones ending there.
      if (b.loneWhereRowEnds) continue;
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
export function poolOneDestinationRows(routeMap: RouteMap, headsignsAtStop: Map<string, Set<string>>, period: TimePeriod): void {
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
      if ((b.ownTripsAtStop && b.patterns === 1) || b.inPlace) continue;
      if (b.patterns > 1 && !b.periodText && !b.overnightCard && only?.size === 1 && only.has(b.headsign ?? '')) {
        // #2109 (CIV-3852): only the departures that go to this destination where the data says which those are (short turns
        // before it left out); older data reads every trip at the stop.
        b.rowHeadway = b.toward ?? (b.ownTripsAtStop ? stopPeriodFigure(b, period) : null);
      }
    }
  }
}

/**
 * Whether an overnight line says anything beside its name. One with no night number is blank, so it doesn't show its buses (LA Metro 111 at 1423,
 * weekday: "to Florence / Jaboneria" with no words, and the 5:43 AM bus counted on it is signed Florence - Garfield).
 */
const showsNight = (b: Branch, period: TimePeriod): boolean => !b.overnightCard || b.periodText != null || stopRowHeadway(b, period) != null;

/**
 * CIV-7567 (Strategy, 2026-12-30): "a line whose own count is 0 that night still stays, as it is today, where a bus of the route that people can board
 * leaves the stop that way that night, no line on the card names the place where that bus ends, and the route has no line without a destination
 * on the card". LA Metro 51 at 5506, Saturday: Avalon Station's line is all that shows the 2:22 and 3:22 AM buses to Avalon / Florence.
 */
export function hidesNightBuses(b: Pick<Branch, 'directionId' | 'nightsElsewhere'>, left: readonly Branch[], period: TimePeriod): boolean {
  const unnamed = left.filter(x => x.directionId === b.directionId && x.nightsElsewhere && showsNight(x, period)).reduce((ends, x) => ends.filter(end => x.nightsElsewhere!.includes(end)), b.nightsElsewhere ?? []);
  return left.length > 0 && unnamed.length > 0;
}

/**
 * CIV-3861: a destination none of whose patterns has trips at the stop in the period gets no row (Ryan, 2026-11-03: a route
 * with no trips here in the period is left off the card). Older data passes the route's own service check: Sonoma County 20
 * at Santa Rosa Transit Mall read "every 60" late and overnight with no buses. The other rows read exactly as before, and so
 * does every Shared stretch line: where leaving a row off would change or drop a direction's line (the card's, with its two-row
 * test, or the route's), the rows stay as they are (CTA 146 toward Solidarity Dr at Roosevelt, midday, keeps "every 10").
 * CIV-7605: a row whose own buses do leave here also stays where another row of its direction starts too late for its number. The line that
 * number made was what kept it (Pace 606 to Woodfield at 757w0425, weekday PM peak: 11 buses, beside the Transportation Center's 3). It says its
 * trips and hours, never its number alone: at 606w0005 its last bus is at 5:44 PM (Strategy, 2026-12-26).
 * CIV-7626, CIV-7567: never a row whose own buses are counted here and none leave (CTA 24, 53, 60: "Irregular"). Returns the routes that lost their
 * last row this way, each with the rows it would have kept: none where the card wouldn't have listed it (Wichita 77).
 */
export function dropUnservedRows(routeMap: RouteMap, period: TimePeriod, heads: RouteHeads, countEveryBus: (name: string, slug: string, left: Branch[]) => boolean): RouteMap {
  const dropped: RouteMap = new Map();
  const directionLine = (list: Branch[]) => (list.length > 1 ? stopRouteLineHeadway(list as StopBranch[], period) : null);
  const routeLine = (list: Branch[]) => (list.length > 0 ? stopRouteLineHeadway(list as StopBranch[], period) : null);
  const served = (all: Branch[], by: 'served' | 'listed' = 'served'): Branch[] => {
    if (all.length > 0 && !all.some(b => b[by] === 0)) return all;
    const kept = all.filter(b => {
      if (b[by] > 0) return true;
      const dir = all.filter(x => x.directionId === b.directionId);
      const dirServed = dir.filter(x => x[by] > 0);
      if ((b.busesHere ?? 0) > 0 && dir.some(x => x.startsLate)) return (b.heldByBuses = true);
      return directionLine(dir) !== directionLine(dirServed) || routeLine(dir) !== routeLine(dirServed);
    });
    return kept.length < all.length && routeLine(kept) !== routeLine(all) ? all : kept;
  };
  for (const [name, entry] of routeMap) {
    const hasOwnRow = () => [...entry.branches.values()].some(b => b.rKey.startsWith(`${entry.agencySlug}::`));
    const had = hasOwnRow(), asDrawn = new Map(entry.branches);
    const idle = [...entry.branches].filter(([, b]) => b.served === 0 && b.noBus), left = [...entry.branches.values()].filter(b => b.served !== 0 || !b.noBus);
    for (const [key, b] of idle) {
      const slug = b.rKey.split('::')[0];
      // By day a line stays as it was unless the lines left count every bus that leaves (TriMet 100 at 9833, weekday late evening).
      if (period === 'overnight' ? hidesNightBuses(b, left, period) : !countEveryBus(name, slug, left.filter(x => x.rKey.startsWith(`${slug}::`)))) b.served = b.listed;
      else entry.branches.delete(key);
    }
    if (entry.branches.size === 0 && asDrawn.size > 0) {
      const rows = served([...asDrawn.values()], 'listed');
      dropped.set(name, { ...entry, branches: new Map([...asDrawn].filter(([, b]) => rows.includes(b))) });
    }
    // Where another agency's rows under the same number are all that is left, the line takes that agency's name (Bee-Line 1 and Metro-North at Tarrytown).
    const other = [...entry.branches.values()][0];
    if (had && other && !hasOwnRow()) Object.assign(entry, heads.get(`${other.rKey.split('::')[0]}::${name}`));
    const final = served([...entry.branches.values()]);
    for (const [key, b] of entry.branches) if (!final.includes(b)) entry.branches.delete(key);
    if (entry.branches.size === 0) routeMap.delete(name);
  }
  return dropped;
}

/** How long a bus takes at most between two of one card's stops: they are within 250 m (collectStopHubSiblings). */
const SAME_BUS_MINUTES = 5;

/**
 * A line's lone trips at a card's stops, each bus once (Strategy, CIV-7605, 2026-12-27: a number of trips counts different buses). The data gives only
 * minutes, so times at two stops this close are one bus: each bus takes at most one time at each stop, the nearest, so the count is never under the
 * busiest stop's. TTC 45 at 4295 and 4315 on another agency's card, Sunday 6-9 AM: one bus at 7:39 and 7:40, and the line said 8 trips for 7.
 * The row's own stop is read first, since its other buses are counted there.
 */
export function loneBusesOnce(byStop: ReadonlyMap<string, readonly number[]> | undefined, rowStop: string): number[] {
  const buses: number[][] = [], stops = new Map(byStop ?? []);
  // The stop nearest in time to the buses found so far comes next, so one bus is followed along the street however far it goes.
  const away = (stopId: string) => Math.min(...stops.get(stopId)!.flatMap(time => buses.flatMap(bus => bus.map(t => Math.abs(t - time)))), Infinity);
  while (stops.size) {
    const next = stops.has(rowStop) ? rowStop : [...stops.keys()].map(id => ({ id, apart: away(id) })).sort((x, y) => (x.apart === y.apart ? x.id.localeCompare(y.id) : x.apart - y.apart))[0].id;
    const minutes = stops.get(next)!;
    stops.delete(next);
    const times = [...new Set(minutes)], matched = new Set<number[]>(), left = new Set(times);
    const pairs = buses.flatMap(bus => times.map(time => ({ bus, time, apart: Math.min(...bus.map(t => Math.abs(t - time))) })));
    for (const { bus, time, apart } of pairs.sort((a, b) => a.apart - b.apart)) {
      if (apart > SAME_BUS_MINUTES || matched.has(bus) || !left.has(time)) continue;
      matched.add(bus);
      left.delete(time);
      bus.push(time);
    }
    for (const time of left) buses.push([time]);
  }
  return buses.map(bus => bus[0]).sort((a, b) => a - b);
}

/**
 * CIV-7605 (Strategy, 2026-12-31): the trips and hours of a line a change of pace was left out of, from its own destination's buses at the stop
 * (offPaceTrips, else the stop's own first / last / count where that is the same). A lone trip the feature carries there is one of those already or goes to
 * another destination, so it never adds: Staten Island's S96 to West Shore Plaza at 200310, weekday PM peak, has 10 buses, and an 11th goes to
 * Teleport. One that leaves only from another of the card's stops still adds. Undefined where none of its own buses are saved here.
 */
export function offPaceTripWords(p: ShapeProperties, stopId: string, period: PeriodKey, loneByStop: ReadonlyMap<string, readonly number[]> | undefined, stationOf: (stopId: string) => string | null | undefined): string | undefined {
  const entry = p.stopPeriodEdges?.[stopId], own = entry?.offPaceTrips?.[period] ?? entry?.[period];
  if (!own || own[2] === 0) return undefined;
  const word = noNumberRowLabel({ nightView: false }), place = (id: string) => stationOf(id) || id;
  const here = [...(loneByStop ?? [])].filter(([id]) => place(id) === place(stopId)), counted = new Set(here.flatMap(([, minutes]) => minutes));
  const byPlace = new Map([...(loneByStop ?? [])].filter(([id]) => place(id) !== place(stopId)));
  if (counted.size) byPlace.set(stopId, [...counted]);
  // A trip a feed writes in clock time after midnight (0:46) is in the late part's last hours (24:46), as in the stop's own.
  const elsewhere = loneBusesOnce(byPlace, stopId).filter(mins => !counted.has(mins)).map(mins => (period === 'late' && mins < 6 * 60 ? mins + MINUTES_PER_DAY : mins));
  // Its only 2 buses are the first and the last, so each keeps its own hour (Metra UP-NW at Ogilvie, weekday PM peak: 4:35 and 6:35).
  return own[2] === 2 && elsewhere.length === 0 ? loneTripWords(own.slice(0, 2), period, word) : keptRowWords(p, period, word, own, elsewhere);
}

/** CIV-7605: whether a line's own trips are fewer than the words it had name, so those counted a bus that goes somewhere else. */
export const namesFewerTrips = (own: string | undefined, before: string | undefined): boolean => {
  const count = (words: string | undefined) => Number(/^(\d+) trips?\b/.exec(words ?? '')?.[1] ?? NaN);
  return count(own) < count(before);
};

/**
 * CIV-7604: a stop's range is read from every bus of the direction there. A row that reads its own buses shows it only where no other
 * destination has a bus here in the period: UTA 750 to Ogden, weekday evening, comes every 60 and took "50–60" from the North Temple trains.
 */
export function dropPooledRanges(routeMap: RouteMap, directionFeaturesByKey: ReadonlyMap<string, ShapeProperties[]>, siblingIdsByAgency: Record<string, Set<string>>, day: string, period: PeriodKey): void {
  for (const entry of routeMap.values()) {
    const stops = [...(siblingIdsByAgency[entry.agencySlug] ?? [])];
    for (const b of entry.branches.values()) {
      if (b.rangeLow == null || !b.ownTripsAtStop || (b.stopId && keepsSiteWords(entry.agencySlug, entry.shortName, { directionId: b.directionId, day, headsign: b.headsign } as Pick<ShapeProperties, 'directionId' | 'day' | 'headsign'>, b.stopId, period))) continue;
      const others = (directionFeaturesByKey.get(b.dirKey) ?? []).filter(p => (p.headsign ?? '') !== (b.headsign ?? ''));
      if (others.some(p => stops.some(id => (ownTripsAtStop(p, id, period) ?? 0) > 0))) b.sharesRange = true;
    }
  }
}

/** A route's name without its timetable's number, where the agency puts one in the id and gives no short name: LA Metro's "910-13207" is 910. */
export const nameWithoutTimetable = (name: string): string => name.replace(/-\d{5}$/, '');

/**
 * CIV-7605 (Strategy, 2026-12-26): Shared stretch lines, by name (agency::route:direction|day|part of the day, and the number), whose number fails the settled
 * evenness test at stops where a change of pace was left out: NJ Transit 25 at 28537, weekday 6-9 AM, "every 39" with buses usually every 16.
 * They give their trips and hours (keepSharedTrips), or go where every bus has its own line. The names come out with CIV-7686.
 */
export const UNEVEN_SHARED_LINES: Readonly<Record<string, readonly number[]>> = {
  'njt::1::1|Weekday|pmPeak': [25], 'njt::25::0|Weekday|amPeak': [39], 'njt::400::1|Saturday|pmPeak': [37, 38], 'septa::2::1|Weekday|amPeak': [20],
  'lacmta::910::1|Weekday|pmPeak': [16], 'port-authority-pa::51::0|Weekday|pmPeak': [15], 'mnr::1::0|Weekday|midday': [45],
  'nyct-bus-bronx::Bx22::0|Saturday|amPeak': [10],
};

/**
 * CIV-7605 (Strategy, 2026-12-31): lines, by name (agency::route:direction|day|part of the day|destination) and stop, that keep the words they have without
 * this rule, because the timetable's own count can't take their place. CTA 146 to Marine Drive & Wilson: none of its buses leave 2355 and 2357 after
 * 2:44 PM, and one bus to Foster & Broadway keeps the line there. CIV-8070 takes it off.
 * MVTA 465 and Roaring Fork SM: no bus of theirs leaves these stops from 6 to 9 AM (the first is 10:29 AM at 17780, 9:10 AM at 660), so no count of trips is true there either.
 * The rest (Strategy, 2026-12-31) keep a range whose longer number alone isn't their own buses' usual wait: VIA 609 to Kel-Lac Transit Center at 35479,
 * Saturday PM peak, "every 34–60", with waits of 60, 60, 30 and 30. London 04's can't be judged: a bus with no letter on its sign may be one of its own. Champaign 5 keeps its count, which holds a bus to Illinois Terminal that has no line. CapMetro 550 and CTtransit 215 keep their words because the Shared stretch line there comes more often than the buses. CIV-7277 step 3.1 takes these over.
 */
export const KEPT_PACE_LINES: Readonly<Record<string, readonly string[]>> = {
  'cta::146::1|Weekday|pmPeak|Marine Drive & Wilson': ['2354', '2355', '2357', '4593'],
  'mvta::465::0|Weekday|amPeak|UMN': ['17780', '17863', '17865', '44062', '53307', '53308', '53309'],
  'rfta::SM::0|Weekday|amPeak|Snowmass': ['660'], 'rfta::SM::0|Saturday|amPeak|Snowmass': ['660'], 'rfta::SM::0|Sunday|amPeak|Snowmass': ['660'],
  'beeline::13::0|Weekday|amPeak|Port Chester': ['280'],
  'capmetro::550::1|Weekday|midday|Leander Station NB': ['5537', '5538', '6519'],
  'centro::Sy 68::0|Weekday|amPeak|168 East Fayette - Erie/Walmart': ['17649'],
  'cttransit::215::0|Weekday|amPeak|Amazon via I-91': ['3670', '3672', '3673', '3675', '3677', '3679', '8395'],
  'cttransit::61::0|Weekday|midday|Silas Deane Hwy': ['11090'],
  'cta::53::0|Saturday|evening|Pulaski & Erie': ['8999'],
  'cta::9::1|Weekday|late|Ashland & 74th Street': ['6162'],
  'lacmta::108::0|Saturday|pmPeak|Passons / Slauson': ['1637'],
  'london::04::1|Weekday|amPeak|4A Fanshawe College via Downtown': ['OXFOWAT1'],
  'london::02::1|Sunday|midday|2B Natural Science via Dundas': ['WESTPHA1', 'WESTPHA3'],
  'miami-dade-transit::24::1|Saturday|amPeak|FIU TERMINAL': ['78'],
  'mta-maryland::53::1|Sunday|late|CROMWELL BRIDGE': ['598'],
  'mtd-champaign::5::1|Weekday|amPeak|Parkland College': ['GRN2ND:1', 'GRN4TH:1', 'GRN6TH:1', 'GRNLCST:1'],
  'nice::n16C::0|Weekday|amPeak|Hempstead': ['3513'],
  'njt::165::1|Weekday|pmPeak|PARKWAY EXPRESS WESTWOOD': ['39072'],
  'pace-bus::301::1|Weekday|amPeak|Ardmore Ave & Roosevelt Rd': ['301w0175'],
  'psta::4::1|Weekday|evening|PSTA Complex 4A via 62nd Ave S': ['2414'],
  'septa::63::1|Sunday|pmPeak|Food Center': ['24492', '24493'],
  'translink::321::1|Weekday|late|White Rock Centre': ['12916', '5049'],
  'via::609::0|Saturday|pmPeak|Kel-Lac Transit Center': ['35479', '36817'],
  'via::609::0|Sunday|pmPeak|Kel-Lac Transit Center': ['35479', '36817'],
  'via::96::1|Weekday|amPeak|Vance Jackson / Downtown': ['34963'],
  'west-kootenay::3::1|Weekday|amPeak|1 Uphill': ['160290', '160375'],
  // Strategy, 2027-01-01: without these words the card would leave out a bus it covers today, or give a Shared stretch wait its buses don't keep.
  'thebus::14::1|Weekday|pmPeak|MAUNALANI HTS VIA KAPAHULU': ['2103'],
  'metrostlouis::12::0|Weekday|amPeak|SCHANTZ & HWY 50 via ST CLAIR SQUARE': ['15808', '15809'],
  'metrostlouis::12::0|Weekday|amPeak|SHILOH SCOTT TC via ST. CLAIR SQUARE': ['15808', '15809'],
  'metrostlouis::12::0|Weekday|amPeak|SHILOH SCOTT TC': ['15808', '15809'],
  'nyct-bus-manhattan::M2::0|Weekday|amPeak|LIMITED WASHINGTON HTS BROADWAY-168 ST': [
    '400224', '400225', '400227', '400230', '400233', '400234', '400235', '400236', '400237', '403267', '404283', '404963',
  ],
  'nyct-bus-manhattan::M2::0|Weekday|amPeak|WASHINGTON HTS BWAY-168 ST via MADISON': [
    '400224', '400225', '400227', '400230', '400233', '400234', '400235', '400236', '400237', '403267', '404283', '404963',
  ],
  'njt::1::0|Weekday|midday|EUCLID AVE VIA LOCKWOOD ST': ['39142'],
  'njt::1::1|Weekday|pmPeak|NEWARK IVY HILL': ['27739'],
  'halifax::1::1|Weekday|amPeak|MUMFORD TERM': ['8329'],
  'cta::79::0|Saturday|amPeak|Ford City': ['2641', '2643'],
  'mta-maryland::LIGHT RAILLINK::0|Sunday|midday|HUNT VALLEY': ['s7015'],
  // Strategy, 2027-01-01: read at this stop, the line's own trips miss its buses at another of the card's stops.
  'cttransit::96::1|Weekday|amPeak|Downtown Hartford': ['785'],
  'cttransit::243::1|Saturday|evening|Downtown New Haven': ['4039'],
  'mbta::CT3::1|Weekday|midday|Andrew (Limited Stops)': ['11803'],
  'miami-dade-transit::77::0|Sunday|evening|DOWNTOWN MIAMI': ['130', '6507', '6508'],
  'miami-dade-transit::27::0|Sunday|evening|COCONUT GROVE STATION': ['6257'],
  'miami-dade-transit::62::0|Sunday|evening|BISCAYNE BLVD': ['5193'],
  'njt::73::1|Weekday|midday|WHIPPANY TROY HILLS ROAD': ['1682'],
  'nyct-subway::N::1|Sunday|late|Coney Island-Stillwell Av': ['Q01'],
  'pace-bus::353::1|Weekday|amPeak|Pace Homewood Park-n-Ride': ['353s0215', '353s0220'],
  'pace-bus::352::0|Weekday|evening|95th/Dan Ryan CTA Station Bay J': ['370n0135'],
  'port-authority-pa::51::1|Weekday|evening|INBOUND-DOWNTOWN': ['19882'],
  // Its 6:00 AM bus leaves one of the card's stops at 5:59, and the Overnight line doesn't count it either.
  'translink::601::0|Weekday|amPeak|Bridgeport Station': ['7435', '7512'],
  // Its 6:39 AM bus is signed Illinois Terminal and ends at Illini Union, so the line's own trips leave it out.
  'mtd-champaign::12::1|Weekday|amPeak|Illinois Terminal': ['GRNGWN:8'],
  'rtl::8::0|Weekday|amPeak|Promenades St-Bruno': ['3704'],
  'metro-transit::68::0|Sunday|pmPeak|Downtown St Paul / Via Southview': ['9994'],
  'metrobus::10::0|Weekday|amPeak|AVALON MALL - MUN CENTRE - DOWNTOWN': ['1385'],};

/** Whether KEPT_PACE_LINES names this line at this stop. */
export const keepsSiteWords = (slug: string, shortName: string, p: Pick<ShapeProperties, 'directionId' | 'day' | 'headsign'>, stopId: string, period: TimePeriod): boolean =>
  KEPT_PACE_LINES[`${slug}::${nameWithoutTimetable(shortName)}::${p.directionId ?? 0}|${p.day}|${period}|${p.headsign ?? ''}`]?.includes(stopId) === true;

/**
 * CIV-7605: Shared stretch lines, by name (agency::route::direction|day|part of the day) and stop, that keep the words they have without this rule on a card
 * of several stops. keepSharedTrips reads the direction's trips at the first line's stop, and a bus that leaves only from another, to a destination with no
 * line, was on that line alone: Metro Transit 68 near 41294, Sunday 6-9 AM, three buses to IGH Walmart, the first at 6:24.
 */
export const KEPT_SHARED_LINES: Readonly<Record<string, readonly string[]>> = {
  'metro-transit::68::1|Sunday|amPeak': ['41294', '9980', '9994'],
  'njt::167::1|Weekday|midday': ['394'],
  'njt::197::1|Weekday|pmPeak': ['27508'],
  'cttransit::212::0|Weekday|amPeak': ['4379'],
  'njt::113::1|Weekday|pmPeak': ['16570', '16653', '35296'],
  'translink::152::0|Weekday|pmPeak': ['3469'],
};

/** Of those, the cards whose destination lines keep theirs too: with their own trips, NJ Transit 167's Shared stretch line would say "every 38 min". */
export const KEPT_WHOLE_CARDS: ReadonlySet<string> = new Set([
  'njt::167::1|Weekday|midday', 'cttransit::212::0|Weekday|amPeak', 'njt::113::1|Weekday|pmPeak', 'translink::152::0|Weekday|pmPeak',
]);

/** Names of KEPT_PACE_LINES and KEPT_TRIP_COUNTS that hold on every card with the stop, whichever of its stops the line is read at (NJ Transit 165 near 39072, TransLink 601 near 7435, Champaign 12 near GRNGWN:8). */
export const KEPT_ON_THE_CARD: ReadonlySet<string> = new Set(['njt::165::1|Weekday|pmPeak|PARKWAY EXPRESS WESTWOOD', 'translink::601::0|Weekday|amPeak|Bridgeport Station', 'mtd-champaign::12::1|Weekday|amPeak|Illinois Terminal',
  'rtl::8::0|Weekday|amPeak|Promenades St-Bruno', 'metro-transit::68::0|Sunday|pmPeak|Downtown St Paul / Via Southview',
  'metrobus::10::0|Weekday|amPeak|AVALON MALL - MUN CENTRE - DOWNTOWN', 'yrt::blue::1|Weekday|evening|Finch GO Bus Terminal']);

/**
 * CIV-7605 (Strategy, 2027-01-01): a line, by name and stop, that keeps the trips it has without this rule where the change of pace still goes: NJ Transit 34
 * to South Street near 19492, weekday PM peak, has 7 buses, one of them only at 43165 in this part of the day, and with its words kept it would give a wait.
 * YRT Blue to Finch GO near 9789, weekday evening, has 19 buses, most of them at the platforms beside it: "4 trips" is too few already, and its own trips make it 2.
 */
export const KEPT_TRIP_COUNTS: Readonly<Record<string, readonly string[]>> = {
  'njt::34::0|Weekday|pmPeak|NEWARK SOUTH STREET': ['19441', '40941'],
  'yrt::blue::1|Weekday|evening|Finch GO Bus Terminal': ['9789'],
};

/**
 * CIV-7593 (Strategy, 2027-01-02): lines, by name and stop, that give their own trips where a change of pace is left out, as no wait there is true. TransLink 405
 * to Five Road via Vulcan Way at 10112, weekday AM peak, leaves at 7:10, 7:40, 8:17 and 8:47: "every 30 min from 7:10 AM" is short of its wait of 37, and the
 * words it had count the 6:09 bus, which is signed Five Road and has its own line. CIV-8242 takes these out.
 */
export const GIVES_OWN_TRIPS: Readonly<Record<string, readonly string[]>> = {
  'translink::405::1|Weekday|amPeak|Five Road via Vulcan Way': ['10112', '11564', '6772', '6773', '6774', '6775', '6776'],
};

/** The changes of pace left out at a stop, with nothing to say in their place where GIVES_OWN_TRIPS names the line. */
export const offPaceByName = (slug: string, shortName: string, p: Pick<ShapeProperties, 'directionId' | 'day' | 'headsign'>, stopId: string, period: TimePeriod, offPace: StopOffPace[] | undefined): StopOffPace[] | undefined =>
  offPace && GIVES_OWN_TRIPS[`${cardKey(slug, shortName, p, period)}|${p.headsign ?? ''}`]?.includes(stopId) ? offPace.map(({ instead: _reads, ...pace }) => ({ ...pace, late: true as const })) : offPace;

/** Whether KEPT_TRIP_COUNTS names this line at this stop, or on a card of these stops. */
export const keepsTripCount = (slug: string, shortName: string, p: Pick<ShapeProperties, 'directionId' | 'day' | 'headsign'>, stopId: string, period: TimePeriod, stops: ReadonlySet<string> = new Set()): boolean => {
  const line = `${cardKey(slug, shortName, p, period)}|${p.headsign ?? ''}`, named = KEPT_TRIP_COUNTS[line];
  return named?.includes(stopId) === true || (KEPT_ON_THE_CARD.has(line) && named?.some(stop => stops.has(stop)) === true);
};

const cardKey = (slug: string, shortName: string, p: Pick<ShapeProperties, 'directionId' | 'day'>, period: TimePeriod): string =>
  `${slug}::${nameWithoutTimetable(shortName)}::${p.directionId ?? 0}|${p.day}|${period}`;

/** Whether KEPT_SHARED_LINES names this line at one of the card's stops. */
export const keepsSharedLine = (slug: string, shortName: string, p: Pick<ShapeProperties, 'directionId' | 'day'>, stops: ReadonlySet<string>, period: TimePeriod): boolean =>
  stops.size > 1 && KEPT_SHARED_LINES[cardKey(slug, shortName, p, period)]?.some(stop => stops.has(stop)) === true;

/**
 * CIV-7605: cards, by route, direction, day, part of the day and stop, that get no new Shared stretch line from keepSharedTrips, because it would count
 * more buses than leave: CTA 62 on a Sunday night, where a bus after midnight counts on the wrong night (CIV-7829), would say 10 trips for 9 buses at 4471.
 */
export const NO_SHARED_TRIPS: Readonly<Record<string, readonly string[]>> = {
  'cta::62::0|Sunday|late': [
    '1427', '1429', '1430', '1431', '1864', '2370', '4470', '4471', '4472', '4474', '4475',
    '4476', '4478', '4479', '4480', '4481', '4483', '4484', '4485', '4486', '4487', '4489',
    '5917', '14136', '14137', '14225', '14504', '15854', '17306', '17590', '18122', '18236',
  ],
};

/** keepsSiteWords at the stop the line is read at, or on a card named above. */
export const keepsCardWords = (slug: string, shortName: string, p: Pick<ShapeProperties, 'directionId' | 'day' | 'headsign'>, stopId: string, stops: ReadonlySet<string>, period: TimePeriod): boolean => {
  const key = cardKey(slug, shortName, p, period);
  return keepsSiteWords(slug, shortName, p, stopId, period)
    || (KEPT_WHOLE_CARDS.has(key) && keepsSharedLine(slug, shortName, p, stops, period))
    || (KEPT_ON_THE_CARD.has(`${key}|${p.headsign ?? ''}`) && [...stops].some(stop => keepsSiteWords(slug, shortName, p, stop, period)));
};

/**
 * Takes the numbers of UNEVEN_SHARED_LINES off their lines. The same line keeps any other number (NJ Transit 1's "every 5" at 27751 is right), and the
 * direction's trips are saved only at stops where a change of pace was left out. LA Metro's route ids end in their timetable's number ("910-13207").
 */
export function dropUnevenSharedLines(routeMap: RouteMap, day: string, period: TimePeriod): void {
  for (const entry of routeMap.values()) {
    for (const dirKey of new Set([...entry.branches.values()].map(b => b.dirKey))) {
      const rows = [...entry.branches.values()].filter(b => b.dirKey === dirKey);
      const named = UNEVEN_SHARED_LINES[`${entry.agencySlug}::${nameWithoutTimetable(entry.shortName)}::${rows[0].directionId}|${day}|${period}`];
      if (!named || !rows.some(b => b.sharedTrips)) continue;
      const every = stopRouteLineHeadway(rows as StopBranch[], period);
      if (every != null && named.includes(Math.round(every))) for (const b of rows) b.sharedNumberLeftOut = true;
    }
  }
}

/**
 * CIV-7605 (Strategy, 2027-01-01): whether the Shared stretch line this direction had here goes with its slow start and every line left says "Irregular":
 * NJ Transit 107 at 2334, weekday PM peak, had "every 28 min, then every 22 from 4:18 PM" above three lines with no number. Never a card that had no such
 * line (London 02 at CLARCHU1, Saturday evening).
 */
function leavesOnlyIrregular(rows: readonly Branch[], period: TimePeriod): boolean {
  const irregular = noNumberRowLabel({ nightView: false });
  return rows.some(b => b.sharedStartLeftOut) && rows.every(b => !b.overnightCard && (b.periodText ?? (stopRowHeadway(b, period) == null ? b.tripsText ?? irregular : null)) === irregular);
}

/**
 * CIV-7605: where the Shared stretch line is left out and one of the direction's buses goes to a destination with no line on the card, that
 * line stays and says every bus's trips and hours, never a wait. NJ Transit 113 at 16650, weekday PM peak: three buses to Plainfield have
 * no line, so it says "9 trips from 3–7 PM".
 * Strategy, 2026-12-31: also where there was no such line, once a destination's line loses the words that were read over every bus: NJ Transit 167 at
 * 1393, weekday evening, "14 trips from 7–11 PM", 2 of them to Dumont by Queen Anne Rd, which has no line. Or once its trips fall to its own
 * buses: VIA 28 at 12379, Saturday evening, named 3 trips to Downtown via Southcross, 2 of them to Downtown Only, which has no line.
 * Strategy, 2027-01-01: also where every bus has a line but all of them say "Irregular", so the card still says how many come (leavesOnlyIrregular).
 */
export function keepSharedTrips(routeMap: RouteMap, period: TimePeriod, day = '', stopsByAgency: Readonly<Record<string, ReadonlySet<string>>> = {}): void {
  const noNumber = noNumberRowLabel({ nightView: false });
  for (const entry of routeMap.values()) {
    for (const dirKey of new Set([...entry.branches.values()].map(b => b.dirKey))) {
      const rows = [...entry.branches.values()].filter(b => b.dirKey === dirKey);
      const trips = rows.find(b => b.sharedTrips)?.sharedTrips;
      const without = NO_SHARED_TRIPS[`${entry.agencySlug}::${nameWithoutTimetable(entry.shortName)}::${rows[0].directionId}|${day}|${period}`];
      if (without?.some(stop => stopsByAgency[entry.agencySlug]?.has(stop))) continue;
      if (!trips || (trips.signs.every(sign => rows.some(b => (b.headsign ?? '') === sign && (b.served > 0 || (b.busesHere ?? 0) > 0))) && !leavesOnlyIrregular(rows, period))) continue;
      if (rows.length > 1 && stopRouteLineHeadway(rows as StopBranch[], period) != null) continue;
      // Taken away by its number alone (SEPTA 67 at 973, weekday AM peak: a 34-minute wait beside "every 23"), only where the line had a number to lose, and never over its own words.
      if (!rows.some(b => b.sharedPaceLeftOut || b.sharedNumberLeftOut || b.paceLeftOut || b.startsLate || (b.tripsFell && !b.periodText && stopRowHeadway(b, period) == null)) && (rows.some(b => b.sharedEdge) || stopRouteLineHeadway(rows.map(b => ({ ...b, paceLeftOut: undefined, sharedOffPace: undefined })) as StopBranch[], period) == null)) continue;
      const text = tripsAtStopWords(trips.at, period, noNumber);
      if (text !== noNumber) for (const b of rows) b.sharedTripsText = text;
    }
  }
}
