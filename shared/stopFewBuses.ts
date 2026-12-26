import type { ShapeProperties } from './cardTypes';
import { totalDepartures } from './combinedService';
import type { PeriodKey } from './config';
import { edgeHasTimes, type PeriodEdge } from './periodEdge';
import { MIN_SCHEDULE_DEPARTURES, TWO_BUS_WAIT_TOLERANCE_MIN } from './rules/frequency';
import { loneEdgeRange, measuringStopEdges } from './stopEdgeWords';
import type { StopBranch } from './stopRowFigures';

/**
 * CIV-7593 (CIV-4832 B, Ryan, 2026-12-09, picked 1: "Stop card rows read their own buses at that stop, with a number only when 3 or more
 * buses come there"): the one check of a stop card row's finished words, wherever they came from (its branch, another stop, joined paths
 * or the row's own number). The Rapid 33 at stop 8441, weekday PM peak, read "every 30 min until 4:42 PM" where its 2 buses leave after 5.
 */

/** A row's own buses at the card's stops in the period; `wait` is the one between them where there are two and their times are known. */
export interface RowBusesHere { count: number; wait: number | null }

/**
 * Counted over every pattern to the row's destination (WMATA Silver to Ashburn starts at two ends, 2 trains each) and every stop the card
 * stands for, from the first / last / count its trip words are written from, or the stop's own count, whichever holds more: a row never
 * loses its number to a count that missed a bus. Lone trips count too, and where they are the row's only buses here (NJ Transit 400 to
 * Blackwood at stop 1582, Saturday AM peak: 1 bus, "every 53"). Null where the data counts nothing here, which says nothing.
 * @param stopIds the card's stops, without a platform whose station is one of them (the station's count holds it already)
 * @param cardStops every stop of the card, platforms included: a lone trip is listed at its platform (WMATA Silver to Largo at STN_N06)
 */
export function rowBusesHere(rows: readonly ShapeProperties[], stopIds: readonly string[], period: PeriodKey, loneMinutes?: ReadonlySet<number>, cardStops: Iterable<string> = stopIds): RowBusesHere | null {
  let known = false, count = 0, loneInEdges = 0, first = Infinity, last = -Infinity, timed = 0, atMeasuringPace: number | null = null;
  // Two patterns of the row can hold the very same buses (Pace 802 at 802s0460, weekday evening: 7:39 and 8:04 PM in both), counted once.
  const seen = new Set<string>();
  for (const p of rows) {
    for (const id of stopIds) {
      const edge = p.stopPeriodEdges?.[id]?.[period], counted = p.stopOwnDepartures?.[id];
      if (edge == null && counted == null) {
        // Counted at every stop of its path, so none leave here; off it, only its lone trips do, unless the stop publishes a wait of its own.
        const loneOnly = p.stopLoneDepartures?.[id]?.length && typeof p.stopPeriodHeadways?.[id]?.[period] !== 'number';
        known ||= p.stopOwnDepartures != null && (p.stopOrder?.includes(id) === true || !!loneOnly);
        continue;
      }
      known = true;
      const buses = Math.max(edge?.[2] ?? 0, counted?.[period] ?? 0);
      const times = edge && edge[2] === buses ? `${id}:${edge.join()}` : null;
      if (!buses || (times && seen.has(times))) continue;
      if (times) seen.add(times);
      count = totalDepartures([count, buses]);
      // Off the row's path with no count of its own, the stop's edge holds its lone trips already (CIV-7055, noNumberWords).
      if (counted == null && p.stopLoneDepartures?.[id]?.length && !p.stopOrder?.includes(id)) loneInEdges = Math.max(loneInEdges, buses);
      if (edge && times) { first = Math.min(first, edge[0]); last = Math.max(last, edge[1]); timed = totalDepartures([timed, buses]); }
      // The edges are written only where a stop differs from the row's measuring stop, so with none its buses are as far apart as there.
      else if (!edge) { const pace = measuringStopEdges(p)?.[period]; atMeasuringPace = isPlainEdge(pace) ? pace.every : null; }
    }
  }
  const alreadyCounted = new Set(rows.flatMap(p => [...cardStops].flatMap(id => p.stopLoneInOwn?.[id] ?? [])));
  for (const minutes of loneMinutes ?? []) {
    const here = alreadyCounted.has(minutes) ? undefined : loneEdgeRange(period, new Set([minutes]));
    if (here && loneInEdges-- > 0) continue;
    if (here) { count = totalDepartures([count, 1]); timed += 1; first = Math.min(first, here.first); last = Math.max(last, here.last); }
  }
  if (!known) return null;
  return { count, wait: count !== 2 ? null : timed === 2 ? last - first : timed === 0 ? atMeasuringPace : null };
}

/** "every N min from X" or "until X", with no other wait named. */
const isPlainEdge = (edge: PeriodEdge | undefined): edge is PeriodEdge => edgeHasTimes(edge) && edge.before == null && edge.then == null;

/**
 * Whether the row's wait comes off: 1 or 2 of its buses leave here. Two keep it where it has a "from" or "until" time and is their own
 * wait (CIV-4873, Ryan, 2026-12-09, "1"). With none leaving, the row stays as it is (CIV-7449).
 */
export function tooFewForWait(buses: RowBusesHere | null, wordsEdge: PeriodEdge | undefined): boolean {
  if (!buses || buses.count === 0 || buses.count >= MIN_SCHEDULE_DEPARTURES) return false;
  return !(buses.wait != null && isPlainEdge(wordsEdge) && Math.abs(wordsEdge.every - buses.wait) <= TWO_BUS_WAIT_TOLERANCE_MIN);
}

/** The row with no wait: its trips and their hours (tripsText). The route's own line at the stop still reads the row as it was. */
export function withoutWait<B extends StopBranch>(row: B): B {
  const { periodText: _words, estimatedMinutes: _estimated, rangeLow: _low, poolsWithWords: _pools, wordsAddTime: _adds, ...rest } = row;
  return { ...rest, rowHeadway: null, ownTripsAtStop: true, lineRow: row } as unknown as B;
}

/** The card's stops to count buses at: a platform is left out where its station is one of them. */
export function stopsCountedOnce(features: readonly GeoJSON.Feature[], stopIds: ReadonlySet<string>): string[] {
  if (stopIds.size < 2) return [...stopIds];
  const inStation = new Set<string>();
  for (const f of features) {
    const p = f.properties as { stopId?: string; parentStation?: string } | null;
    if (p?.stopId != null && p.parentStation && p.parentStation !== p.stopId && stopIds.has(p.stopId) && stopIds.has(p.parentStation)) inStation.add(p.stopId);
  }
  return [...stopIds].filter(id => !inStation.has(id));
}
