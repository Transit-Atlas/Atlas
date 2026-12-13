import type { GtfsData } from '../../types/gtfs.js';

/**
 * CIV-4682: a feed that publishes one bus run as two trips, split at a timing point (TTC's 63 Ossington is cut at
 * Ossington Station both ways: 1,070 halves on the 2026-12-21 feed), so Atlas read each half as its own pattern: the
 * 63's card rows and branches stopped at Ossington. The halves are joined back into one trip when the feed says plainly
 * that they are one run:
 * - the same block_id and service_id (the same vehicle on the same days),
 * - the same route and direction_id,
 * - the next trip in the block starts at the very stop the previous one ended at,
 * - within JOIN_SPLIT_MAX_GAP_MINUTES of its arrival there (the 63's are 0-3 minutes),
 * - and the two share no stop but that one, and the first doesn't end where it began (so a loop's laps stay apart).
 * A frequency-based trip is never joined. The first half keeps its trip_id; the joined run takes its last half's headsign,
 * the place it ends (CIV-5205: Niagara 115's halves read "Morrison/Dorchester - Bus Terminal" then "Bus Terminal", so the
 * joined run kept the first half's name beside the Victoria/Queen-to-Terminal-only trips' "Bus Terminal" row; with one name
 * the direction is one row read on the whole route, weekday AM peak "every 30 from 7:22", where the first full run reaches
 * it; the old "every 30" came only from two short trips on a one-stop stretch); the shared stop becomes one stop time (the first half's
 * arrival, the second half's departure); the second half's shape is appended to the first's.
 */
export const JOIN_SPLIT_MAX_GAP_MINUTES = 5;

export interface JoinSplitTripsResult {
  gtfs: GtfsData;
  /** Second halves folded into the trip before them. */
  joined: number;
  /** route_id -> halves joined on it. */
  byRoute: Record<string, number>;
}

type StopTime = GtfsData['stopTimes'][number];

const secondsOf = (time: string | undefined): number | null => {
  const m = /^(\d+):(\d\d):(\d\d)$/.exec((time ?? '').trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
};

export function joinSplitTrips(gtfs: GtfsData, routeIds?: ReadonlySet<string>): JoinSplitTripsResult {
  const frequencyTrips = new Set((gtfs.frequencies ?? []).map(f => f.trip_id));
  const candidates = new Map(gtfs.trips
    .filter(t => t.block_id && !frequencyTrips.has(t.trip_id) && (!routeIds || routeIds.has(t.route_id)))
    .map(t => [t.trip_id, t]));
  if (!candidates.size) return { gtfs, joined: 0, byRoute: {} };

  const rows = new Map<string, StopTime[]>();
  for (const st of gtfs.stopTimes) {
    if (!candidates.has(st.trip_id)) continue;
    (rows.get(st.trip_id) ?? rows.set(st.trip_id, []).get(st.trip_id)!).push(st);
  }
  for (const list of rows.values()) list.sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));

  const blocks = new Map<string, string[]>();
  for (const [id, t] of candidates) {
    const list = rows.get(id);
    if (!list?.length || secondsOf(list[0].departure_time || list[0].arrival_time) == null) continue;
    const key = `${t.service_id}\u0000${t.block_id}`;
    (blocks.get(key) ?? blocks.set(key, []).get(key)!).push(id);
  }

  const absorbedInto = new Map<string, string>();
  const merged = new Map<string, StopTime[]>();
  const shapeParts = new Map<string, string[]>();
  const lastHeadsign = new Map<string, string>();
  const byRoute: Record<string, number> = {};
  for (const ids of blocks.values()) {
    ids.sort((a, b) => secondsOf(rows.get(a)![0].departure_time || rows.get(a)![0].arrival_time)! - secondsOf(rows.get(b)![0].departure_time || rows.get(b)![0].arrival_time)!);
    let head: string | null = null;
    for (const id of ids) {
      const t = candidates.get(id)!;
      const own = rows.get(id)!;
      if (head) {
        const h = candidates.get(head)!;
        const headRows = merged.get(head) ?? rows.get(head)!;
        const end = headRows[headRows.length - 1], start = own[0];
        const arrive = secondsOf(end.arrival_time || end.departure_time), leave = secondsOf(start.departure_time || start.arrival_time);
        const gap = arrive != null && leave != null ? leave - arrive : null;
        // A loop's laps are not halves: the run so far must not start where it ends, and the next trip must share only the
        // joining stop with it (Kingston's and Blacksburg's loops continue in the same block, same route and direction).
        const seen = new Set(headRows.map(r => r.stop_id));
        const onlyJoint = own.slice(1).every(r => !seen.has(r.stop_id));
        if (h.route_id === t.route_id && (h.direction_id ?? '') === (t.direction_id ?? '') && end.stop_id === start.stop_id
          && headRows[0].stop_id !== end.stop_id && onlyJoint
          && gap != null && gap >= 0 && gap <= JOIN_SPLIT_MAX_GAP_MINUTES * 60) {
          const base = Number(end.stop_sequence);
          const joinedRows = [
            ...headRows.slice(0, -1),
            { ...end, departure_time: start.departure_time || end.departure_time },
            ...own.slice(1).map((st, i) => ({ ...st, trip_id: head!, stop_sequence: String(base + i + 1) })),
          ];
          merged.set(head, joinedRows);
          absorbedInto.set(id, head);
          if (t.trip_headsign) lastHeadsign.set(head, t.trip_headsign); else lastHeadsign.delete(head);
          if (t.shape_id) shapeParts.set(head, [...(shapeParts.get(head) ?? (h.shape_id ? [h.shape_id] : [])), t.shape_id]);
          byRoute[t.route_id] = (byRoute[t.route_id] ?? 0) + 1;
          continue;
        }
      }
      head = id;
    }
  }
  if (!absorbedInto.size) return { gtfs, joined: 0, byRoute: {} };

  // A joined trip's line is its halves' lines end to end, as one new shape (the halves' own shapes stay for other trips).
  const shapeById = new Map((gtfs.shapes ?? []).map(s => [s.id, s]));
  const newShapes = new Map<string, GtfsData['shapes'][number]>();
  const shapeOfTrip = new Map<string, string>();
  for (const [trip, parts] of shapeParts) {
    if (parts.length < 2 || !parts.every(p => shapeById.has(p))) continue;
    const id = parts.join('+');
    if (!newShapes.has(id)) newShapes.set(id, { id, points: parts.flatMap((p, i) => (i === 0 ? shapeById.get(p)!.points : shapeById.get(p)!.points.slice(1))) });
    shapeOfTrip.set(trip, id);
  }

  return {
    gtfs: {
      ...gtfs,
      trips: gtfs.trips.filter(t => !absorbedInto.has(t.trip_id)).map(t => ({
        ...t,
        ...(shapeOfTrip.has(t.trip_id) ? { shape_id: shapeOfTrip.get(t.trip_id) } : {}),
        ...(lastHeadsign.has(t.trip_id) ? { trip_headsign: lastHeadsign.get(t.trip_id) } : {}),
      })),
      stopTimes: [
        ...gtfs.stopTimes.filter(st => !absorbedInto.has(st.trip_id) && !merged.has(st.trip_id)),
        ...[...merged.values()].flat(),
      ],
      shapes: [...(gtfs.shapes ?? []), ...newShapes.values()],
    },
    joined: absorbedInto.size,
    byRoute,
  };
}
