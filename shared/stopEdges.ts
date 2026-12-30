/**
 * CIV-4437 (#2272): a stop's own first and last departure and trip count per period, for the stop card's and the MCP's from /
 * until words and trip counts at stops other than a row's measuring stop. Not on the route features (it would grow the map
 * download by 8-31% gzip on big agencies): a per-agency file, `atlas/{slug}-stop-edges.json`, fetched when a stop card opens.
 * Keyed by stop, then by the row's key (sectionKeys: route, direction, day, headsign, branch, variant, numbered where those
 * repeat, so a route's rows read alone get the same keys as the whole file). Sparse: only the stops and periods where the
 * stop's own words differ from the row's measuring stop's (pipeline/stopDeparturesToward.ts), and a mark (`same`) where from /
 * until words are the same; readers fall back to the row's own figures wherever there is no entry, or no file.
 */
import type { PeriodKey } from './config.js';
import { sectionKeys } from './agencySections.js';
import type { LeavingHoursByStop } from './leavingHours.js';
import type { PeriodEdge } from './periodEdge.js';
import type { PieceTreatment } from './pieceReadings.js';
import { GRACE_MINUTES, GRACE_PERCENT } from './rules/frequency.js';
import { packThreeBusHours, threeBusHoursAt, type PackedThreeBusHours, type ThreeBusHours } from './stopThreeHours.js';
import { packUneven, unevenAt, type PackedUneven, type UnevenStops } from './unevenStops.js';

/** [first, last, count]: first and last departure in minutes since midnight (GTFS, past 1440 after midnight), and the trips. */
export type StopPeriodEdge = [number, number, number];
/**
 * CIV-5390 (Atlas-Internal#1613): `ownEdge` is the row's own late start or early end read at this stop from its own trips there,
 * for a period its measuring stop has no trips in (YRT 85 "Leslie Street via Rutherford GO Station" is measured at a stop only
 * its morning trips pass; at Rutherford GO Platform 4 its evening runs every 16 until 7:34 PM). Same rule as the measuring
 * stop's (ownEdgesAtStop), so the stop card words it the same way.
 */
/**
 * CIV-7588: a slowdown ("every 17 min until 4:58 PM, then every 33 min") this stop's own buses don't run, and what the line reads
 * instead; none given: the no-number words.
 */
export type StopOffPace = { until: number; every: number; then: number; instead?: PieceTreatment };

/** The entry for the slowdown an edge names, among those the stop's buses don't run. */
export function sameSlowdown(a: StopOffPace, edge: Pick<PeriodEdge, 'until' | 'every' | 'then'>): boolean {
  return a.until === edge.until && a.every === edge.every && a.then === edge.then;
}

/** A wait fits "every N" within the usual grace, whichever of the two is more. */
export const waitFitsEvery = (wait: number, every: number): boolean => wait <= Math.max(every + GRACE_MINUTES, every * (1 + GRACE_PERCENT));

export type StopEdgesByPeriod = Partial<Record<PeriodKey, StopPeriodEdge>> & {
  ownEdge?: Partial<Record<PeriodKey, PeriodEdge>>;
  /**
   * CIV-6221: per period, which of the entry's first and last departure (minutes) Atlas worked out between a trip's timed stops;
   * written only where one is. Files built before it, and entries with none, read as none estimated. An ownEdge carries its own (PeriodEdge.est).
   */
  est?: Partial<Record<PeriodKey, number[]>>;
  /**
   * CIV-7590: the periods whose from / until words at this stop are exactly the measuring stop's (same wait, same times), so the
   * card may use them here. Without it an absent period can't be told from one nobody read, and the card shows a bare wait
   * (Oakville 11 at stop 342, weekday Evening: "every 60" where the last bus is 9:23 PM).
   */
  same?: PeriodKey[];
  /** CIV-7588: per period, the slowdowns this destination's own buses don't run here. */
  offPace?: Partial<Record<PeriodKey, StopOffPace[]>>;
  /**
   * CIV-7588: with offPace, the longest wait here in minutes, of this destination's buses and of the whole direction's. The first counts
   * from the period's start to its end, so a bus that comes once has the whole period; the second is between buses. A number that takes
   * the slowdown's place shows only where these waits fit it.
   */
  offPaceWaits?: Partial<Record<PeriodKey, [own: number, all: number]>>;
  /** CIV-7588: the periods where the Shared stretch line's slowdown doesn't hold for the direction's buses here, each with their longest wait (minutes). */
  sharedOffPace?: Partial<Record<PeriodKey, number>>;
};

export interface AgencyStopEdges {
  /** Bumped when the entry shape changes. */
  version: 1;
  /** stop id -> row key -> period -> edge. */
  edges: Record<string, Record<string, StopEdgesByPeriod>>;
  /**
   * CIV-6221: stops whose feed left some times blank that Atlas worked out between the trip's timed stops: stop id ->
   * [estimated stop times, all its stop times] in the schedule (stopTimesEstimated). Missing where no time was worked out, and on files built before it.
   */
  estimated?: Record<string, [estimated: number, all: number]>;
  /** CIV-7449: how many buses leave each stop in each hour, by route, for a line with no figure (leavingHours.ts). Missing on files built before it. */
  leaving?: LeavingHoursByStop;
  /** CIV-7591: this build left the buses that end at a stop out of its card's counts (stopLeavingValues). Always written; missing only on files built before it, whose counts still hold them. */
  ownLeaving?: true;
  /** CIV-7566: where a row's buses don't come evenly at a stop, by row key (shared/unevenStopRows.ts). Missing on files built before it. */
  uneven?: Record<string, PackedUneven>;
  /** CIV-6924: the hours a row's 3 buses leave a stop, by row key, where the stop has no times of its own for them (stopThreeHours.ts). Missing on files built before it. */
  threeBuses?: Record<string, PackedThreeBusHours>;
}

type Props = Record<string, unknown>;
type Feature = { geometry?: { type?: string } | null; properties?: Props | null };

/**
 * CIV-6221: whether every one of a stop's times is one Atlas worked out. The fallback for a time the per-time flags
 * (PeriodEdge.est, StopEdgesByPeriod.est) don't name: where every time at the stop was worked out, any time the card shows is.
 * A stop where only some were is marked time by time.
 */
export function stopTimesEstimated(file: AgencyStopEdges | null | undefined, stopId: string): boolean {
  const entry = file?.estimated?.[stopId];
  return !!entry && entry[1] > 0 && entry[0] === entry[1];
}

/** The file a release carries for an agency that has none yet, so the app never requests a file the release lacks. */
export function emptyAgencyStopEdges(): AgencyStopEdges {
  return { version: 1, edges: {} };
}

/** Moves each route row's stopPeriodEdges off the features (in place) into the file. */
export function extractStopEdges(features: ReadonlyArray<Feature>): AgencyStopEdges {
  const keys = sectionKeys(features);
  const edges: AgencyStopEdges['edges'] = {};
  const uneven: NonNullable<AgencyStopEdges['uneven']> = {}, threeBuses: NonNullable<AgencyStopEdges['threeBuses']> = {};
  features.forEach((f, i) => {
    const p = f.properties;
    if (!p) return;
    const key = keys[i];
    if (p.stopUneven !== undefined) {
      if (key) uneven[key] = packUneven(p.stopUneven as UnevenStops, (p.stopOrder as string[] | undefined) ?? []);
      delete p.stopUneven;
    }
    if (p.stopThreeBusHours !== undefined) {
      const edgesHere = p.stopPeriodEdges as Record<string, StopEdgesByPeriod> | undefined, unsaid: ThreeBusHours = {};
      for (const [stopId, periods] of Object.entries(p.stopThreeBusHours as ThreeBusHours)) for (const [pk, hours] of Object.entries(periods) as [PeriodKey, [number, number]][]) if (edgesHere?.[stopId]?.[pk]?.[2] !== 3) (unsaid[stopId] ??= {})[pk] = hours;
      if (key && Object.keys(unsaid).length > 0) threeBuses[key] = packThreeBusHours(unsaid, (p.stopOrder as string[] | undefined) ?? []);
      delete p.stopThreeBusHours;
    }
    if (p.stopPeriodEdges === undefined) return;
    if (key) {
      for (const [stopId, byPeriod] of Object.entries(p.stopPeriodEdges as Record<string, StopEdgesByPeriod>)) {
        (edges[stopId] ??= {})[key] = byPeriod;
      }
    }
    delete p.stopPeriodEdges;
  });
  return { version: 1, edges, ...(Object.keys(uneven).length > 0 ? { uneven } : {}), ...(Object.keys(threeBuses).length > 0 ? { threeBuses } : {}) };
}

/**
 * The rows with the file's edges put back on the ones that have an entry at one of `stopIds` (stopPeriodEdges, as the
 * readers take it). Rows without an entry, and every row where the file is missing, are returned as they are: the readers
 * then use the row's own times. Nothing is changed in place.
 */
export function attachStopEdges<F extends Feature>(features: readonly F[], file: AgencyStopEdges | null | undefined, stopIds: Iterable<string>): F[] {
  if (!file || file.version !== 1) return [...features];
  const ids = [...stopIds];
  if (!file.uneven && !file.threeBuses && !ids.some(id => file.edges[id])) return [...features];
  const keys = sectionKeys(features);
  return features.map((f, i) => {
    const key = keys[i];
    if (!key || !f.properties) return f;
    let own: Record<string, StopEdgesByPeriod> | undefined;
    for (const id of ids) {
      const entry = file.edges[id]?.[key];
      if (entry) (own ??= {})[id] = entry;
    }
    const order = (f.properties.stopOrder as string[] | undefined) ?? [], uneven = file.uneven?.[key] ? unevenAt(file.uneven[key], order, ids) : undefined;
    const three = file.threeBuses?.[key] ? threeBusHoursAt(file.threeBuses[key], order, ids) : undefined;
    return own || uneven || three ? { ...f, properties: { ...f.properties, ...(own ? { stopPeriodEdges: own } : {}), ...(uneven ? { stopUneven: uneven } : {}), ...(three ? { stopThreeBusHours: three } : {}) } } : f;
  });
}
