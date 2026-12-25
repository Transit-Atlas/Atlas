/**
 * CIV-7521: whether a timetable file built today belongs beside the route file already live. The live file was built from the same feed by
 * older code, so the files can't match byte for byte. What the feed itself says must: the same destinations each day, the same stops in
 * order, and the same departures each hour. Any difference is listed and that agency is refused.
 */
import type { Timetable } from '../../shared/timetable.js';
import { DAY_BIT } from '../../shared/timetable.js';

export interface RouteFile { features: Array<{ properties: Record<string, unknown> }> }

/** One row for each destination of a route, direction and day type, with what the feed says of it. A destination drawn in pieces has several. */
function rowFacts(file: RouteFile): Map<string, string[]> {
  const rows = new Map<string, string[]>();
  for (const { properties: p } of file.features) {
    if (p.routeId == null || p.day == null || p.stopId != null || !Array.isArray(p.stopOrder)) continue;
    const key = [p.routeId, p.directionId ?? 0, p.day, p.headsign ?? ''].join(' | ');
    const hours = Object.entries((p.departuresByHour ?? {}) as Record<string, number>).filter(([, n]) => n > 0).sort(([a], [b]) => Number(a) - Number(b));
    rows.set(key, [...(rows.get(key) ?? []), JSON.stringify({ stops: p.stopOrder, hours })].sort());
  }
  return rows;
}

/** Why the timetable can't go beside the live route file; empty when it matches. `built` is the route file from the timetable's own run. */
export function timetableProblems(live: RouteFile, built: RouteFile, timetable: Timetable): string[] {
  const was = rowFacts(live), now = rowFacts(built), problems: string[] = [];
  if (was.size === 0) return ['the live route file has no rows to compare'];
  for (const [key, facts] of was) {
    const next = now.get(key);
    if (!next) problems.push(`only in the live file: ${key}`);
    else if (next.join() !== facts.join()) problems.push(`stops or hourly departures differ: ${key}`);
  }
  for (const key of now.keys()) if (!was.has(key)) problems.push(`only in the new build: ${key}`);
  const runs = new Set(timetable.trips.flatMap(([route, , days]) => Object.entries(DAY_BIT).filter(([, bit]) => days & bit).map(([day]) => `${timetable.routes[route][0]} | ${day}`)));
  const shown = new Set(live.features.flatMap(({ properties: p }) => (p.routeId != null && p.day != null && p.stopId == null ? [`${p.routeId} | ${p.day}`] : [])));
  for (const key of shown) if (!runs.has(key)) problems.push(`no trips in the timetable: ${key}`);
  return problems;
}

/** The one key this writes for an agency. Slugs are checked, so nothing else can be reached. */
export function timetableKey(slug: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error(`Not an agency slug: ${JSON.stringify(slug)}`);
  return `atlas/${slug}-timetable.json`;
}
