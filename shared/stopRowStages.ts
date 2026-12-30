import type { ShapeProperties, TimePeriod } from './cardTypes';
import { buildRouteStopMetric, type RouteLabel } from './routeFacts';
import { periodEdgeText, type PeriodEdge } from './effectiveHeadway';
import { stopBranchReading } from './branchReadings';
import { routeCardSharedStretchEdge } from './routeCardRows';
import { noNumberRowLabel } from './noticeCopy';
import { isLongWait } from './oneLongWait';
import { waitFitsEvery, type StopOffPace } from './stopEdges';
import { stopPeriodFigure, stopRowHeadway, stopRowNumber, stopRowRangeLow, stopRouteLineHeadway, type StopBranch } from './stopRowFigures';

/**
 * The stop card's row type and the steps buildStopRoutes runs over its rows once they are read (split from
 * stopRoutes.ts, output unchanged).
 */

/** CIV-3852: a destination's own departures at a stop replace the row's figure only when they come at most this share of its wait. */
const TOWARD_MORE_OFTEN_BY = 0.8;

/** A stop-card row as buildStopRoutes builds it (CIV-5640: top level so each stage can be its own function). */
export type Branch = { stopId?: string; /** CIV-7590: its ownEdge is the measuring stop's, by the build's mark (dropMarkedTimes). */ markedRow?: ShapeProperties; /** Its longest wait in the period at another platform it was brought in from (guardBroughtRows). */ broughtWait?: number; rKey: string; headsign: string | null; service: ReturnType<typeof buildRouteStopMetric>; rowHeadway: number | null; directionId: number; periodText?: string; /** The edge periodText is written from. */ wordsEdge?: PeriodEdge; /** Read on its own path (splitPathStop, CIV-6520), with too few buses here for a number. */ fewOnOwnPath?: true; /** CIV-7587: periodText is this stop's own, on one of the row's paths. */ onePathWords?: true; /** CIV-7588: its words here were a slowdown that was left out. */ slowdownWords?: true; estimatedMinutes?: readonly number[]; sharedEdge?: { text: string; every: number; estimated?: readonly number[] }; dirKey: string; patterns: number; served: number; overnightCard?: true; ownDestinationStop?: true; rangeLow?: number; poolsWithWords?: true; wordsAddTime?: true; ownEdge?: PeriodEdge; /** CIV-7588: the slowdowns its buses here don't run, and whether the direction's is one for all its buses here. */ offPace?: readonly StopOffPace[]; offPaceWaits?: readonly [own: number, all: number]; paceLeftOut?: readonly [own: number, all: number]; numberLeftOut?: number; sharedOffPace?: number; tripsText?: string; toward?: number; trips?: number; ownTripsAtStop?: true; endStopId?: string; loopsHere?: true; endsHere?: true; lineRow?: StopBranch };
/** buildStopRoutes' routes by name, each with its rows by destination. */
export type RouteMap = Map<string, { shortName: string; label: RouteLabel; longName: string; agencyName: string; agencySlug: string; routeType?: number; branches: Map<string, Branch> }>;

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
      b.wordsEdge = b.ownEdge;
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
      const every = b.paceLeftOut && !b.overnightCard ? stopRowHeadway(b, period) : null;
      if (every == null || waitFitsEvery(b.paceLeftOut![0], every) || b.tripsText == null || b.tripsText === noNumberRowLabel({ nightView: false })) continue;
      if (!b.slowdownWords) b.numberLeftOut = every;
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
      const reading = b.stopId ? stopBranchReading(directionFeaturesByKey.get(b.dirKey), b.stopId, period, b.offPace) : null;
      if (!reading) continue;
      if (reading.leftOut) { b.paceLeftOut = b.offPaceWaits; b.slowdownWords = true; }
      // CIV-6520: a row read on its own path keeps its count of the few buses that leave this stop (The Bus P76 at 3000851, weekday evening: "1 trip from 7–8 PM").
      if (b.fewOnOwnPath && reading.periodText === noNumberWord && b.tripsText != null && b.tripsText !== noNumberWord) { b.rowHeadway = null; continue; }
      if (reading.ownTrips && b.tripsText != null && b.tripsText !== noNumberWord) { b.rowHeadway = null; delete b.periodText; delete b.poolsWithWords; continue; }
      if (b.onePathWords && reading.periodText !== noNumberWord) { b.rowHeadway = null; continue; }
      if (reading.periodText != null) { b.periodText = reading.periodText; b.wordsEdge = reading.edge; b.rowHeadway = null; delete b.poolsWithWords; }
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
export function dropUnservedRows(routeMap: RouteMap, period: TimePeriod): void {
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

/**
 * CIV-1251 row 8: the Shared stretch row's time where the route card shows it (routeCardSharedStretchEdge, the card's own
 * decision), at a stop on the shared stretch (two or more of the direction's destinations serve it), so the same time is
 * never on two lines.
 */
export function stampSharedEdges(routeMap: RouteMap, directionFeaturesByKey: Map<string, ShapeProperties[]>, headsignsAtStop: Map<string, Set<string>>, period: TimePeriod): void {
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
