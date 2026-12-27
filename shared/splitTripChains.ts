/**
 * CIV-4682 / CIV-5111 rule, shared by the pipeline (pipeline/transforms/join-split-trips.ts) and Live's trip matching
 * (CIV-5412): which trips a feed published as pieces of one run. A piece joins the run before it when the feed says plainly
 * that they are one run:
 * - the same block_id and service_id (the same vehicle on the same days),
 * - the same route and direction_id,
 * - it starts at the very stop the run so far ended at,
 * - within JOIN_SPLIT_MAX_GAP_MINUTES of its arrival there (or the longer wait an agency's settings name for one stop,
 *   `maxGapAt`; CIV-7637: some buses wait up to 23 minutes at Pearson Terminal 3 mid-trip),
 * - and it shares no stop but that one with the run so far, which must not end where it began (a loop's laps stay apart).
 * A frequency-based trip is never joined. Pure: no files.
 */
export const JOIN_SPLIT_MAX_GAP_MINUTES = 5;

export interface SplitTripCandidate {
  trip_id: string;
  route_id: string;
  service_id: string;
  block_id?: string | null;
  direction_id?: string | null;
}

/** One stop time, in seconds after the service day's midnight (null when the feed leaves it blank). */
export interface SplitTripStop { stopId: string; arr: number | null; dep: number | null }

/**
 * The runs made of several pieces: the first piece's trip_id -> every piece's trip_id in order (first included). Trips not
 * in a run of 2 or more are left out. `stopsOf` gives each trip's stop times in stop order.
 */
export function splitTripChains(
  trips: readonly SplitTripCandidate[],
  stopsOf: (tripId: string) => readonly SplitTripStop[] | undefined,
  frequencyTrips: ReadonlySet<string> = new Set(),
  maxGapAt: (routeId: string, stopId: string) => number = () => JOIN_SPLIT_MAX_GAP_MINUTES,
): Map<string, string[]> {
  const startOf = (rows: readonly SplitTripStop[]) => rows[0].dep ?? rows[0].arr;
  const blocks = new Map<string, { t: SplitTripCandidate; rows: readonly SplitTripStop[] }[]>();
  for (const t of trips) {
    if (!t.block_id || frequencyTrips.has(t.trip_id)) continue;
    const rows = stopsOf(t.trip_id);
    if (!rows?.length || startOf(rows) == null) continue;
    const key = `${t.service_id}\u0000${t.block_id}`;
    (blocks.get(key) ?? blocks.set(key, []).get(key)!).push({ t, rows });
  }
  const chains = new Map<string, string[]>();
  for (const list of blocks.values()) {
    list.sort((a, b) => startOf(a.rows)! - startOf(b.rows)!);
    let head: { t: SplitTripCandidate; ids: string[]; first: string; seen: Set<string>; end: SplitTripStop } | null = null;
    for (const { t, rows } of list) {
      if (head) {
        const start = rows[0];
        const arrive = head.end.arr ?? head.end.dep, leave = start.dep ?? start.arr;
        const gap = arrive != null && leave != null ? leave - arrive : null;
        const onlyJoint = rows.slice(1).every(r => !head!.seen.has(r.stopId));
        if (head.t.route_id === t.route_id && (head.t.direction_id ?? '') === (t.direction_id ?? '') && head.end.stopId === start.stopId
          && head.first !== head.end.stopId && onlyJoint
          && gap != null && gap >= 0 && gap <= maxGapAt(t.route_id, start.stopId) * 60) {
          head.ids.push(t.trip_id);
          for (const r of rows) head.seen.add(r.stopId);
          head.end = rows[rows.length - 1];
          if (head.ids.length === 2) chains.set(head.ids[0], head.ids);
          continue;
        }
      }
      head = { t, ids: [t.trip_id], first: rows[0].stopId, seen: new Set(rows.map(r => r.stopId)), end: rows[rows.length - 1] };
    }
  }
  return chains;
}
