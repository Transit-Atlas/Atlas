import type { McpStop } from './mcpStore';

/**
 * CIV-6764 (Atlas-Internal#2024): some feeds give every stop a station record of its own (Lowell's "Middlesex Plaza": two
 * stops, each with a record of the same name), so the MCP said 4 stops share a name where 2 do. Of the stops a place
 * matched, a record is left out where its one stop is matched too: that stop stands for it. `all` is the agency's whole
 * list, so a station with several platforms is kept however few of them matched, and a record matched without its stop
 * (WMATA "Spring Hill", whose platform is named otherwise) is kept too.
 */
export function withoutOwnStationRecords<S extends Pick<McpStop, 'id' | 'parent'>>(matched: readonly S[], all: readonly Pick<McpStop, 'id' | 'parent'>[]): S[] {
  const ids = new Set(matched.map(s => s.id));
  const own = new Map<string, string | null>(); // a record's one stop; null where it has several
  for (const s of all) if (s.parent && s.parent !== s.id && ids.has(s.parent)) own.set(s.parent, own.has(s.parent) ? null : s.id);
  return matched.filter(s => { const stop = own.get(s.id); return !stop || !ids.has(stop); });
}
