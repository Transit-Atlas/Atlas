/**
 * CIV-2939 (Ryan, 2026-11-25, "1": "save the whole-network vehicle count each minute for every recorded agency, TTC
 * included, and Fleet shows it as 'In service now'"; then a second Fleet row, "Not on a trip"). The cloud recorder counts
 * the vehicles in an agency's whole positions feed, before any route filter, and stores the two numbers in the snapshot
 * it already writes (LiveSnapshotV2.network): no separate file and no extra write. A vehicle is "on a trip" when its
 * position names a trip (trip_id or route_id); the TTC sends about 13% of its vehicles with none (Studio 2, 2026-11-25).
 * The atlas-live-read Worker serves the latest (/live/network-count).
 */
import type { LiveSnapshotV2 } from './liveContract';
import { latDegreesFor, withinMetres, type LatLon } from './geoDistance';
import { GARAGE_MIN_VEHICLES, GARAGE_RADIUS_M, GARAGE_STANDING_SPEED_MS, LIVE_STALE_PACES } from './rules/live';

/** The shortest step a count's age is read by, also for a caller that passes no pace: fast agencies (30 s) miss a reading now and then. */
export const LIVE_COUNT_STEP_SEC = 60;

type Position = { latitude?: number | null; longitude?: number | null; speed?: number | null };
type Positions = { entity?: readonly { vehicle?: { position?: Position | null; trip?: { tripId?: string | null; routeId?: string | null } | null } | null }[] | null };

/** Vehicles with a position in a decoded positions feed (gtfs-realtime-bindings toObject): on a trip, and not on one. */
export function networkVehicleCounts(positions: Positions, modeOf?: (routeId: string) => number | undefined): { onTrip: number; noTrip: number; atGarage: number; byMode?: Record<string, number> } {
  let onTrip = 0, noTrip = 0;
  // CIV-4421: on-trip vehicles by mode, read from the position's route_id; one whose route the map doesn't know counts in none.
  const byMode: Record<string, number> = {};
  const standing: { lat: number; lon: number }[] = [];
  for (const e of positions.entity ?? []) {
    const p = e.vehicle?.position;
    if (p == null) continue;
    if (e.vehicle!.trip?.tripId || e.vehicle!.trip?.routeId) {
      onTrip++;
      const mode = e.vehicle!.trip?.routeId ? modeOf?.(e.vehicle!.trip.routeId) : undefined;
      if (mode != null) byMode[mode] = (byMode[mode] ?? 0) + 1;
      continue;
    }
    noTrip++;
    if (typeof p.latitude === 'number' && typeof p.longitude === 'number' && !((p.speed ?? 0) >= GARAGE_STANDING_SPEED_MS)) standing.push({ lat: p.latitude, lon: p.longitude });
  }
  return { onTrip, noTrip, atGarage: atGarageCount(standing), ...(modeOf ? { byMode } : {}) };
}

/**
 * CIV-2990: how many standing vehicles with no trip are at a garage: at least GARAGE_MIN_VEHICLES of them, itself included,
 * within GARAGE_RADIUS_M (shared/rules/live.ts). Grid cells one radius wide, so each vehicle checks only its 3×3 block.
 */
export function atGarageCount(standing: readonly LatLon[]): number {
  // Grid cells about one radius wide (latDegreesFor), so each vehicle checks only its 3×3 block; the distance is metresBetween's.
  const cellDeg = latDegreesFor(GARAGE_RADIUS_M);
  const cellOf = (v: LatLon) => [Math.floor((v.lon * Math.cos((v.lat * Math.PI) / 180)) / cellDeg), Math.floor(v.lat / cellDeg)] as const;
  const grid = new Map<string, LatLon[]>();
  for (const v of standing) { const [x, y] = cellOf(v); const k = `${x},${y}`; (grid.get(k) ?? grid.set(k, []).get(k)!).push(v); }
  let count = 0;
  for (const v of standing) {
    const [x, y] = cellOf(v);
    let near = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const w of grid.get(`${x + dx},${y + dy}`) ?? []) if (withinMetres(v, w, GARAGE_RADIUS_M)) near++;
    }
    if (near >= GARAGE_MIN_VEHICLES) count++;
  }
  return count;
}

/** The /live/network-count answer from a snapshot, or null when it has no counts (written before they existed). */
export function networkCountAnswer(snap: LiveSnapshotV2 | null, nowSec: number): { agency: string; at: number; vehicles: number; noTrip: number; atGarage?: number; byMode?: Record<string, number>; ageSec: number } | null {
  if (!snap?.network) return null;
  return { agency: snap.agency, at: snap.capturedAt, vehicles: snap.network.onTrip, noTrip: snap.network.noTrip, ...(snap.network.atGarage != null ? { atGarage: snap.network.atGarage } : {}), ...(snap.network.byMode ? { byMode: snap.network.byMode } : {}), ageSec: Math.max(0, nowSec - snap.capturedAt) };
}

// CIV-3207: moved here from Studio's useNetworkInService.ts, so Fleet and the MCP's network_now read the count one way.
export interface NetworkCountBody { vehicles?: number; noTrip?: number; atGarage?: number; byMode?: Record<string, number>; ageSec?: number }

/** Fleet's two live figures: vehicles on a trip ("In service now") and, where the feed reports any, those with none. */
export interface NetworkCount { onTrip: number; noTrip: number | null; /** CIV-2990: of noTrip, those at a garage, where the count has it and any are. */ atGarage?: number; /** CIV-4421: on-trip vehicles by mode, where the recorder split them (a mode with none on the road is absent). */ byMode?: Partial<Record<number, number>> }

/**
 * The counts to show from the reader's answer: null when there is none or it is older than LIVE_STALE_PACES of the
 * agency's own pace (shared/rules/live.ts), never less than two one-minute steps. A slow agency (SF Muni, 90 s) keeps
 * its count for one missed slot; a fast one (30 s) keeps the two minutes: at 60 s, Burlington's and MiWay's counts went
 * blank in 10 of 58 readings (2026-12-15).
 * CIV-2939: noTrip is null (its row left out, never 0) where the feed reports no vehicle without a trip.
 */
export function networkCountFrom(body: NetworkCountBody | null, paceSec: number = LIVE_COUNT_STEP_SEC): NetworkCount | null {
  if (!body || typeof body.vehicles !== 'number' || (body.ageSec ?? Infinity) > LIVE_STALE_PACES * Math.max(LIVE_COUNT_STEP_SEC, paceSec)) return null;
  const noTrip = typeof body.noTrip === 'number' && body.noTrip > 0 ? body.noTrip : null;
  const atGarage = noTrip != null && typeof body.atGarage === 'number' && body.atGarage > 0 ? Math.min(body.atGarage, noTrip) : undefined;
  const byMode = body.byMode && typeof body.byMode === 'object' ? Object.fromEntries(Object.entries(body.byMode).filter(([, n]) => typeof n === 'number').map(([m, n]) => [Number(m), n])) : undefined;
  return { onTrip: body.vehicles, noTrip, ...(atGarage != null ? { atGarage } : {}), ...(byMode ? { byMode } : {}) };
}
