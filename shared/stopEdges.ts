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
 * CIV-7588, CIV-7605: a change of pace this stop's own buses don't run, and what the line reads instead; none given: the no-number words.
 * A slowdown ("every 17 min until 4:58 PM, then every 33 min") has `until` and `then`, a slow start ("every 36 min, then every 10 from
 * 6:03 PM") `from` and `before`; `late` where the first bus here comes too late for a number alone (CIV-7605).
 */
export type StopOffPace = PaceChange & { instead?: PieceTreatment; late?: true };
/** What an edge says of a change of pace, without its named long wait or its worked-out times. */
export type PaceChange = Pick<PeriodEdge, 'until' | 'every' | 'then' | 'from' | 'before' | 'early'>;

/** Whether two edges name the same change of pace. */
export function samePace(a: PaceChange, b: PaceChange): boolean {
  return a.every === b.every && a.until === b.until && a.then === b.then && a.from === b.from && a.before === b.before;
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
  /** CIV-7588: per period, the changes of pace this destination's own buses don't run here. */
  offPace?: Partial<Record<PeriodKey, StopOffPace[]>>;
  /**
   * CIV-7588: with offPace, the longest wait here in minutes, of this destination's buses and of the whole direction's. Both count
   * from the period's start to its end, so a bus that comes once has the whole period. A number that takes the slowdown's place shows
   * only where these waits fit it.
   */
  offPaceWaits?: Partial<Record<PeriodKey, [own: number, all: number]>>;
  /** CIV-7605: with offPace, this destination's own buses here (first, last, count), where the period's entry above isn't the same three numbers: the line gives these trips and hours, never a bus that goes to another destination. */
  offPaceTrips?: Partial<Record<PeriodKey, StopPeriodEdge>>;
  /** CIV-7588: the periods where the Shared stretch line's change of pace doesn't hold for the direction's buses here, each with their longest wait (minutes). */
  sharedOffPace?: Partial<Record<PeriodKey, number>>;
  /** CIV-7605: in those periods and offPace's, every bus of the direction leaving here (first, last, count) and the destinations they go to, so the card can tell a bus that has no line. */
  sharedTrips?: Partial<Record<PeriodKey, SharedTrips>>;
};
export interface SharedTrips { at: [first: number, last: number, count: number]; signs: string[] }

/** CIV-7593: a bus that leaves a stop: its minute (GTFS), its trip and where it goes. CIV-7277's list has the same names. */
export interface LeavingBus { minute: number; trip: string; destination: string }

/** CIV-7593: stop id -> part of the day -> the row's own buses there, only where 1 or 2 leave (pipeline/fewBuses.ts). */
export type FewBuses = Record<string, Partial<Record<PeriodKey, LeavingBus[]>>>;

/** CIV-7593: stop id -> part of the day -> the row's trips there, only at stops where one of its buses has no time (pipeline/fewBuses.ts). */
export type UntimedBuses = Record<string, Partial<Record<PeriodKey, string[]>>>;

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
  /**
   * CIV-7593: each row's FewBuses, by row key: per part of the day and trip (its place in `trip`), the stops it leaves and the minute at each,
   * every minute after the first as the difference from the one before (half the size of a list by stop). Missing on files built before it,
   * where no row loses its wait. `untimed` is the row's UntimedBuses: the stops that have the same trips, then those trips.
   */
  fewBuses?: { trip: string[]; rows: Record<string, { destination: string; buses: Partial<Record<PeriodKey, Record<string, [stops: string[], minutes: number[]]>>>; untimed?: Partial<Record<PeriodKey, [stops: string[], trips: number[]][]>> }> };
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

/** Moves each route row's stopPeriodEdges and stopFewBuses off the features (in place) into the file. */
export function extractStopEdges(features: ReadonlyArray<Feature>): AgencyStopEdges {
  const keys = sectionKeys(features);
  const edges: AgencyStopEdges['edges'] = {};
  const trips = new Map<string, number>(), few: NonNullable<AgencyStopEdges['fewBuses']>['rows'] = {};
  const place = (trip: string) => trips.get(trip) ?? trips.set(trip, trips.size).get(trip)!;
  const uneven: NonNullable<AgencyStopEdges['uneven']> = {}, threeBuses: NonNullable<AgencyStopEdges['threeBuses']> = {};
  features.forEach((f, i) => {
    const p = f.properties;
    if (!p) return;
    const key = keys[i];
    if (p.stopFewBuses !== undefined) {
      if (key) { const row = packFewBuses(p.stopFewBuses as FewBuses, p.stopUntimedBuses as UntimedBuses | undefined, place); if (row) few[key] = row; }
      delete p.stopFewBuses;
      delete p.stopUntimedBuses;
    }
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
  return { version: 1, edges, ...(trips.size ? { fewBuses: { trip: [...trips.keys()], rows: few } } : {}), ...(Object.keys(uneven).length > 0 ? { uneven } : {}), ...(Object.keys(threeBuses).length > 0 ? { threeBuses } : {}) };
}

type PackedFewBuses = NonNullable<AgencyStopEdges['fewBuses']>['rows'][string];

function packFewBuses(few: FewBuses, untimed: UntimedBuses | undefined, place: (trip: string) => number): PackedFewBuses | null {
  const buses: PackedFewBuses['buses'] = {}, before = new Map<number[], number>();
  let destination: string | undefined;
  for (const [stopId, byPeriod] of Object.entries(few)) {
    for (const [period, list] of Object.entries(byPeriod) as [PeriodKey, LeavingBus[]][]) {
      for (const bus of list) {
        destination ??= bus.destination;
        const [stops, minutes] = (buses[period] ??= {})[place(bus.trip)] ??= [[], []];
        stops.push(stopId);
        minutes.push(bus.minute - (before.get(minutes) ?? 0));
        before.set(minutes, bus.minute);
      }
    }
  }
  const together: Partial<Record<PeriodKey, Record<string, [string[], number[]]>>> = {};
  for (const [stopId, byPeriod] of Object.entries(untimed ?? {})) {
    for (const [period, list] of Object.entries(byPeriod) as [PeriodKey, string[]][]) {
      const trips = [...new Set(list)].map(place).sort((a, b) => a - b);
      ((together[period] ??= {})[trips.join()] ??= [[], trips])[0].push(stopId);
    }
  }
  const none = Object.entries(together).map(([period, groups]) => [period, Object.values(groups)]);
  return destination === undefined ? null : { destination, buses, ...(none.length ? { untimed: Object.fromEntries(none) } : {}) };
}

/** One row's untimed trips at `stopIds`; undefined where it has none there. */
function unpackUntimed({ untimed }: PackedFewBuses, trips: readonly string[], stopIds: ReadonlySet<string>): UntimedBuses | undefined {
  let out: UntimedBuses | undefined;
  for (const [period, groups] of Object.entries(untimed ?? {}) as [PeriodKey, [string[], number[]][]][]) {
    for (const [stops, list] of groups) for (const id of stops) if (stopIds.has(id)) ((out ??= {})[id] ??= {})[period] = list.map(t => trips[t]);
  }
  return out;
}

/** One row's buses at `stopIds`, each stop's in time order; undefined where it has none there. */
function unpackFewBuses({ destination, buses }: PackedFewBuses, trips: readonly string[], stopIds: ReadonlySet<string>): FewBuses | undefined {
  let out: FewBuses | undefined;
  for (const [period, byTrip] of Object.entries(buses) as [PeriodKey, Record<string, [string[], number[]]>][]) {
    for (const [trip, [stops, minutes]] of Object.entries(byTrip)) {
      let minute = 0;
      stops.forEach((stopId, i) => {
        minute += minutes[i];
        if (stopIds.has(stopId)) (((out ??= {})[stopId] ??= {})[period] ??= []).push({ minute, trip: trips[Number(trip)], destination });
      });
    }
  }
  for (const byPeriod of Object.values(out ?? {})) for (const list of Object.values(byPeriod)) list.sort((a, b) => a.minute - b.minute);
  return out;
}

/**
 * The rows with the file's edges and few buses put back on the ones that have an entry at one of `stopIds` (stopPeriodEdges and
 * stopFewBuses, as the readers take them). Rows without an entry, and every row where the file is missing, are returned as they are: the readers
 * then use the row's own times. Nothing is changed in place.
 */
export function attachStopEdges<F extends Feature>(features: readonly F[], file: AgencyStopEdges | null | undefined, stopIds: Iterable<string>, fewBusStops?: Iterable<string>): F[] {
  if (!file || file.version !== 1) return [...features];
  const ids = [...stopIds], idSet = new Set(fewBusStops ?? ids), few = file.fewBuses;
  if (!few && !file.uneven && !file.threeBuses && !ids.some(id => file.edges[id])) return [...features];
  const keys = sectionKeys(features);
  return features.map((f, i) => {
    const key = keys[i];
    if (!key || !f.properties) return f;
    let own: Record<string, StopEdgesByPeriod> | undefined;
    for (const id of ids) {
      const entry = file.edges[id]?.[key];
      if (entry) (own ??= {})[id] = entry;
    }
    const row = few?.rows[key], buses = row && unpackFewBuses(row, few!.trip, idSet), untimed = row && unpackUntimed(row, few!.trip, idSet);
    const order = (f.properties.stopOrder as string[] | undefined) ?? [], uneven = file.uneven?.[key] ? unevenAt(file.uneven[key], order, ids) : undefined;
    const three = file.threeBuses?.[key] ? threeBusHoursAt(file.threeBuses[key], order, ids) : undefined;
    return own || buses || untimed || uneven || three ? { ...f, properties: { ...f.properties, ...(own ? { stopPeriodEdges: own } : {}), ...(buses ? { stopFewBuses: buses } : {}), ...(untimed ? { stopUntimedBuses: untimed } : {}), ...(uneven ? { stopUneven: uneven } : {}), ...(three ? { stopThreeBusHours: three } : {}) } } : f;
  });
}
