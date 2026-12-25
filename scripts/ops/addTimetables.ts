/**
 * CIV-7521: whether a timetable file built today belongs beside the route file already live. The live file was built from the same feed by
 * older code, so the files can't match byte for byte. What the feed itself says must: the same destinations each day, the same stops in
 * order, and the same departures each hour. The timetable's own times are held to the live rows too: each row's departures by hour have
 * to be the timetable's at one of its stops. Any difference is listed and that agency is refused.
 */
import type { Timetable } from '../../shared/timetable.js';
import { DAY_BIT } from '../../shared/timetable.js';

export interface RouteFile { features: Array<{ properties: Record<string, unknown> }> }

/** One row for each destination of a route, direction and day type, with what the feed says of it. A destination drawn in pieces has several. */
function rowFacts(file: RouteFile): Map<string, string[]> {
  const rows = new Map<string, string[]>();
  for (const { properties: p } of file.features) {
    if (p.routeId == null || p.day == null || p.stopId != null) continue;
    const key = [p.routeId, p.directionId ?? 0, p.day, p.headsign ?? ''].join(' | ');
    const hours = Object.entries((p.departuresByHour ?? {}) as Record<string, number>).filter(([, n]) => n > 0).sort(([a], [b]) => Number(a) - Number(b));
    rows.set(key, [...(rows.get(key) ?? []), JSON.stringify({ stops: p.stopOrder ?? null, hours })].sort());
  }
  return rows;
}

type Trip = Timetable['trips'][number];
/** "7:1,8:2": departures in each hour that has any. */
const byHour = (hours: Record<string, number>): string => Object.entries(hours).filter(([, n]) => n > 0).map(([h, n]) => `${h}:${n}`).sort().join();
const minuteAt = (visits: readonly number[], at: number): number | null => visits[at * 3 + 1] ?? visits[at * 3 + 2] ?? null;

/**
 * The live rows whose departures by hour the timetable has at none of the row's stops, counting the row's route, direction and day, for all
 * its trips or for one headsign's. A row with no stop list is read at every stop its trips serve. `unread`: rows with no hours to compare.
 */
export function timetableTimeProblems(live: RouteFile, timetable: Timetable): { problems: string[]; read: number; unread: number } {
  const station = new Map<string, string>();
  for (const [stop, [trip, position]] of Object.entries(timetable.childStops ?? {})) {
    const place = timetable.trips[trip]?.[3][position * 3];
    if (place != null) station.set(stop, timetable.places[place]);
  }
  const directions = timetable.tripDirections, trips = new Map<string, Trip[]>();
  timetable.trips.forEach((trip, i) => {
    for (const [day, bit] of Object.entries(DAY_BIT)) if (trip[2] & bit) {
      const key = [timetable.routes[trip[0]][0], directions?.[i] ?? '', day].join('|');
      const list = trips.get(key);
      if (list) list.push(trip); else trips.set(key, [trip]);
    }
  });
  const problems: string[] = [];
  let read = 0, unread = 0;
  for (const { properties: p } of live.features) {
    if (p.routeId == null || p.day == null || p.stopId != null) continue;
    const want = byHour((p.departuresByHour ?? {}) as Record<string, number>);
    if (!want) { unread += 1; continue; }
    read += 1;
    const own = trips.get([p.routeId, directions ? p.directionId ?? 0 : '', p.day].join('|')) ?? [];
    const stops = Array.isArray(p.stopOrder) && p.stopOrder.length ? new Set((p.stopOrder as string[]).map(id => station.get(id) ?? id)) : null;
    const signs = [...new Set(own.map(t => t[1]))];
    const matches = [own, ...signs.map(sign => own.filter(t => t[1] === sign))].some(group => {
      const at = new Map<string, Record<string, number>>();
      const count = (stop: string, minute: number | null) => {
        if (minute == null) return;
        const hours = at.get(stop) ?? {}, hour = Math.floor(minute / 60);
        hours[hour] = (hours[hour] ?? 0) + 1;
        at.set(stop, hours);
      };
      for (const [, , , visits] of group) {
        const seen = new Set<string>(), last = visits.length / 3 - 1;
        for (let i = 0; i <= last; i++) {
          const place = timetable.places[visits[i * 3]];
          if (!seen.has(place) && (!stops || stops.has(place))) count(place, minuteAt(visits, i));
          seen.add(place);
        }
        if (last >= 0) { count('(first stop)', minuteAt(visits, 0)); count('(last stop)', minuteAt(visits, last)); }
      }
      return [...at.values()].some(hours => byHour(hours) === want);
    });
    if (!matches) problems.push(`the timetable's times don't give its departures by hour: ${[p.routeId, p.directionId ?? 0, p.day, p.headsign ?? ''].join(' | ')}`);
  }
  return { problems, read, unread };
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
  return [...problems, ...timetableTimeProblems(live, timetable).problems];
}

/** The one key this writes for an agency. Slugs are checked, so nothing else can be reached. */
export function timetableKey(slug: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error(`Not an agency slug: ${JSON.stringify(slug)}`);
  return `atlas/${slug}-timetable.json`;
}
