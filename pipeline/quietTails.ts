import type { DirectionStretches, Stretch } from './tripSets.js';

/**
 * CIV-4083 (#2040, Ryan 2026-12-05 picked option 1, "Fix it for King County Metro only"): a side stretch an agency
 * names that never counts for its route's figure, whatever its steadiness (an exception to settled rule 3, the
 * side-stretch rule). KCM 7 toward Rainier Beach: the Prentice St stretch runs every 30 midday while the main
 * stretch runs every 10, and the slower branch set the route's midday to 30. The stretch keeps its own row and
 * reading; only its vote on the direction's figure goes. Agency-only (config/agencies/{slug}.json quietTails).
 */
export interface QuietTailRow {
  /** The route's group key as the stretches name it (routeShortName, or `id:<route_id>` for a route with none). */
  routeShortName: string;
  /** A stop on the side stretch and on no other piece of the direction (KCM 7: S Prentice St & 64th Ave S). */
  stopId: string;
  /** Why, with what the card showed (shown in review, not on the map). */
  reason: string;
}

/** The direction with the named tails marked quiet (the night version too); unchanged when no row names it. */
export function withQuietTails(d: DirectionStretches, route: string, rows: readonly QuietTailRow[] | undefined): DirectionStretches {
  const stops = new Set((rows ?? []).filter(r => r.routeShortName === route).map(r => r.stopId));
  if (stops.size === 0) return d;
  const mark = (tails: readonly Stretch[]): readonly Stretch[] =>
    tails.map(t => (t.stops.some(s => stops.has(s)) ? { ...t, quiet: true as const } : t));
  return { ...d, tails: mark(d.tails), ...(d.night ? { night: { ...d.night, tails: mark(d.night.tails) } } : {}) };
}
