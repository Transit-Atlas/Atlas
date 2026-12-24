/**
 * CIV-6762: which stop ids are one physical stop, so the drop guard counts stops and not ids. A feed that renumbers its
 * stops lists each one twice while its old and new timetables overlap (OC Transpo, 2026-12-21: 9,709 ids for about 5,400
 * stops, then 5,432), and some feeds give every stop a station record of its own (RTC: 3,893 of 7,906 ids).
 *
 * Two ids are one stop when:
 *   - one is the station record of the other, and of no other stop;
 *   - they share a stop code and a name within SAME_CODE_M (some feeds give every pole at a corner one code, with its own
 *     name: Champaign-Urbana MTD);
 *   - they share a name within SAME_NAME_M (opposite sides of a street often share a name, so this is much tighter).
 * Two stops of one station (its bays or platforms) stay apart. For counting only: nothing drawn or graded reads it.
 */
import { metresBetween, type LatLon } from '../shared/geoDistance.js';

const SAME_CODE_M = 50;
const SAME_NAME_M = 3;

interface StopRecord { id: string; name: string; code: string; parent: string; at: LatLon | null }
type Feature = { geometry?: { type?: string; coordinates?: unknown } | null; properties?: Record<string, unknown> | null };

const text = (value: unknown): string => (value == null ? '' : String(value).trim());
const point = (lat: unknown, lon: unknown): LatLon | null =>
  typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;

/** Every stop id the output names: its map points (code, station) and its stops index. */
function stopRecords(features: readonly Feature[], stopsIndex: Record<string, unknown>): Map<string, StopRecord> {
  const records = new Map<string, StopRecord>();
  for (const { geometry, properties: p } of features) {
    if (geometry?.type !== 'Point' || p?.stopId == null) continue;
    const [lon, lat] = Array.isArray(geometry.coordinates) ? geometry.coordinates : [];
    const id = String(p.stopId);
    records.set(id, { id, name: text(p.stopName).toLowerCase(), code: text(p.stopCode), parent: text(p.parentStation), at: point(lat, lon) });
  }
  for (const [id, entry] of Object.entries(stopsIndex)) {
    if (records.has(id)) continue;
    const stop = (entry ?? {}) as Record<string, unknown>;
    records.set(id, { id, name: text(stop.name).toLowerCase(), code: '', parent: '', at: point(stop.lat, stop.lon) });
  }
  return records;
}

/** The id each stop id is counted under: the same one for every id of one physical stop, its own id otherwise. */
export function stopPlaces(features: readonly Feature[], stopsIndex: Record<string, unknown>): (id: string) => string {
  const records = stopRecords(features, stopsIndex);
  const childrenOf = new Map<string, string[]>();
  for (const { id, parent } of records.values()) {
    if (records.has(parent) && parent !== id) childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), id]);
  }
  const place = new Map<string, string>();
  const join = (keyOf: (stop: StopRecord) => string, withinM: number) => {
    const kept = new Map<string, StopRecord[]>();
    for (const stop of records.values()) {
      const key = keyOf(stop);
      if (!key || !stop.at || childrenOf.has(stop.id) || place.has(stop.id)) continue;
      const near = kept.get(key) ?? [];
      const twin = near.find(k => metresBetween(k.at!, stop.at!) <= withinM && !(stop.parent && stop.parent === k.parent));
      if (twin) place.set(stop.id, twin.id);
      else kept.set(key, [...near, stop]);
    }
  };
  join(stop => (stop.code && stop.name ? `${stop.code}|${stop.name}` : ''), SAME_CODE_M);
  join(stop => stop.name, SAME_NAME_M);
  for (const [station, children] of childrenOf) if (children.length === 1) place.set(station, children[0]);
  return id => {
    let at = id;
    for (const seen = new Set<string>(); place.has(at) && !seen.has(at);) { seen.add(at); at = place.get(at)!; }
    return at;
  };
}
