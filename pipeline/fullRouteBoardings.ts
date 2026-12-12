// CIV-4165 (Ryan: "first/last bus from the first stop, counting only buses that run the whole way"): each row's first and
// last boarding over only the trips of its route direction's day that run the row's whole line, from its first stop to its
// last. tripStartFirst/Last (CIV-2229, #1791) stay as they are and still count short trips.
import { computeTripStartFirst, computeTripStartLast } from './headway-utils.js';

/** One trip's start in a route direction's day (stopDepartureIndex addTripStart): `late` is `mins` with #1791's night rule. */
export type TripStartEntry = { tripId: string; mins: number; late: number };

type StopTimeLike = { stop_id: string; stop_sequence: string | number };

/** A trip's first and last stop by stop_sequence. */
export function tripEndStops(stopTimes: readonly StopTimeLike[] | undefined): { first: string; last: string } | undefined {
  if (!stopTimes?.length) return undefined;
  let first = stopTimes[0], last = stopTimes[0];
  for (const st of stopTimes) {
    if (Number(st.stop_sequence) < Number(first.stop_sequence)) first = st;
    if (Number(st.stop_sequence) > Number(last.stop_sequence)) last = st;
  }
  return { first: first.stop_id, last: last.stop_id };
}

/**
 * The row's fullTripFirst/fullTripLast from its group's trip starts: only trips whose first stop is the row's first stop and
 * whose last stop is the row's end (endStopId where an agency's branchEnds sets it, else the last of stopOrder), both read
 * at the parent station. Undefined when the row has no such trip; a null value where computeTripStart* gives none.
 */
export function fullRouteBoardings(
  row: { stopOrder?: readonly string[]; endStopId?: string },
  starts: readonly TripStartEntry[] | undefined,
  endsOf: (tripId: string) => { first: string; last: string } | undefined,
  childToParent: ReadonlyMap<string, string>,
): { fullTripFirst: number | null; fullTripLast: number | null } | undefined {
  const order = row.stopOrder;
  if (!order?.length || !starts?.length) return undefined;
  const station = (id: string) => childToParent.get(id) ?? id;
  const rowFirst = station(order[0]);
  const rowLast = station(row.endStopId ?? order[order.length - 1]);
  const full = starts.filter(s => {
    const ends = endsOf(s.tripId);
    return ends !== undefined && station(ends.first) === rowFirst && station(ends.last) === rowLast;
  });
  if (!full.length) return undefined;
  return {
    fullTripFirst: computeTripStartFirst(full.map(s => s.mins)) ?? null,
    fullTripLast: computeTripStartLast(full.map(s => s.late)) ?? null,
  };
}

/** Sets fullTripFirst/fullTripLast on every row of featureStopHeadwaySlots, once the rows have their stopOrder. */
export function applyFullRouteBoardings(
  slots: Iterable<[{ properties: Record<string, unknown> }, { shortName: string; dirId: string; day: string }]>,
  startsByGroup: ReadonlyMap<string, readonly TripStartEntry[]>,
  stopTimesByTripId: ReadonlyMap<string, readonly StopTimeLike[] | undefined>,
  childToParent: ReadonlyMap<string, string>,
): void {
  const endsByTrip = new Map<string, { first: string; last: string } | undefined>();
  const endsOf = (tripId: string) => {
    if (!endsByTrip.has(tripId)) endsByTrip.set(tripId, tripEndStops(stopTimesByTripId.get(tripId)));
    return endsByTrip.get(tripId);
  };
  for (const [feature, slot] of slots) {
    const props = feature.properties as { stopOrder?: string[]; endStopId?: string; fullTripFirst?: number | null; fullTripLast?: number | null };
    const result = fullRouteBoardings(props, startsByGroup.get(`${slot.shortName}::${slot.dirId}::${slot.day}`), endsOf, childToParent);
    if (!result) continue;
    props.fullTripFirst = result.fullTripFirst;
    props.fullTripLast = result.fullTripLast;
  }
}
