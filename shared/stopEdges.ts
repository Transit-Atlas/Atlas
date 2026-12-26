/**
 * CIV-4437 (#2272): a stop's own first and last departure and trip count per period, for the stop card's and the MCP's from /
 * until words and trip counts at stops other than a row's measuring stop. Not on the route features (it would grow the map
 * download by 8-31% gzip on big agencies): a per-agency file, `atlas/{slug}-stop-edges.json`, fetched when a stop card opens.
 * Keyed by stop, then by the row's key (sectionKeys: route, direction, day, headsign, branch, variant, numbered where those
 * repeat, so a route's rows read alone get the same keys as the whole file). Sparse: only the stops and periods where the
 * stop's own words differ from the row's measuring stop's (pipeline/stopDeparturesToward.ts); readers fall back to the row's
 * own figures wherever there is no entry, or no file.
 */
import type { PeriodKey } from './config.js';
import { sectionKeys } from './agencySections.js';
import type { PeriodEdge } from './periodEdge.js';

/** [first, last, count]: first and last departure in minutes since midnight (GTFS, past 1440 after midnight), and the trips. */
export type StopPeriodEdge = [number, number, number];
/**
 * CIV-5390 (Atlas-Internal#1613): `ownEdge` is the row's own late start or early end read at this stop from its own trips there,
 * for a period its measuring stop has no trips in (YRT 85 "Leslie Street via Rutherford GO Station" is measured at a stop only
 * its morning trips pass; at Rutherford GO Platform 4 its evening runs every 16 until 7:34 PM). Same rule as the measuring
 * stop's (ownEdgesAtStop), so the stop card words it the same way.
 */
export type StopEdgesByPeriod = Partial<Record<PeriodKey, StopPeriodEdge>> & {
  ownEdge?: Partial<Record<PeriodKey, PeriodEdge>>;
  /**
   * CIV-6221: per period, which of the entry's first and last departure (minutes) Atlas worked out between a trip's timed stops;
   * written only where one is. Files built before it, and entries with none, read as none estimated. An ownEdge carries its own (PeriodEdge.est).
   */
  est?: Partial<Record<PeriodKey, number[]>>;
};

/** CIV-7593: a bus that leaves a stop: its minute (GTFS), its trip and where it goes. CIV-7277's list has the same names. */
export interface LeavingBus { minute: number; trip: string; destination: string }

/** CIV-7593: stop id -> part of the day -> the row's own buses there, only where 1 or 2 leave (pipeline/fewBuses.ts). */
export type FewBuses = Record<string, Partial<Record<PeriodKey, LeavingBus[]>>>;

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
  /**
   * CIV-7593: each row's FewBuses, by row key. The trips are listed once, and a stop's buses are [minute, place in `trip`]. Missing on files
   * built before it, where no row loses its wait.
   */
  fewBuses?: { trip: string[]; rows: Record<string, { destination: string; stops: Record<string, Partial<Record<PeriodKey, [minute: number, trip: number][]>>> }> };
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

/** Moves each route row's stopPeriodEdges and stopFewBuses off the features (in place) into the file. */
export function extractStopEdges(features: ReadonlyArray<Feature>): AgencyStopEdges {
  const keys = sectionKeys(features);
  const edges: AgencyStopEdges['edges'] = {};
  const trips = new Map<string, number>(), few: NonNullable<AgencyStopEdges['fewBuses']>['rows'] = {};
  const place = (trip: string) => trips.get(trip) ?? trips.set(trip, trips.size).get(trip)!;
  features.forEach((f, i) => {
    const p = f.properties;
    if (!p) return;
    const key = keys[i];
    if (p.stopFewBuses !== undefined) {
      const stops = Object.entries(p.stopFewBuses as FewBuses), destination = Object.values(stops[0]?.[1] ?? {})[0]?.[0]?.destination;
      if (key && destination !== undefined) few[key] = { destination, stops: Object.fromEntries(stops.map(([id, byPeriod]) => [id, mapPeriods(byPeriod, buses => buses.map(b => [b.minute, place(b.trip)] as [number, number]))])) };
      delete p.stopFewBuses;
    }
    if (p.stopPeriodEdges === undefined) return;
    if (key) {
      for (const [stopId, byPeriod] of Object.entries(p.stopPeriodEdges as Record<string, StopEdgesByPeriod>)) {
        (edges[stopId] ??= {})[key] = byPeriod;
      }
    }
    delete p.stopPeriodEdges;
  });
  return { version: 1, edges, ...(trips.size ? { fewBuses: { trip: [...trips.keys()], rows: few } } : {}) };
}

const mapPeriods = <A, B>(byPeriod: Partial<Record<PeriodKey, A>>, change: (value: A) => B): Partial<Record<PeriodKey, B>> =>
  Object.fromEntries(Object.entries(byPeriod).map(([period, value]) => [period, change(value as A)]));

/**
 * The rows with the file's edges and few buses put back on the ones that have an entry at one of `stopIds` (stopPeriodEdges and
 * stopFewBuses, as the readers take them). Rows without an entry, and every row where the file is missing, are returned as they are: the readers
 * then use the row's own times. Nothing is changed in place.
 */
export function attachStopEdges<F extends Feature>(features: readonly F[], file: AgencyStopEdges | null | undefined, stopIds: Iterable<string>): F[] {
  if (!file || file.version !== 1) return [...features];
  const ids = [...stopIds], few = file.fewBuses;
  if (!few && !ids.some(id => file.edges[id])) return [...features];
  const keys = sectionKeys(features);
  return features.map((f, i) => {
    const key = keys[i];
    if (!key || !f.properties) return f;
    let own: Record<string, StopEdgesByPeriod> | undefined;
    for (const id of ids) {
      const entry = file.edges[id]?.[key];
      if (entry) (own ??= {})[id] = entry;
    }
    const row = few?.rows[key], here = row ? ids.filter(id => row.stops[id]) : [];
    const buses: FewBuses = Object.fromEntries(here.map(id => [id, mapPeriods(row!.stops[id], list => list.map(([minute, trip]) => ({ minute, trip: few!.trip[trip], destination: row!.destination })))]));
    return own || here.length ? { ...f, properties: { ...f.properties, ...(own ? { stopPeriodEdges: own } : {}), ...(here.length ? { stopFewBuses: buses } : {}) } } : f;
  });
}
