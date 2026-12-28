/**
 * CIV-7521: whether a timetable file built today belongs beside the route file already live, in two steps.
 * 1. The feed is the one the live file was built from: a rebuild of it has the live file's destinations each day, the same stops in order
 *    and the same departures each hour. Today's code counts some buses differently (LeeTran: 18 of 113 rows), so that rebuild can be made
 *    with the code of the day the live file was written.
 * 2. The timetable has the times its own build's rows were read from: on every route, direction and day, a row's departures by hour are the
 *    timetable's at one of the row's stops, or where none are, every row's buses are among them. Hours can't see a few minutes' change:
 *    that takes a trip-by-trip comparison with the agency's own file.
 * Any difference is listed and that agency is refused.
 */
import { createHash } from 'node:crypto';
import { r2Get } from '../../pipeline/r2.js';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/rules/paths.js';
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
 * The routes' directions and days whose rows don't have the timetable's times (both ways are read apart: one a whole hour late still left
 * the other fitting). A row fits where its departures by hour are the timetable's at one of its stops, for all the direction's trips or for
 * one headsign's. A row with no stop list is read at every stop its trips serve. A row's count can hold some of a headsign's trips and not
 * others (LeeTran 140 to Edison Mall): it is `missed`, to be listed, and where no row of its direction fits, every row must have no more
 * buses in any hour than the timetable has at one of its stops. `unread`: rows with no hours to compare.
 */
export function timetableTimeProblems(built: RouteFile, timetable: Timetable): { problems: string[]; missed: string[]; read: number; unread: number } {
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
  const missed: string[] = [], fits = new Map<string, { exact: boolean; within: boolean }>();
  let read = 0, unread = 0;
  for (const { properties: p } of built.features) {
    if (p.routeId == null || p.day == null || p.stopId != null) continue;
    const want = byHour((p.departuresByHour ?? {}) as Record<string, number>);
    if (!want) { unread += 1; continue; }
    read += 1;
    const own = trips.get([p.routeId, directions ? p.directionId ?? 0 : '', p.day].join('|')) ?? [];
    const stops = Array.isArray(p.stopOrder) && p.stopOrder.length ? new Set((p.stopOrder as string[]).map(id => station.get(id) ?? id)) : null;
    const signs = [...new Set(own.map(t => t[1]))];
    const wanted = Object.entries((p.departuresByHour ?? {}) as Record<string, number>).filter(([, n]) => n > 0);
    let matches = false, within = false;
    for (const group of [own, ...signs.map(sign => own.filter(t => t[1] === sign))]) {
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
      for (const hours of at.values()) {
        matches ||= byHour(hours) === want;
        within ||= wanted.every(([hour, n]) => (hours[Number(hour)] ?? 0) >= n);
      }
    }
    if (!matches) missed.push([p.routeId, p.directionId ?? 0, p.day, p.headsign ?? ''].join(' | '));
    const group = [p.routeId, p.directionId ?? 0, p.day].join(' | '), so = fits.get(group);
    fits.set(group, { exact: matches || (so?.exact ?? false), within: within && (so?.within ?? true) });
  }
  const problems = [...fits].filter(([, fit]) => !fit.exact && !fit.within).map(([key]) => `the timetable's times don't give its rows' departures by hour: ${key}`);
  if (read === 0) problems.push('no row of its build says how many buses leave each hour, so the timetable\'s times can\'t be checked');
  return { problems, missed, read, unread };
}

/** Why the timetable can't go beside the live route file; empty when it matches. `built` is the route file from the timetable's own run, `then` the same feed's from the older code. */
export function timetableProblems(live: RouteFile, built: RouteFile, timetable: Timetable, then: RouteFile = built): string[] {
  const was = rowFacts(live), now = rowFacts(then), problems: string[] = [];
  if (was.size === 0) return ['the live route file has no rows to compare'];
  for (const [key, facts] of was) {
    const next = now.get(key);
    if (!next) problems.push(`only in the live file: ${key}`);
    else if (next.join() !== facts.join()) problems.push(`stops or hourly departures differ: ${key}`);
  }
  for (const key of now.keys()) if (!was.has(key)) problems.push(`only in the rebuild: ${key}`);
  const runs = new Set(timetable.trips.flatMap(([route, , days]) => Object.entries(DAY_BIT).filter(([, bit]) => days & bit).map(([day]) => `${timetable.routes[route][0]} | ${day}`)));
  const shown = new Set(live.features.flatMap(({ properties: p }) => (p.routeId != null && p.day != null && p.stopId == null ? [`${p.routeId} | ${p.day}`] : [])));
  for (const key of shown) if (!runs.has(key)) problems.push(`no trips in the timetable: ${key}`);
  return [...problems, ...timetableTimeProblems(built, timetable).problems];
}

/** The one key this writes for an agency. Slugs are checked, so nothing else can be reached. */
export function timetableKey(slug: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error(`Not an agency slug: ${JSON.stringify(slug)}`);
  return `atlas/${slug}-timetable.json`;
}

/**
 * A live file's text, or null only where there is no such file; anything else that goes wrong is thrown. From storage itself where
 * the storage keys are set: Cloudflare answers GitHub's machines 403 at the public address (CIV-7817).
 */
export async function readLive(key: string): Promise<string | null> {
  if (process.env.R2_ACCESS_KEY_ID) return r2Get(key);
  const res = await fetch(`${DEFAULT_R2_PUBLIC_URL}/${key}`, { cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${key}: ${res.status}`);
  return res.text();
}

const sha256 = (text: string | Buffer): string => createHash('sha256').update(text).digest('hex');

/** After a write: whether what is saved for the agency is its source file. */
export async function readBack(slug: string, source: Buffer): Promise<{ ok: boolean; line: string }> {
  const saved = await readLive(timetableKey(slug)), want = sha256(source);
  if (saved !== null && sha256(saved) === want) return { ok: true, line: `${slug}: the saved file is the source file.` };
  return { ok: false, line: `${slug}: the saved file is not the source file (${saved === null ? 'there is none' : `got ${sha256(saved).slice(0, 16)}`}, want ${want.slice(0, 16)}).` };
}
