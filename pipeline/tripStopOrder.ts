import type { GtfsStopTime } from '../types/gtfs.js';

/** Number(stop_sequence), or null where the feed left it blank or wrote no number: such a trip keeps its file order. */
const sequenceOf = (row: GtfsStopTime): number | null => {
  const text = String(row.stop_sequence ?? '').trim();
  const n = Number(text);
  return text === '' || !Number.isFinite(n) ? null : n;
};

/**
 * CIV-7670: puts the stop_times rows of each trip written out of order into stop_sequence order, in place, and returns how many trips it
 * moved. GTFS lets a file list a trip's stops in any order, but every reader that keeps a trip's first visit to a stop takes the first one
 * in the file: Yuma's 5 read its 9:25 AM bus at 3rd Street and Gila as 10:17 AM, the second time round the loop. A trip's rows
 * stay in the places its rows already held, so every other trip, and a feed written in order, is untouched.
 */
export function orderTripStops(rows: GtfsStopTime[]): number {
  const last = new Map<string, number>();
  const unordered = new Set<string>(), unreadable = new Set<string>();
  let trip: string | undefined, before = -Infinity;
  for (const row of rows) {
    if (row.trip_id !== trip) {
      if (trip !== undefined) last.set(trip, before);
      trip = row.trip_id;
      before = last.get(trip) ?? -Infinity;
    }
    const n = sequenceOf(row);
    if (n === null) { unreadable.add(trip); continue; }
    if (n < before) unordered.add(trip);
    else before = n;
  }
  for (const id of unreadable) unordered.delete(id);
  if (unordered.size === 0) return 0;
  const places = new Map<string, number[]>();
  rows.forEach((row, i) => {
    if (unordered.has(row.trip_id)) (places.get(row.trip_id) ?? places.set(row.trip_id, []).get(row.trip_id)!).push(i);
  });
  for (const at of places.values()) {
    const sorted = at.map(i => rows[i]).sort((a, b) => sequenceOf(a)! - sequenceOf(b)!);
    at.forEach((i, k) => { rows[i] = sorted[k]; });
  }
  return unordered.size;
}
