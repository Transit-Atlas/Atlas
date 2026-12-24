// CIV-4165 (Ryan: "first/last bus from the first stop, counting only buses that run the whole way"): each row's first and
// last boarding over only the trips of its route direction's day that run the row's whole line, from its first stop to its
// last. tripStartFirst/Last (CIV-2229, #1791) stay as they are and still count short trips.
import { computeTripStartFirst, computeTripStartLast } from './headway-utils.js';
import { samePlace, type Places } from './vehiclePatterns.js';
import { SHORT_TURN_LEN_RATIO } from '../shared/rules/limits.js';

/** One trip's start in a route direction's day (stopDepartureIndex addTripStart): `late` is `mins` with #1791's night rule. */
export type TripStartEntry = { tripId: string; mins: number; late: number };

type StopTimeLike = { stop_id: string; stop_sequence: string | number };

/** A trip's first and last stop by stop_sequence, and how many stops it serves. */
export function tripEndStops(stopTimes: readonly StopTimeLike[] | undefined): LineEnds | undefined {
  if (!stopTimes?.length) return undefined;
  let first = stopTimes[0], last = stopTimes[0];
  for (const st of stopTimes) {
    if (Number(st.stop_sequence) < Number(first.stop_sequence)) first = st;
    if (Number(st.stop_sequence) > Number(last.stop_sequence)) last = st;
  }
  return { first: first.stop_id, last: last.stop_id, stops: stopTimes.length };
}

/** A trip's or a row's two ends, with how many stops it serves. */
export type LineEnds = { first: string; last: string; stops: number };

/** A row's own ends: its first stop, and endStopId where an agency's branchEnds sets it, else the last of its stopOrder. */
export function rowLineEnds(row: { stopOrder?: readonly string[]; endStopId?: string }): LineEnds | undefined {
  const order = row.stopOrder;
  if (!order?.length) return undefined;
  return { first: order[0], last: row.endStopId ?? order[order.length - 1], stops: order.length };
}

/**
 * The row's fullTripFirst/fullTripLast from its group's trip starts: only trips that run the row's whole line. A trip does when
 * - its first and last stop are the row's, read at the parent station; or
 * - (CIV-6739) both its ends are the same place as the row's (samePlace: a platform on the street outside the station counts, TTC
 *   25's early trips at Broadview) and it is no short turn of the row (SHORT_TURN_LEN_RATIO of its stops); or
 * - (CIV-6739) it runs an opposite row's line the other way, where the row is its direction's only one, so nothing else shows
 *   that line: MBTA CT3 has a row to each of its two ends but one row back from both. Never a short turn of the row: under that share
 *   of its stops, with both ends on its line (Cleveland 26 from Westgate, 62 of 110 stops, whose first is at 3:20 AM).
 * Undefined when the row has no such trip; a null value where computeTripStart* gives none.
 */
export function fullRouteBoardings(
  row: { stopOrder?: readonly string[]; endStopId?: string },
  starts: readonly TripStartEntry[] | undefined,
  endsOf: (tripId: string) => LineEnds | undefined,
  places: Places,
  oppositeLines: readonly LineEnds[] = [],
): { fullTripFirst: number | null; fullTripLast: number | null } | undefined {
  const line = rowLineEnds(row);
  if (!line || !starts?.length) return undefined;
  const station = (id: string) => places.parentOf?.get(id) ?? id;
  const sameEnds = (trip: LineEnds, first: string, last: string) => station(trip.first) === station(first) && station(trip.last) === station(last);
  const isShort = (trip: LineEnds) => trip.stops < line.stops * SHORT_TURN_LEN_RATIO;
  const onLine = (id: string) => row.stopOrder!.some(stop => samePlace(id, stop, places));
  const runsLine = (trip: LineEnds) => sameEnds(trip, line.first, line.last)
    || (!isShort(trip) && samePlace(trip.first, line.first, places) && samePlace(trip.last, line.last, places))
    || (oppositeLines.some(o => sameEnds(trip, o.last, o.first)) && !(isShort(trip) && onLine(trip.first) && onLine(trip.last)));
  const full = starts.filter(s => {
    const trip = endsOf(s.tripId);
    return trip !== undefined && runsLine(trip);
  });
  if (!full.length) return undefined;
  return {
    fullTripFirst: computeTripStartFirst(full.map(s => s.mins)) ?? null,
    fullTripLast: computeTripStartLast(full.map(s => s.late)) ?? null,
  };
}

type RowSlot = { shortName: string; dirId: string; day: string };

/** Sets fullTripFirst/fullTripLast on every row of featureStopHeadwaySlots, once the rows have their stopOrder. */
export function applyFullRouteBoardings(
  slots: Iterable<[{ properties: Record<string, unknown> }, RowSlot]>,
  startsByGroup: ReadonlyMap<string, readonly TripStartEntry[]>,
  stopTimesByTripId: ReadonlyMap<string, readonly StopTimeLike[] | undefined>,
  places: Places,
): void {
  const endsByTrip = new Map<string, LineEnds | undefined>();
  const endsOf = (tripId: string) => {
    if (!endsByTrip.has(tripId)) endsByTrip.set(tripId, tripEndStops(stopTimesByTripId.get(tripId)));
    return endsByTrip.get(tripId);
  };
  const rows = [...slots];
  const linesByGroup = new Map<string, LineEnds[]>();
  const keyOf = (slot: RowSlot, dirId = slot.dirId) => `${slot.shortName}::${dirId}::${slot.day}`;
  for (const [feature, slot] of rows) {
    const line = rowLineEnds(feature.properties);
    if (line) linesByGroup.set(keyOf(slot), [...(linesByGroup.get(keyOf(slot)) ?? []), line]);
  }
  for (const [feature, slot] of rows) {
    const props = feature.properties as { stopOrder?: string[]; endStopId?: string; fullTripFirst?: number | null; fullTripLast?: number | null };
    const onlyRow = linesByGroup.get(keyOf(slot))?.length === 1;
    const opposite = onlyRow ? linesByGroup.get(keyOf(slot, slot.dirId === '0' ? '1' : '0')) : undefined;
    const result = fullRouteBoardings(props, startsByGroup.get(keyOf(slot)), endsOf, places, opposite);
    if (!result) continue;
    props.fullTripFirst = result.fullTripFirst;
    props.fullTripLast = result.fullTripLast;
  }
}
