/**
 * CIV-6459 (Refactor everything, CIV-4858/CIV-5609): two stages moved unchanged out of processGtfsBuffer.
 */
import type { GtfsData } from '../types/gtfs.js';
import type { GeoJsonFeature } from './geojson-types.js';
import { computeTripStartFirst, computeTripStartLast } from './headway-utils.js';
import { buildStopsMeta } from './stopsMeta.js';

/**
 * The clickable stops' metadata and each stop's direction, and the child→parent map for the GTFS parent_station
 * hierarchy (AI-117). Some agencies (e.g. OC Transpo) reference only child platform IDs in stop_times; parent station IDs
 * are never referenced directly. Child routes and departures are propagated up to the parent so parent stations appear on
 * the map with correct badges.
 */
export function stopStationIndex(gtfs: GtfsData, onStatus?: (msg: string) => void): {
  stopsMeta: ReturnType<typeof buildStopsMeta>;
  stopDirections: Map<string, string>;
  childToParent: Map<string, string>;
} {
  onStatus?.('Deriving per-stop metadata (routes, direction)...');
  const stopsMeta = buildStopsMeta(gtfs);
  const stopDirections = new Map<string, string>();
  for (const s of stopsMeta.stops) {
    if (s.direction) stopDirections.set(s.id, s.direction);
  }
  const childToParent = new Map<string, string>();
  for (const stop of gtfs.stops ?? []) {
    if (stop.parent_station) childToParent.set(stop.stop_id, stop.parent_station);
  }
  return { stopsMeta, stopDirections, childToParent };
}

/**
 * CIV-2229: every row of a route direction's day carries that slot's first boarding (none when a trip leaves before the
 * day window, as the hours bar reads it). #1791: and its last boarding where trips start, over the same trips.
 */
export function applySlotTripStartEdges(
  slots: ReadonlyMap<GeoJsonFeature, { shortName: string; dirId: string; day: string }>,
  tripStartsByGroup: ReadonlyMap<string, Parameters<typeof computeTripStartFirst>[0]>,
  lastStartsByGroup: ReadonlyMap<string, Parameters<typeof computeTripStartLast>[0]>,
): void {
  for (const [feature, slot] of slots) {
    const starts = tripStartsByGroup.get(`${slot.shortName}::${slot.dirId}::${slot.day}`);
    if (!starts?.length) continue;
    const first = computeTripStartFirst(starts);
    feature.properties.tripStartFirst = first ?? null;
    const lastStarts = lastStartsByGroup.get(`${slot.shortName}::${slot.dirId}::${slot.day}`) ?? starts;
    feature.properties.tripStartLast = computeTripStartLast(lastStarts) ?? null;
  }
}
