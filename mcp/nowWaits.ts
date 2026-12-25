/**
 * CIV-7338 (Atlas-Internal#2310): which of the routes meeting a wait in a part of the day meet it at this minute, for routes_at_frequency asked about "now".
 * Three readings (Strategy, 2026-12-25). The rows' own hourly gaps (shared/gapNow.ts) and the gap at each direction's first stop come from
 * files the answer has already read. Where the two agree on whether the route meets the wait, the first is given. Where they don't, the times at the
 * stop the part of the day's figure is read at decide, from the timetable's stop files: reading those for every route took 6 to 9 s more at the TTC.
 */
import { clockTime, timeRange } from '../shared/timeText';
import { gapsNow, longerOfTwoGaps } from '../shared/gapNow';
import { rowReadStop } from '../shared/measuringStop';
import { readingPassesHeadwayFilter } from '../shared/routeHeadwayFilter';
import { arrivalsAt, dayStartsByDirectionOf, departuresFrom, shardFor, type TimetableIndex } from '../shared/timetable';
import type { DayType } from '../shared/dayTypes';
import * as data from './atlasData';
import { MAX_SHARD_READS } from './tripData';

type Agency = Parameters<typeof data.routeWithRows>[0];
type Route = Parameters<typeof data.routeWithRows>[2];
interface Reading { directionId: string; toward: string | null; gap: number | null; from: number; to: number; exact: boolean; times: { next: number | null; last: number | null; first: number | null } }

export interface NowWait { meets: boolean; now: string }

const vehicles = (mode: string) => (/bus|demand/i.test(mode) ? 'buses' : /ferry/i.test(mode) ? 'ferries' : /streetcar/i.test(mode) ? 'streetcars' : 'trains');
const one = (mode: string) => vehicles(mode).replace(/ies$/, 'y').replace(/(?<=bus)es$|s$/, '');
const toward = (r: Reading) => (r.toward ? ` toward ${r.toward}` : '');
const around = (times: readonly number[], minute: number) => ({ next: times.find(x => x > minute) ?? null, last: times.at(-1) ?? null, first: times[0] ?? null });

/** One direction in words: its wait now, or when its service starts or ended. */
function words(r: Reading, mode: string, minute: number): string {
  if (r.gap != null) return r.exact ? `${vehicles(mode)} ${Math.round(r.gap)} min apart at ${clockTime(minute)}${toward(r)}` : `longest wait ${Math.round(r.gap)} min${toward(r)}, from ${timeRange(r.from, r.to).replace('–', ' to ')}`;
  const { first, next, last } = r.times;
  if (last != null && last <= minute) return `last ${one(mode)}${toward(r)} left at ${clockTime(last)}`;
  if (first != null && first > minute) return `first ${one(mode)}${toward(r)} at ${clockTime(first)}`;
  if (last != null && (next == null || next === last)) return `one more ${one(mode)}${toward(r)}, at ${clockTime(last)}`;
  return next != null ? `next ${one(mode)}${toward(r)} at ${clockTime(next)}` : `no wait to give${toward(r)} at ${clockTime(minute)}`;
}

/** Each listed route's wait at this minute, by route name and long name; a route whose files hold no hourly gaps is left out, and keeps its part of the day's figure. */
export async function nowWaits(a: Agency, day: DayType, minute: number, every: number, routes: readonly Route[]): Promise<Map<Route, NowWait>> {
  const passes = (r: Reading) => r.gap != null && readingPassesHeadwayFilter({ wait: r.gap, breaks: 0 }, every);
  const store = data.currentStore();
  const index: TimetableIndex | null = (await store.timetableIndex?.(a.slug)) ?? null;
  const out = new Map<Route, NowWait>();
  const doubtful: Array<{ route: Route; rows: ReadonlyArray<Parameters<typeof rowReadStop>[0] & { directionId?: unknown }>; quick: Reading[]; starts: Reading[] }> = [];
  const say = (route: Route, readings: Reading[]) => {
    const met = readings.filter(passes);
    const rest = readings.filter(r => !met.includes(r));
    out.set(route, { meets: met.length > 0, now: [...met, ...rest].map(r => words(r, route.mode, minute)).join('; ') });
  };
  const read = await Promise.all(routes.map(async route => ({ route, rows: (await data.routeWithRows(a, day, route)).rows })));
  for (const { route, rows } of read) {
    if (!rows.some(r => (r as { maxGapByHour?: unknown }).maxGapByHour)) continue;
    const byStart = index ? dayStartsByDirectionOf(index, route.routeIds, day) : null;
    const startsOf = (dir: string) => [...new Set(byStart?.get(Number(dir)) ?? [])].sort((x, y) => x - y);
    const quick = gapsNow(rows as Parameters<typeof gapsNow>[0], minute).map((g): Reading => ({ directionId: String(g.directionId), toward: g.headsign, gap: g.gap, from: g.from, to: g.to, exact: false, times: { next: around(startsOf(String(g.directionId)), minute).next, last: g.last, first: g.first } }));
    const starts = quick.map((r): Reading => ({ ...r, gap: longerOfTwoGaps(startsOf(r.directionId), minute) }));
    if (!byStart || quick.some(passes) === starts.some(passes)) say(route, quick);
    else doubtful.push({ route, rows: rows as never, quick, starts });
  }
  if (!doubtful.length) return out;
  const parents = new Map((await data.stopsOf(a)).map(s => [s.id, s.parent ?? s.id]));
  const placeAt = (stop: string) => parents.get(stop) ?? stop;
  const shards = [...new Set(doubtful.flatMap(d => d.rows.map(rowReadStop)).filter((s): s is string => s != null).map(s => shardFor(index!, placeAt(s))))].slice(0, MAX_SHARD_READS);
  const loaded = new Map(await Promise.all(shards.map(async n => [n, await store.timetableShard?.(a.slug, n).catch(() => null) ?? null] as const)));
  const visitsAt = (p: string) => loaded.get(shardFor(index!, p))?.[p];
  for (const { route, rows, quick, starts } of doubtful) {
    const ids = new Set(route.routeIds);
    const readings = quick.map((q, i): Reading => {
      const stop = rowReadStop(rows.find(r => String(r.directionId) === q.directionId && rowReadStop(r) != null));
      const place = stop == null ? null : placeAt(stop);
      const leaving = place == null || !visitsAt(place) ? [] : departuresFrom(index!, visitsAt, [place], day, ids).filter(d => String(d.direction ?? q.directionId) === q.directionId).map(d => d.start);
      // A row read where its trips end (NJ Transit 137 at the Port Authority) has only arrivals there.
      const times = [...new Set(leaving.length || place == null || !visitsAt(place) ? leaving : arrivalsAt(index!, visitsAt, [place], day, ids).filter(d => d.direction == null || String(d.direction) === q.directionId).map(d => d.arrive))].sort((x, y) => x - y);
      if (times.length) return { ...q, gap: longerOfTwoGaps(times, minute), exact: true, times: around(times, minute) };
      // No times to read: the longer of the two quick readings, never the shorter.
      return { ...q, gap: q.gap == null || starts[i].gap == null ? null : Math.max(q.gap, starts[i].gap) };
    });
    say(route, readings);
  }
  return out;
}

type Listed = { route: string; longName: string; mode: string };

/** The routes meeting the wait in the part of the day, split by whether they meet it at this minute. A route with no reading now keeps its place, its schedule being all there is. */
export async function splitByNow<T extends Listed>(a: Agency, day: DayType, minute: number, every: number, meeting: readonly T[]): Promise<{ now: Array<T & { rightNow?: string }>; notNow: Array<T & { rightNow: string }>; unread: number }> {
  const list = await data.routeList(a, day);
  const routeOf = new Map(meeting.map(m => [m, list.find(r => r.name === m.route && r.longName === m.longName)]));
  const waits = await nowWaits(a, day, minute, every, [...routeOf.values()].filter((r): r is Route => r != null));
  const now: Array<T & { rightNow?: string }> = [], notNow: Array<T & { rightNow: string }> = [];
  for (const m of meeting) {
    const route = routeOf.get(m), wait = route ? waits.get(route) : undefined;
    if (!wait) now.push(m);
    else (wait.meets ? now : notNow).push({ ...m, rightNow: wait.now });
  }
  return { now, notNow, unread: now.filter(m => m.rightNow == null).length };
}
