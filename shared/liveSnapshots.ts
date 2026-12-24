/**
 * CIV-4274 (refactor, CIV-3534): the Live card's rolling snapshots and the trip-direction pairing, moved out of liveCore.ts
 * unchanged. liveCore re-exports every name here, so callers keep importing from the core.
 */
import { LIVE_NOW_WINDOW_MIN } from './rules/live.js';

/** One archived snapshot: [vehicleId, tripId, lat, lon, reportedAt] per car on the route. */
export interface RecentSnapshot {
  capturedAt: number;
  v: [string, string, number, number, number][];
}

/** How long the Live card keeps the map's polled positions for "Right now" (the archive's window). */
export const RECENT_WINDOW_SEC = LIVE_NOW_WINDOW_MIN * 60;

/** One poll of the map's live vehicles as a snapshot; a car's report time is its own, else the poll's. */
export function positionsSnapshot(vehicles: readonly { id: string; tripId: string; lat: number; lon: number; tsEpoch: number | null }[], capturedAt: number): RecentSnapshot {
  return { capturedAt, v: vehicles.map(x => [x.id, x.tripId, x.lat, x.lon, x.tsEpoch ?? capturedAt]) };
}

/**
 * Add a poll to the rolling buffer. A poll with the same cars, places and report times as the last
 * one (the map rebuilds its vehicle list without a new poll) is not added; snapshots older than the
 * window are dropped.
 */
export function addSnapshot(buffer: readonly RecentSnapshot[], snap: RecentSnapshot, windowSec = RECENT_WINDOW_SEC): RecentSnapshot[] {
  const key = (s: RecentSnapshot) => s.v.map(c => c.join(',')).sort().join(';');
  const last = buffer[buffer.length - 1];
  if (last && key(last) === key(snap)) return buffer as RecentSnapshot[];
  return [...buffer.filter(s => snap.capturedAt - s.capturedAt <= windowSec), snap];
}

/** The analysis's direction for each trip its timetable lists. */
export function analysisTripDirections(tripDirections: Record<string, string[]> | undefined): Map<string, number> {
  const dirOf = new Map<string, number>();
  for (const [d, ids] of Object.entries(tripDirections ?? {})) for (const id of ids) dirOf.set(id, Number(d));
  return dirOf;
}

/**
 * Which of the analysis's directions each of the map's directions is (map direction → analysis direction).
 * The two timetables number directions differently (TTC: the map's 0 is east, the analysis's 0 is west), so
 * the pairing is learned from vehicles both know; a direction with no clear majority is left out.
 */
export function mapDirectionPairing(vehicles: readonly { tripId: string; directionId: number | null }[], dirOf: ReadonlyMap<string, number>): Map<number, number> {
  const votes = new Map<number, Map<number, number>>();
  for (const v of vehicles) {
    const d = dirOf.get(v.tripId);
    if (d == null || v.directionId == null) continue;
    const m = votes.get(v.directionId) ?? votes.set(v.directionId, new Map()).get(v.directionId)!;
    m.set(d, (m.get(d) ?? 0) + 1);
  }
  const pair = new Map<number, number>();
  for (const [mapDir, m] of votes) {
    const ranked = [...m.entries()].sort((a, b) => b[1] - a[1]);
    // Only a clear pairing: a tie means the map's directions don't line up with the analysis's.
    if (ranked.length === 1 || ranked[0][1] > ranked[1][1]) pair.set(mapDir, ranked[0][0]);
  }
  return pair;
}

/**
 * The analysis's direction for trips its timetable doesn't list, from the map's direction for each vehicle
 * (which comes from today's route shapes), through mapDirectionPairing.
 */
export function liveTripDirections(vehicles: readonly { tripId: string; directionId: number | null }[], tripDirections: Record<string, string[]> | undefined, dirOf: ReadonlyMap<string, number> = analysisTripDirections(tripDirections)): Map<number, Set<string>> {
  const pair = mapDirectionPairing(vehicles, dirOf);
  const out = new Map<number, Set<string>>();
  for (const v of vehicles) {
    if (dirOf.has(v.tripId) || v.directionId == null || !pair.has(v.directionId)) continue;
    const d = pair.get(v.directionId)!;
    (out.get(d) ?? out.set(d, new Set()).get(d)!).add(v.tripId);
  }
  return out;
}

/** One recorder snapshot as the core reads it (shared/liveNow.ts's NowSnapshot fits). */
export interface CoreSnapshot { capturedAt: number; vehicles: ReadonlyArray<{ id: string; r: string; tripId?: string | null; d?: number | null; lat: number; lon: number; t: number | null }> }

/**
 * The recorder's snapshots as the Live card keeps its polls ([vehicleId, tripId, lat, lon, reportedAt] per car), the
 * route's cars only. The card's recorded half hour (local-api/live-recent.ts) and route_now both build them here.
 */
export function recentFromSnapshots(snaps: readonly CoreSnapshot[], onRoute: (routeId: string) => boolean): RecentSnapshot[] {
  return snaps.map(s => ({
    capturedAt: s.capturedAt,
    v: s.vehicles.filter(v => onRoute(v.r)).map(v => [v.id, v.tripId ?? '', v.lat, v.lon, v.t ?? s.capturedAt] as [string, string, number, number, number]),
  }));
}
