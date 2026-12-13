/**
 * CIV-4854 (Ryan, 2026-12-09, picked 1: keep the 75% short-turn cut-off, "but should we fix those individual ones then"):
 * a route direction's shapes that are full-route versions though shorter than SHORT_TURN_LEN_RATIO of its longest shape
 * (another path between the same ends, the other way round a loop). Each is hand-checked against the feed and named in the
 * agency's config; shape selection then always reads it. A named shape the feed no longer has changes nothing.
 */
export interface FullRouteShapeRow {
  /** The route's short name (or `id:<route_id>` for a route with none). */
  routeShortName: string;
  directionId: number;
  /** The feed's shape ids of the full-route versions. */
  shapes: string[];
  issue?: string;
  /** What the hand check found (same ends, stops, trips). */
  reason?: string;
}

/** The named shapes per `route_id::direction_id`, as shape selection keys its route directions. */
export function fullRouteShapeKeys(
  routes: ReadonlyArray<{ route_id: string; route_short_name?: string }> | undefined,
  rows: readonly FullRouteShapeRow[] | undefined,
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  if (!rows?.length) return out;
  for (const r of routes ?? []) {
    const group = r.route_short_name?.trim() || `id:${r.route_id}`;
    for (const row of rows) {
      if (row.routeShortName !== group) continue;
      const key = `${r.route_id}::${row.directionId}`;
      const set = out.get(key) ?? new Set<string>();
      for (const sid of row.shapes) set.add(sid);
      out.set(key, set);
    }
  }
  return out;
}
