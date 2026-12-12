/**
 * CIV-4194 (Ryan picked "1 but double check the routes first", 2026-12-08): a feed that ships no shapes.txt keeps the
 * route lines of an older feed of the same agency, named in its config (`borrowedShapesArchive`, an atlas-archive key).
 * PATH's own feed (PANYNJ, to 2027-01-01) has no shapes.txt; its routes, stop ids and stop patterns match the older
 * nationalrtap copy's stop for stop (checked 2026-12-08, all 5,082 trips), so each trip takes the line of the older
 * trip with the same route and stops. A trip whose stops match no older trip has no line to take: it is left out, and
 * the run says how many, so a real route change shows up as a gate change instead of a made-up line.
 *
 * Only a feed with no shapes at all borrows: once the agency's feed carries its own lines again, they are used and the
 * run says the config entry can go.
 */
import type { GtfsData } from '../types/gtfs.js';

export interface BorrowedShapesResult {
  gtfs: GtfsData;
  /** Trips that took an older trip's line. */
  matched: number;
  /** Trips left out because no older trip has their route and stops. */
  droppedTrips: string[];
}

/** route_id plus the trip's stop ids in stop_sequence order. */
function tripPatterns(gtfs: GtfsData): Map<string, string> {
  const byTrip = new Map<string, Array<{ seq: number; stop: string }>>();
  for (const st of gtfs.stopTimes ?? []) {
    const list = byTrip.get(st.trip_id) ?? byTrip.set(st.trip_id, []).get(st.trip_id)!;
    list.push({ seq: Number(st.stop_sequence), stop: st.stop_id });
  }
  const routeOf = new Map((gtfs.trips ?? []).map(t => [t.trip_id, t.route_id]));
  const out = new Map<string, string>();
  for (const [trip, list] of byTrip) {
    list.sort((a, b) => a.seq - b.seq);
    out.set(trip, `${routeOf.get(trip) ?? ''}|${list.map(x => x.stop).join('>')}`);
  }
  return out;
}

export function borrowShapes(gtfs: GtfsData, from: GtfsData): BorrowedShapesResult {
  const fromShapes = new Set((from.shapes ?? []).map(s => s.id));
  // Each older pattern's line: the shape most of its trips use.
  const votes = new Map<string, Map<string, number>>();
  const fromPattern = tripPatterns(from);
  for (const t of from.trips ?? []) {
    if (!t.shape_id || !fromShapes.has(t.shape_id)) continue;
    const p = fromPattern.get(t.trip_id);
    if (!p) continue;
    const v = votes.get(p) ?? votes.set(p, new Map()).get(p)!;
    v.set(t.shape_id, (v.get(t.shape_id) ?? 0) + 1);
  }
  const lineOf = new Map([...votes].map(([p, v]) => [p, [...v].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]]));

  const pattern = tripPatterns(gtfs);
  const droppedTrips: string[] = [];
  const trips = (gtfs.trips ?? []).flatMap(t => {
    const shape = lineOf.get(pattern.get(t.trip_id) ?? '');
    if (!shape) { droppedTrips.push(t.trip_id); return []; }
    return [{ ...t, shape_id: shape }];
  });
  const dropped = new Set(droppedTrips);
  const used = new Set(trips.map(t => t.shape_id));
  return {
    gtfs: {
      ...gtfs,
      trips,
      stopTimes: dropped.size ? gtfs.stopTimes.filter(st => !dropped.has(st.trip_id)) : gtfs.stopTimes,
      frequencies: dropped.size ? (gtfs.frequencies ?? []).filter(f => !dropped.has(f.trip_id)) : gtfs.frequencies,
      shapes: (from.shapes ?? []).filter(s => used.has(s.id)),
    },
    matched: trips.length,
    droppedTrips,
  };
}

/**
 * The older feed's zip: an exact atlas-archive key (ending .zip), or a key prefix that names exactly one archived zip
 * (`gtfs/archive/path/20261114-`, its feed end date, when its content hash isn't known ahead).
 */
export async function readBorrowedArchive(
  key: string,
  get: (key: string) => Promise<Buffer | null>,
  list: (prefix: string) => Promise<string[]>,
): Promise<{ key: string; buf: Buffer }> {
  if (key.endsWith('.zip')) {
    const buf = await get(key);
    if (!buf) throw new Error(`borrowedShapesArchive ${key} is not in the archive (CIV-4194)`);
    return { key, buf };
  }
  const keys = (await list(key)).filter(k => k.endsWith('.zip'));
  if (keys.length !== 1) throw new Error(`borrowedShapesArchive ${key} names ${keys.length} archived zips (${keys.slice(0, 5).join(', ') || 'none'}); give one exact key (CIV-4194)`);
  const buf = await get(keys[0]);
  if (!buf) throw new Error(`borrowedShapesArchive ${keys[0]} could not be read (CIV-4194)`);
  return { key: keys[0], buf };
}
