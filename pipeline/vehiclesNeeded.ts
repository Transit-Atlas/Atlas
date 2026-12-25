/**
 * CIV-1685: buses needed to run a route at a headway, from the agency's own schedule.
 *
 * The trip runs every vehicle count is built on (tripRunsForDay), buses open at a moment
 * (concurrentAt) and buses for a cycle at a headway: ceil(cycle time / headway) (vehiclesForHeadway).
 * Cycles, layover and scheduled buses per service pattern are read in vehiclePatterns.ts.
 * Pure: every input is one calendar day's trips.
 */
import { expandTripFrequencyWindows, parseFrequencyWindow, t2m, type FrequencyWindow } from './transit-utils.js';
import { readStopTimes } from './stopTimesView.js';

/** One run of a vehicle on one calendar day: a trip, or one departure of a frequencies.txt trip. */
export interface TripRun {
  tripId: string;
  routeId: string;
  /** direction_id, or null when the feed gives none. */
  directionId: string | null;
  blockId: string | null;
  firstStop: string;
  lastStop: string;
  /** Minutes after midnight of the service day (may pass 1440). */
  start: number;
  end: number;
  /** The trip's stops in order; only when tripRunsForDay was asked for them. Equal sequences share one array. */
  stopIds?: readonly string[];
}

type TripRow = { trip_id: string; route_id: string; service_id: string; direction_id?: string; block_id?: string };
type StopTimeRow = { trip_id: string; arrival_time?: string; departure_time?: string; stop_id: string; stop_sequence: string | number };
type FrequencyRow = { trip_id: string; start_time: string; end_time: string; headway_secs: string | number };

/**
 * Every run on one day: the trips whose service_id is active that day, timed from their first and
 * last stop. A frequencies.txt trip becomes one run per generated departure, with no block (the
 * template's block_id cannot tell which vehicle runs which departure).
 */
export function tripRunsForDay(
  feed: { trips: readonly TripRow[]; stopTimes: readonly StopTimeRow[]; frequencies?: readonly FrequencyRow[] },
  activeServiceIds: ReadonlySet<string>,
  options: { withStops?: boolean } = {},
): TripRun[] {
  const tripsById = new Map<string, TripRow>();
  for (const trip of feed.trips) if (activeServiceIds.has(trip.service_id)) tripsById.set(trip.trip_id, trip);

  type Ends = { firstSeq: number; firstStop: string; start: number | null; lastSeq: number; lastStop: string; end: number | null };
  const ends = new Map<string, Ends>();
  const stopsByTrip = options.withStops ? new Map<string, Array<[number, string]>>() : null;
  for (const st of readStopTimes(feed)) {
    if (!tripsById.has(st.trip_id)) continue;
    const seq = Number(st.stop_sequence);
    if (!Number.isFinite(seq)) continue;
    if (stopsByTrip) {
      const list = stopsByTrip.get(st.trip_id) ?? [];
      list.push([seq, st.stop_id]);
      stopsByTrip.set(st.trip_id, list);
    }
    const dep = t2m(st.departure_time || st.arrival_time || '');
    const arr = t2m(st.arrival_time || st.departure_time || '');
    const e = ends.get(st.trip_id);
    if (!e) {
      ends.set(st.trip_id, { firstSeq: seq, firstStop: st.stop_id, start: dep, lastSeq: seq, lastStop: st.stop_id, end: arr });
      continue;
    }
    if (seq < e.firstSeq) { e.firstSeq = seq; e.firstStop = st.stop_id; e.start = dep; }
    if (seq > e.lastSeq) { e.lastSeq = seq; e.lastStop = st.stop_id; e.end = arr; }
  }

  const windowsByTrip = new Map<string, FrequencyWindow[]>();
  for (const f of feed.frequencies ?? []) {
    if (!tripsById.has(f.trip_id)) continue;
    const w = parseFrequencyWindow(f);
    if (!w) continue;
    const list = windowsByTrip.get(f.trip_id) ?? [];
    list.push(w);
    windowsByTrip.set(f.trip_id, list);
  }

  const interned = new Map<string, readonly string[]>();
  const stopIdsOf = (tripId: string): { stopIds?: readonly string[] } => {
    const list = stopsByTrip?.get(tripId);
    if (!list) return {};
    const ids = list.sort((a, b) => a[0] - b[0]).map(([, id]) => id);
    const key = ids.join('\u0000');
    if (!interned.has(key)) interned.set(key, ids);
    return { stopIds: interned.get(key)! };
  };

  const runs: TripRun[] = [];
  for (const [tripId, e] of ends) {
    if (e.start == null || e.end == null || e.end < e.start) continue;
    const trip = tripsById.get(tripId)!;
    const base = {
      routeId: trip.route_id,
      directionId: trip.direction_id != null && trip.direction_id !== '' ? String(trip.direction_id) : null,
      firstStop: e.firstStop,
      lastStop: e.lastStop,
      ...stopIdsOf(tripId),
    };
    const windows = windowsByTrip.get(tripId);
    if (windows) {
      const span = e.end - e.start;
      for (const start of expandTripFrequencyWindows(windows, span)) {
        runs.push({ ...base, tripId: `${tripId}@${start}`, blockId: null, start, end: start + span });
      }
    } else {
      runs.push({ ...base, tripId, blockId: trip.block_id ? trip.block_id : null, start: e.start, end: e.end });
    }
  }
  return runs;
}

/** Intervals open at minute t: start <= t < end. */
export function concurrentAt(intervals: ReadonlyArray<[number, number]>, t: number): number {
  let open = 0;
  for (const [s, e] of intervals) if (s <= t && t < e) open++;
  return open;
}

/** Buses to run a cycle at a headway: ceil(cycle / headway); null when either is missing. */
export function vehiclesForHeadway(cycleMin: number | null | undefined, headwayMin: number | null | undefined): number | null {
  if (cycleMin == null || headwayMin == null || !(cycleMin > 0) || !(headwayMin > 0)) return null;
  // The epsilon keeps a cycle of exactly n headways from reading n + 1 through float error.
  return Math.ceil(cycleMin / headwayMin - 1e-9);
}
