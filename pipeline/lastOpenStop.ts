import type { GtfsData } from '../types/gtfs.js';

type StopTimeLike = Pick<NonNullable<GtfsData['stopTimes']>[number], 'trip_id' | 'stop_id' | 'stop_sequence' | 'pickup_type' | 'drop_off_type'>;

/** A stop closed to riders: no pickup and no drop-off (a layover or garage stop). */
export const isClosedStop = (st: Pick<StopTimeLike, 'pickup_type' | 'drop_off_type'>): boolean =>
  st.pickup_type?.trim() === '1' && st.drop_off_type?.trim() === '1';

/**
 * CIV-4022: each trip's last stop that riders can use, which names the trip when its headsign is blank. A trip is never
 * named after a closed last stop (e.g. LA Metro 40 "to Division 13 Layover", #2174). A trip whose stops are all closed
 * keeps its last stop. Only the name changes: the trip's first stop and departure time are read elsewhere, from every stop.
 * A stop counts as a layover only if it is closed on every trip that serves it: a terminal open on most trips but closed on
 * one (Spokane 11 Sunday's last trip to Arena Bay 2) keeps naming that trip, so it stays in its destination's group.
 */
export function lastOpenStopByTrip(stopTimes: readonly StopTimeLike[], skipClosed = false, stops: readonly StopNameLike[] = []): Map<string, string> {
  return lastStopsByTrip(stopTimes, skipClosed, stops).open;
}

type StopNameLike = { stop_id: string; stop_name?: string };

// CIV-4954: one layover-name test for the pipeline and the MCP (shared/layoverStop.ts).
export { isLayoverName } from '../shared/layoverStop.js';
import { isLayoverName } from '../shared/layoverStop.js';

/**
 * Stops that never name a trip or a row with the agency setting: closed to riders on every trip that serves them, or named
 * as a layover. Shared by trip names (last stops) and row starting names (CIV-4022: Ryan kept same-named rows apart but
 * dropped yard and closed-stop starting names, 2026-12-06).
 */
export function closedStopIds(stopTimes: readonly StopTimeLike[], stops: readonly StopNameLike[] = []): Set<string> {
  const openSomewhere = new Set<string>();
  for (const st of stopTimes) if (!isClosedStop(st)) openSomewhere.add(st.stop_id);
  const out = new Set(stops.filter(s => isLayoverName(s.stop_name)).map(s => s.stop_id));
  for (const st of stopTimes) if (!openSomewhere.has(st.stop_id)) out.add(st.stop_id);
  return out;
}

/**
 * Each trip's last stop riders can use (`open`, as lastOpenStopByTrip) and its last stop of all (`last`). A trip whose two
 * differ is one CIV-4022 renames when its headsign is blank. Agency-level (CIV-4202): only with `skipClosed` (the agency's
 * `lastOpenStopNames`, carried on GtfsData.skipClosedLastStops) is a closed stop, or one named as a layover, skipped;
 * otherwise `open` is `last`.
 */
export function lastStopsByTrip(stopTimes: readonly StopTimeLike[], skipClosed = false, stops: readonly StopNameLike[] = []): { open: Map<string, string>; last: Map<string, string> } {
  const closed = skipClosed ? closedStopIds(stopTimes, stops) : new Set<string>();
  const open = new Map<string, { seq: number; stop: string }>();
  const any = new Map<string, { seq: number; stop: string }>();
  for (const st of stopTimes) {
    const seq = parseInt(st.stop_sequence);
    if (Number.isNaN(seq)) continue;
    const a = any.get(st.trip_id);
    if (!a || seq > a.seq) any.set(st.trip_id, { seq, stop: st.stop_id });
    if (closed.has(st.stop_id)) continue;
    const o = open.get(st.trip_id);
    if (!o || seq > o.seq) open.set(st.trip_id, { seq, stop: st.stop_id });
  }
  const out = { open: new Map<string, string>(), last: new Map<string, string>() };
  for (const [trip, a] of any) {
    out.open.set(trip, (open.get(trip) ?? a).stop);
    out.last.set(trip, a.stop);
  }
  return out;
}
