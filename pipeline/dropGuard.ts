/**
 * The output-drop guard (CIV-5611: split out of archiveSelection.ts, unchanged): the counts a rebuild's output is compared
 * on against the live data, and the refusal when too much is lost.
 */
import { stopPlaces } from './stopPlaces.js';

/** Share of live stops, lines or departures a reprocess may lose before it is refused. */
export const MAX_DROP_FRACTION = 0.2;

export interface ArtifactCounts {
  /** Physical stops in the stops index: two ids of one stop count once (stopPlaces, CIV-6762). */
  stops: number;
  stopPoints: number;
  /** Distinct route ids on the route lines. Not a drop measure: a feed that pairs or splits ids changes it with no service lost (CIV-3961). */
  routes: number;
  /** Distinct lines a rider sees (lineKeyOf, CIV-3961). */
  lines?: number;
  /** Per day type, the distinct physical stops the route lines serve (their stopOrder) (CIV-3961, CIV-6762). */
  stopsServed?: Record<string, number>;
  /** Per day type, the departures: the sum of the route lines' whole-day trip counts (CIV-3961). */
  departures?: Record<string, number>;
}

/**
 * CIV-3961: the line a route feature belongs to, as riders see it: its short name, or its id where it has none. Every
 * per-route gate check keys by this, so a feed that pairs or splits its route ids (STL's per-direction ids, #2094) is
 * still compared line by line.
 */
export function lineKeyOf(p: Record<string, unknown>): string {
  const shortName = typeof p.routeShortName === 'string' ? p.routeShortName.trim() : '';
  return shortName || String(p.routeId);
}

/**
 * The counts the drop guard compares: stops, lines, and each day type's stops served and departures, never raw route ids
 * (CIV-3961). Stop points (one per stop per route id) halve too when a feed pairs its ids, so they decide only where the
 * live data has no stops index to count.
 */
export const DROP_FIELDS = ['stops', 'lines'] as const;
export const DROP_DAY_FIELDS = ['stopsServed', 'departures'] as const;

/** Count the stops of stops.json (each physical stop once), stop Point features, route ids, lines, and each day's stops served and departures. */
export function countArtifacts(geojson: string, stopsJson: string | null): ArtifactCounts {
  const features = (JSON.parse(geojson) as { features?: Array<{ geometry?: { type?: string; coordinates?: unknown } | null; properties?: Record<string, unknown> | null }> }).features ?? [];
  const stopsIndex = stopsJson ? JSON.parse(stopsJson) as Record<string, unknown> : {};
  const placeOf = stopPlaces(features, stopsIndex);
  const routes = new Set<string>();
  const lines = new Set<string>();
  const departures: Record<string, number> = {};
  const served = new Map<string, Set<string>>();
  let stopPoints = 0;
  for (const feature of features) {
    const type = feature.geometry?.type;
    if (type === 'Point') stopPoints++;
    else if ((type === 'LineString' || type === 'MultiLineString') && feature.properties?.routeId != null) {
      const p = feature.properties;
      routes.add(String(p.routeId));
      lines.add(lineKeyOf(p));
      if (typeof p.day !== 'string') continue;
      if (typeof p.departuresInDay === 'number') departures[p.day] = (departures[p.day] ?? 0) + p.departuresInDay;
      if (Array.isArray(p.stopOrder)) {
        const set = served.get(p.day) ?? served.set(p.day, new Set()).get(p.day)!;
        for (const stop of p.stopOrder) set.add(placeOf(String(stop)));
      }
    }
  }
  const stops = new Set(Object.keys(stopsIndex).map(placeOf)).size;
  const stopsServed = Object.fromEntries([...served].map(([day, set]) => [day, set.size]));
  return { stops, stopPoints, routes: routes.size, lines: lines.size, stopsServed, departures };
}

/**
 * Refuse output that loses more than MAX_DROP_FRACTION of the live stops, lines, or any day type's stops served or
 * departures (stop points only without a stops index). A live count of 0 (or one an older summary lacks) has nothing to
 * protect. Route ids are not compared: a feed that pairs its per-direction ids (STL, #2094) loses no service (CIV-3961);
 * routeIdDropNote reports that as a note.
 */
export function outputDropRefusal(live: ArtifactCounts, next: ArtifactCounts, maxDrop = MAX_DROP_FRACTION): string | null {
  const dropped = (before: number | undefined, after: number | undefined) => (before ?? 0) > 0 && after != null && after < before! * (1 - maxDrop);
  const fields: Array<'stops' | 'lines' | 'stopPoints'> = live.stops > 0 ? [...DROP_FIELDS] : [...DROP_FIELDS, 'stopPoints'];
  const drops = fields.filter(field => dropped(live[field], next[field])).map(field => `${field} ${live[field]} -> ${next[field]}`);
  for (const field of DROP_DAY_FIELDS) {
    const before = live[field], after = next[field];
    if (!before || !after) continue;
    for (const day of Object.keys(before).sort()) {
      if (dropped(before[day], after[day] ?? 0)) drops.push(`${day} ${field} ${before[day]} -> ${after[day] ?? 0}`);
    }
  }
  return drops.length ? `output would drop sharply against live data (${drops.join(', ')})` : null;
}

/** CIV-3961: route ids falling by more than MAX_DROP_FRACTION, as a note only (ids can pair with no service lost), or null. */
export function routeIdDropNote(live: ArtifactCounts, next: ArtifactCounts, maxDrop = MAX_DROP_FRACTION): string | null {
  return live.routes > 0 && next.routes < live.routes * (1 - maxDrop)
    ? `route ids ${live.routes} -> ${next.routes}, but lines, stops and departures hold (lines ${live.lines ?? '?'} -> ${next.lines ?? '?'})`
    : null;
}

/**
 * The drop guard shared by reprocess and refresh: refuse output that would
 * replace live data with a sharply smaller result unless --allow-drop was
 * passed after review. `allowMissingLive` decides what happens when there is
 * no live artifact to compare against: reprocess refuses (it only rebuilds
 * agencies that are already live), refresh allows it (first publish of a new
 * agency, or rebuilding a missing artifact).
 */
export function dropGuardRefusal(
  live: ArtifactCounts | null,
  next: ArtifactCounts,
  options: { allowDrop: boolean; allowMissingLive: boolean },
): string | null {
  if (options.allowDrop) return null;
  if (!live) {
    return options.allowMissingLive
      ? null
      : 'live artifacts could not be read, so the output cannot be checked for a drop (pass --allow-drop after review)';
  }
  const refusal = outputDropRefusal(live, next);
  return refusal ? `${refusal} (pass --allow-drop after review)` : null;
}
