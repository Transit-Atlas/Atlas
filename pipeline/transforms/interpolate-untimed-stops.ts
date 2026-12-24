import type { GtfsData, GtfsStopTime } from '../../types/gtfs.js';
import { stopTimesByTripId } from '../stopTimesByTripId.js';

/**
 * GTFS lets a feed leave arrival and departure times blank at stops that are not timepoints;
 * a consumer is expected to interpolate them. Amarillo City Transit's 2024 feed times only 41
 * of its 293 stops, so without this every untimed stop drops out of the stop index (#753).
 * Fills each blank stop between two timed stops of the same trip, by shape_dist_traveled when
 * the trip has it increasing throughout, otherwise evenly by stop order. Stops before the
 * first or after the last timed stop stay blank. Opt-in per agency (preprocess
 * "interpolate-untimed-stops").
 */
export function interpolateUntimedStops(gtfs: GtfsData, fillAt: (trip: string, index: number) => boolean = () => true): { gtfs: GtfsData; filled: number } {
  const byTrip = stopTimesByTripId(gtfs.stopTimes ?? []);
  const filledTimes = new Map<GtfsStopTime, string>();
  for (const [tripId, stops] of byTrip) {
    const sorted = [...stops].sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
    const dists = sorted.map(st => (st.shape_dist_traveled?.trim() ? Number(st.shape_dist_traveled) : NaN));
    const useDist = dists.every((d, i) => Number.isFinite(d) && (i === 0 || d >= dists[i - 1]));
    let prev = -1;
    for (let i = 0; i < sorted.length; i++) {
      const seconds = toSeconds(sorted[i].departure_time || sorted[i].arrival_time);
      if (seconds == null) continue;
      if (prev >= 0 && i - prev > 1) {
        const start = toSeconds(sorted[prev].departure_time || sorted[prev].arrival_time)!;
        const span = useDist ? dists[i] - dists[prev] : i - prev;
        for (let j = prev + 1; j < i; j++) {
          if (!fillAt(tripId, j)) continue;
          const share = span > 0 ? (useDist ? dists[j] - dists[prev] : j - prev) / span : 0;
          filledTimes.set(sorted[j], fromSeconds(Math.round(start + share * (seconds - start))));
        }
      }
      prev = i;
    }
  }
  if (filledTimes.size === 0) return { gtfs, filled: 0 };
  return {
    gtfs: {
      ...gtfs,
      stopTimes: gtfs.stopTimes.map(st => {
        const time = filledTimes.get(st);
        // CIV-6221: marked, so the published files can say which times Atlas worked out.
        return time ? { ...st, arrival_time: time, departure_time: time, atlasEstimated: true as const } : st;
      }),
    },
    filled: filledTimes.size,
  };
}

/**
 * CIV-6277: fills only the stops the feed times on some of a route's trips and leaves blank on others of the same stops in the same order.
 * Atlas read such a stop as a part of the route with fewer buses (Bangor A at stop 161052, timed on every other bus: "every 30-60 min" for
 * a bus every 30; GPTC R4: 5 stops timed on 6 of 13 buses). A stop no trip times stays blank. Opt-in per agency (preprocess
 * "fill-partly-timed-stops"), without the routes in `keepRoutes` (the agency's `keepBlankDirections`).
 */
export function fillPartlyTimedStops(gtfs: GtfsData, keepRoutes: readonly string[] = []): { gtfs: GtfsData; filled: number } {
  const routeOf = new Map(gtfs.trips.map(t => [t.trip_id, t.route_id]));
  const timed = new Map<string, Set<number>>(), pathOf = new Map<string, string>();
  for (const [tripId, stops] of stopTimesByTripId(gtfs.stopTimes ?? [])) {
    const sorted = [...stops].sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
    const path = [routeOf.get(tripId), ...sorted.map(st => st.stop_id)].join('|');
    pathOf.set(tripId, path);
    const at = timed.get(path) ?? new Set<number>();
    timed.set(path, at);
    sorted.forEach((st, i) => { if (toSeconds(st.departure_time || st.arrival_time) != null) at.add(i); });
  }
  return interpolateUntimedStops(gtfs, (tripId, i) => !keepRoutes.includes(routeOf.get(tripId) ?? '') && timed.get(pathOf.get(tripId)!)!.has(i));
}

function toSeconds(value: string | undefined): number | null {
  const match = value?.trim().match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] ?? 0) : null;
}

function fromSeconds(total: number): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}
