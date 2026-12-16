import { agencyFileCache } from './agencyFileCache.js';
import { publishedJson } from './publishedFiles.js';
import { replacementBusBranch, resolveDisplayHeadsign } from '../shared/headsignDisplay.js';

/**
 * CIV-3044 (Ryan, 2026-11-26): a live vehicle's direction and destination come from the timetable by its trip id, from
 * the agency's published trips file (the pipeline's trip id → direction and headsign, after it fills missing directions).
 * Read once per agency and kept; a failed read is retried after a few minutes and gives an empty map.
 */
/** `e`: the trip's last stop id (#1877), where the trips file has it. */
export interface ScheduleTrip { d: number | null; h: string | null; e?: string }
export type ScheduleTrips = ReadonlyMap<string, ScheduleTrip>;

async function load(slug: string): Promise<Map<string, ScheduleTrip>> {
  const data = await publishedJson<Record<string, { d?: unknown; h?: unknown; e?: unknown } | undefined>>(slug, '-trips');
  const trips = new Map<string, ScheduleTrip>();
  for (const [id, t] of Object.entries(data)) {
    if (!t) continue;
    const d = Number(t.d);
    trips.set(id, { d: t.d == null || !Number.isFinite(d) ? null : d, h: typeof t.h === 'string' && t.h.trim() ? t.h : null, ...(typeof t.e === 'string' && t.e ? { e: t.e } : {}) });
  }
  return trips;
}

export const scheduleTrips: (slug: string, now?: number) => Promise<Map<string, ScheduleTrip>> = agencyFileCache(load, () => new Map<string, ScheduleTrip>());

/**
 * The direction and destination Live gives a vehicle (CIV-3044, Ryan's pick): the timetable's, found by the vehicle's
 * trip id, first. When the trip id isn't in the timetable, neither the feed's direction nor its headsign is used: both
 * are left empty, so the map's backup (which way the vehicle moves along the route's shapes, inferLiveDirection) places
 * it, and a vehicle that can't be placed stays ungrouped ("Direction unclear"). The destination is cleaned the way the
 * map's shapes name theirs (resolveDisplayHeadsign), so a vehicle joins its shape's group.
 *
 * Without a timetable for the agency (the file failed to load, or is empty) the feed's own values are kept, as before.
 */
export function scheduledDirection(
  rec: { tripId: string; d: number | null; hs: string | null },
  schedule: ScheduleTrips | null | undefined,
  route: { shortName: string; displayName: string },
): { directionId: number | null; headsign: string | null; replacementBus?: string } {
  // Cleaning a replacement bus headsign ("506B Carlton Replacement Bus towards Spadina") keeps only the destination,
  // so its branch is read from the raw words here (replacementBusBranch) before they are cleaned away.
  if (!schedule?.size) {
    const branch = replacementBusBranch(rec.hs, route.shortName);
    return { directionId: rec.d, headsign: rec.hs, ...(branch != null ? { replacementBus: branch } : {}) };
  }
  const trip = rec.tripId ? schedule.get(rec.tripId) : undefined;
  if (!trip) return { directionId: null, headsign: null };
  const branch = replacementBusBranch(trip.h, route.shortName);
  return { directionId: trip.d, headsign: resolveDisplayHeadsign(trip.h, route.shortName, route.displayName || null), ...(branch != null ? { replacementBus: branch } : {}) };
}
