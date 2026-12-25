import type { McpStop } from './mcpStore';
import { metresBetween } from './geoDistance';
import { SAME_STOP_MAX_APART_M } from './rules/limits';

/**
 * CIV-6763 (Atlas-Internal#2023): STL's feed holds the next timetable beside the one running, with new ids for every stop
 * and route, so the MCP said 8 stops share a name where 4 do, 4 of them with no routes. Of the stops a place matched, one
 * with no route Atlas draws is left out where a matched stop of the same name stands at the same spot with one. A stop
 * with no drawn route and no such twin is kept, so a place Atlas has no service for still answers. `drawn` holds the
 * ids of the routes Atlas draws.
 */
export function withoutUndrawnTwins<S extends Pick<McpStop, 'name' | 'lat' | 'lon' | 'routeIds'>>(matched: readonly S[], drawn: { has(routeId: string): boolean }): S[] {
  const served = matched.filter(s => s.routeIds.some(id => drawn.has(id)));
  if (!served.length || served.length === matched.length) return [...matched];
  const keep = new Set<S>(served);
  return matched.filter(s => keep.has(s) || !served.some(o => o.name === s.name && metresBetween(o, s) <= SAME_STOP_MAX_APART_M));
}
