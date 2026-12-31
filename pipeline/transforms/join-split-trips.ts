import type { GtfsData } from '../../types/gtfs.js';
import { WEEKDAY_CALENDAR_FIELDS } from '../../shared/rules/days.js';
import { JOIN_SPLIT_MAX_GAP_MINUTES, splitTripChains } from '../../shared/splitTripChains.js';

/**
 * CIV-4682: a feed that publishes one bus run as two trips, split at a timing point (TTC's 63 Ossington is cut at
 * Ossington Station both ways: 1,070 halves on the 2026-12-21 feed), so Atlas read each half as its own pattern: the
 * 63's card rows and branches stopped at Ossington. The halves are joined back into one trip when the feed says plainly
 * that they are one run:
 * - the same block_id and service_id (the same vehicle on the same days),
 * - the same route and direction_id,
 * - the next trip in the block starts at the very stop the previous one ended at,
 * - within JOIN_SPLIT_MAX_GAP_MINUTES of its arrival there (the 63's are 0-3 minutes), or the longer wait the agency's
 *   settings name for that route at that stop (`joinSplitTripWaits`, CIV-7637),
 * - and the two share no stop but that one, and the first doesn't end where it began (so a loop's laps stay apart).
 * A frequency-based trip is never joined. The absorbed halves are recorded on the result (joinedSplitTripHeads, piece
 * trip_id to the first half's), so the trips lookup can still answer for a vehicle reporting a later half (CIV-3044).
 * The first half keeps its trip_id; the joined run takes its last half's headsign,
 * the place it ends (CIV-5205: Niagara 115's halves read "Morrison/Dorchester - Bus Terminal" then "Bus Terminal", so the
 * joined run kept the first half's name beside the Victoria/Queen-to-Terminal-only trips' "Bus Terminal" row; with one name
 * the direction is one row read on the whole route, weekday AM peak "every 30 from 7:22", where the first full run reaches
 * it; the old "every 30" came only from two short trips on a one-stop stretch); the shared stop becomes one stop time (the first half's
 * arrival and drop-off mark, the second half's departure and boarding mark: the TTC's 354 is marked "no boarding" where its
 * first half ends, though its second half takes people on there, CIV-7642); the second half's shape is appended to the first's.
 */

/** CIV-7637: one stop where these routes' buses wait longer than the usual limit in the middle of a trip the feed splits there. */
export interface JoinSplitTripWait {
  routes: string[];
  stopId: string;
  minutes: number;
  /** CIV-7642: 'first' keeps the first half's headsign, for a run whose second half's sign leaves out a place it serves (TTC 133). */
  headsign?: 'first';
  /** These routes are joined at this stop and nowhere else, not even within the usual limit (TTC 354: at its eastern loop only). */
  onlyHere?: true;
  /**
   * CIV-7642: these routes are joined on weekdays only; their weekend trips stay as the feed has them (TTC 133: on weekends the buses that
   * start at the stop would lose their line). A service that runs on any Saturday or Sunday in calendar.txt, or on no weekday, isn't joined.
   */
  weekdaysOnly?: true;
}

export interface JoinSplitTripsResult {
  gtfs: GtfsData;
  /** Second halves folded into the trip before them. */
  joined: number;
  /** route_id -> halves joined on it. */
  byRoute: Record<string, number>;
  /** Trips on a `joinSplitTripWaits` route left ending at its stop though the same bus goes on from there, by route_id. */
  leftAtStop: Record<string, number>;
}

type StopTime = GtfsData['stopTimes'][number];

const secondsOf = (time: string | undefined): number | null => {
  const m = /^(\d+):(\d\d):(\d\d)$/.exec((time ?? '').trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
};

export function joinSplitTrips(gtfs: GtfsData, routeIds?: ReadonlySet<string>, waits: readonly JoinSplitTripWait[] = []): JoinSplitTripsResult {
  const waitAt = (routeId: string, stopId: string) => waits.find(w => w.stopId === stopId && w.routes.includes(routeId));
  const joinedElsewhere = (routeId: string) => !waits.some(w => w.onlyHere && w.routes.includes(routeId));
  const weekdayServices = new Set((gtfs.calendar ?? []).filter(c => WEEKDAY_CALENDAR_FIELDS.some(d => c[d] === '1') && c.saturday !== '1' && c.sunday !== '1').map(c => c.service_id));
  const joinedThatDay = (t: GtfsData['trips'][number]) => weekdayServices.has(t.service_id) || !waits.some(w => w.weekdaysOnly && w.routes.includes(t.route_id));
  const frequencyTrips = new Set((gtfs.frequencies ?? []).map(f => f.trip_id));
  const candidates = new Map(gtfs.trips
    .filter(t => t.block_id && !frequencyTrips.has(t.trip_id) && (!routeIds || routeIds.has(t.route_id)) && joinedThatDay(t))
    .map(t => [t.trip_id, t]));
  if (!candidates.size) return { gtfs, joined: 0, byRoute: {}, leftAtStop: {} };

  const rows = new Map<string, StopTime[]>();
  for (const st of gtfs.stopTimes) {
    if (!candidates.has(st.trip_id)) continue;
    (rows.get(st.trip_id) ?? rows.set(st.trip_id, []).get(st.trip_id)!).push(st);
  }
  for (const list of rows.values()) list.sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));

  // Which trips are pieces of one run: the rule shared with Live's trip matching (shared/splitTripChains.ts, CIV-5412).
  const chains = splitTripChains([...candidates.values()], id => rows.get(id)?.map(r => ({
    stopId: r.stop_id, arr: secondsOf(r.arrival_time || r.departure_time), dep: secondsOf(r.departure_time || r.arrival_time),
  })), frequencyTrips, (routeId, stopId) => waitAt(routeId, stopId)?.minutes ?? (joinedElsewhere(routeId) ? JOIN_SPLIT_MAX_GAP_MINUTES : -1));

  const absorbedInto = new Map<string, string>();
  const merged = new Map<string, StopTime[]>();
  const shapeParts = new Map<string, string[]>();
  const joinedAtWait = new Set<string>();
  const lastHeadsign = new Map<string, string>();
  const byRoute: Record<string, number> = {};
  for (const [head, ids] of chains) {
    const h = candidates.get(head)!;
    for (const id of ids.slice(1)) {
      const t = candidates.get(id)!;
      const own = rows.get(id)!;
      const headRows = merged.get(head) ?? rows.get(head)!;
      const end = headRows[headRows.length - 1], start = own[0];
      const base = Number(end.stop_sequence);
      merged.set(head, [
        ...headRows.slice(0, -1),
        { ...end, departure_time: start.departure_time || end.departure_time, pickup_type: start.pickup_type },
        ...own.slice(1).map((st, i) => ({ ...st, trip_id: head, stop_sequence: String(base + i + 1) })),
      ]);
      absorbedInto.set(id, head);
      const wait = waitAt(t.route_id, start.stop_id);
      if (wait) joinedAtWait.add(head);
      if (wait?.headsign === 'first' && h.trip_headsign) lastHeadsign.set(head, lastHeadsign.get(head) ?? h.trip_headsign);
      else if (t.trip_headsign) lastHeadsign.set(head, t.trip_headsign); else lastHeadsign.delete(head);
      if (t.shape_id) shapeParts.set(head, [...(shapeParts.get(head) ?? (h.shape_id ? [h.shape_id] : [])), t.shape_id]);
      byRoute[t.route_id] = (byRoute[t.route_id] ?? 0) + 1;
    }
  }
  // A trip still ending at one of those stops though the very next trip of its block goes on from there the same way.
  const leftAtStop: Record<string, number> = {};
  if (waits.length) {
    const blocks = new Map<string, { t: GtfsData['trips'][number]; own: StopTime[]; leaves: number }[]>();
    for (const [id, t] of candidates) {
      const own = absorbedInto.has(id) ? undefined : merged.get(id) ?? rows.get(id), leaves = own?.length ? secondsOf(own[0].departure_time || own[0].arrival_time) : null;
      if (!own || leaves == null) continue;
      const key = [t.service_id, t.block_id].join('\u0000');
      (blocks.get(key) ?? blocks.set(key, []).get(key)!).push({ t, own, leaves });
    }
    for (const list of blocks.values()) {
      list.sort((a, b) => a.leaves - b.leaves);
      list.forEach(({ t, own }, i) => {
        const next = list[i + 1], stop = own[own.length - 1].stop_id;
        if (!next || !waitAt(t.route_id, stop) || next.own[0].stop_id !== stop || next.t.route_id !== t.route_id || (next.t.direction_id ?? '') !== (t.direction_id ?? '')) return;
        leftAtStop[t.route_id] = (leftAtStop[t.route_id] ?? 0) + 1;
      });
    }
  }
  if (!absorbedInto.size) return { gtfs, joined: 0, byRoute: {}, leftAtStop };

  // A joined trip's line is its halves' lines end to end, as one new shape (the halves' own shapes stay for other trips).
  const shapeById = new Map((gtfs.shapes ?? []).map(s => [s.id, s]));
  const newShapes = new Map<string, GtfsData['shapes'][number]>();
  const shapeOfTrip = new Map<string, string>();
  for (const [trip, parts] of shapeParts) {
    if (parts.length < 2 || !parts.every(p => shapeById.has(p))) continue;
    const id = parts.join('+');
    if (!newShapes.has(id)) newShapes.set(id, { id, points: parts.flatMap((p, i) => (i === 0 ? shapeById.get(p)!.points : shapeById.get(p)!.points.slice(1))), ...(joinedAtWait.has(trip) ? { joinedFrom: parts } : {}) });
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
      joinedSplitTripHeads: { ...(gtfs.joinedSplitTripHeads ?? {}), ...Object.fromEntries(absorbedInto) },
    },
    joined: absorbedInto.size,
    byRoute,
    leftAtStop,
  };
}
