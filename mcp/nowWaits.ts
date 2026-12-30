/**
 * CIV-7338 (Atlas-Internal#2310): which of the routes meeting a wait in a part of the day meet it at this minute, for routes_at_frequency asked about "now".
 * Three readings (Strategy, 2026-12-25). The rows' own hourly gaps (shared/gapNow.ts) and the gap at each direction's first stop come from
 * files the answer has already read. Where the two agree, each way, on whether the direction meets the wait, the first is given. Where they don't, or where no row has a wait and the direction's
 * trips still do, the times at the stop the part of the day's figure is read at decide, from the timetable's stop files: reading those for every route took 6 to 9 s more at the TTC.
 */
import { clockTime, timeRange } from '../shared/timeText';
import { busiestHeadsign, gapsNow, longerOfTwoGaps, rowsMissService, serviceEndsSoon } from '../shared/gapNow';
import { directionReadStop } from '../shared/measuringStop';
import { readingPassesHeadwayFilter } from '../shared/routeHeadwayFilter';
import { arrivalsAt, dayStartsByDirectionOf, departuresFrom, shardFor, type TimetableIndex } from '../shared/timetable';
import type { DayType } from '../shared/dayTypes';
import * as data from './atlasData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { cutList } from './listCut';
import { outToday, type NowService } from './todayService';
import { MAX_SHARD_READS } from './tripData';

type Agency = Parameters<typeof data.routeWithRows>[0];
type Route = Parameters<typeof data.routeWithRows>[2];
interface Reading { directionId: string; toward: string | null; gap: number | null; from: number; to: number; exact: boolean; times: { next: number | null; last: number | null; first: number | null } }

export interface NowWait { meets: boolean; now: string }

const vehicles = (mode: string) => (/bus|demand/i.test(mode) ? 'buses' : /ferry/i.test(mode) ? 'ferries' : /streetcar/i.test(mode) ? 'streetcars' : 'trains');
const one = (mode: string) => vehicles(mode).replace(/ies$/, 'y').replace(/(?<=bus)es$|s$/, '');
const toward = (r: Reading) => (r.toward ? ` toward ${r.toward}` : '');
const around = (times: readonly number[], minute: number) => ({ next: times.find(x => x > minute) ?? null, last: times.at(-1) ?? null, first: times[0] ?? null });

/** One bus still to come is no "every 30 min", however close the last two were (CTA 112, Sunday 10:25 PM; Strategy, 2026-12-25). */
const onlyOneLeft = (times: readonly number[], minute: number) => times.filter(x => x > minute).length === 1;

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
  const doubtful: Array<{ route: Route; rows: ReadonlyArray<Parameters<typeof directionReadStop>[0] & { directionId?: unknown }>; quick: Reading[]; starts: Reading[] }> = [];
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
    // One trip left to start is one bus still to come, though the row's own stop, further along, has a second one yet (Medicine Hat 10, Sunday 6:30 PM).
    const starts = quick.map((r): Reading => { const times = startsOf(r.directionId); return { ...r, gap: onlyOneLeft(times, minute) ? null : longerOfTwoGaps(times, minute) }; });
    const missed = quick.some((r, i) => rowsMissService(r.gap, starts[i].gap));
    // Service that ends around this hour is read from its times too, where that direction would keep the route in the list.
    const ending = quick.some(q => passes(q) && serviceEndsSoon(rows as never, q.directionId, minute));
    // Direction by direction: one way passing only on the rows' gaps and the other only at its first stop is no agreement.
    if (!byStart || (!missed && !ending && quick.every((r, i) => passes(r) === passes(starts[i])))) say(route, quick);
    else doubtful.push({ route, rows: rows as never, quick, starts });
  }
  if (!doubtful.length) return out;
  const parents = new Map((await data.stopsOf(a)).map(s => [s.id, s.parent ?? s.id]));
  const placeAt = (stop: string) => parents.get(stop) ?? stop;
  // One stop each way: its first row that names one.
  const stopOf = (rows: (typeof doubtful)[number]['rows'], directionId: string) => directionReadStop(rows.find(r => String(r.directionId) === directionId && directionReadStop(r) != null));
  // What stands where a stop's times can't be read: the longer of the two quick readings, never the shorter.
  const unread = (q: Reading, start: Reading): number | null => (rowsMissService(q.gap, start.gap) ? start.gap : q.gap == null || start.gap == null ? null : Math.max(q.gap, start.gap));
  // One answer can't read every stop file (the CTA's routes need 53), so the directions most likely to be kept wrongly are read first: those that pass on
  // one quick reading alone (the CTA's Purple Line at 6:30 PM, 74 min, was kept unread) or whose service is ending, then the others that pass, then the rest.
  const doubt = (rows: (typeof doubtful)[number]['rows'], q: Reading, start: Reading) => (!passes({ ...q, gap: unread(q, start) }) ? 0 : rowsMissService(q.gap, start.gap) || serviceEndsSoon(rows as never, q.directionId, minute) ? 2 : 1);
  const wanted = doubtful.flatMap(d => d.quick.map((q, i) => ({ stop: stopOf(d.rows, q.directionId), doubt: doubt(d.rows, q, d.starts[i]) }))).sort((x, y) => y.doubt - x.doubt);
  const shards = cutList([...new Set(wanted.flatMap(w => (w.stop == null ? [] : [shardFor(index!, placeAt(w.stop))])))], MAX_SHARD_READS).rows;
  const loaded = new Map(await Promise.all(shards.map(async n => [n, await store.timetableShard?.(a.slug, n).catch(() => null) ?? null] as const)));
  const visitsAt = (p: string) => loaded.get(shardFor(index!, p))?.[p];
  for (const { route, rows, quick, starts } of doubtful) {
    const ids = new Set(route.routeIds);
    const readings = quick.map((read, i): Reading => {
      // The times are every trip's in the direction, so they go by its busiest row's name, not the one row the quick reading came from.
      const q = { ...read, toward: busiestHeadsign(rows as never, read.directionId) ?? read.toward };
      const stop = stopOf(rows, q.directionId);
      const place = stop == null ? null : placeAt(stop);
      const leaving = place == null || !visitsAt(place) ? [] : departuresFrom(index!, visitsAt, [place], day, ids).filter(d => String(d.direction ?? q.directionId) === q.directionId).map(d => d.start);
      // A row read where its trips end (NJ Transit 137 at the Port Authority) has only arrivals there.
      const times = [...new Set(leaving.length || place == null || !visitsAt(place) ? leaving : arrivalsAt(index!, visitsAt, [place], day, ids).filter(d => d.direction == null || String(d.direction) === q.directionId).map(d => d.arrive))].sort((x, y) => x - y);
      if (times.length) return { ...q, gap: onlyOneLeft(times, minute) ? null : longerOfTwoGaps(times, minute), exact: true, times: around(times, minute) };
      return { ...q, gap: unread(q, starts[i]) };
    });
    say(route, readings);
  }
  return out;
}

type Listed = { route: string; longName: string | null; mode: string };

/**
 * The routes meeting the wait in the part of the day, split by whether they meet it at this minute. A route with no reading now keeps its place, its schedule being all there is.
 * A route with no trips today, though the day its figures are read from has them (CIV-7507), meets no wait now.
 */
export async function splitByNow<T extends Listed>(a: Agency, day: DayType, { minutes: minute, service }: Pick<NowService, 'minutes' | 'service'>, every: number, meeting: readonly T[]): Promise<{ now: Array<T & { rightNow?: string }>; notNow: Array<T & { rightNow: string }>; unread: string[] }> {
  const list = await data.routeList(a, day);
  const routeOf = new Map(meeting.map(m => [m, list.find(r => r.name === m.route && r.longName === m.longName)]));
  const waits = await nowWaits(a, day, minute, every, [...routeOf.values()].filter((r): r is Route => r != null));
  const now: Array<T & { rightNow?: string }> = [], notNow: Array<T & { rightNow: string }> = [];
  for (const m of meeting) {
    const route = routeOf.get(m), wait = route ? waits.get(route) : undefined;
    if (route && outToday(service, route.routeIds)) { notNow.push({ ...m, rightNow: MCP_ANSWER_NOTES.dateNoService('This route', 'trips', service.date) }); continue; }
    if (!wait) now.push(m);
    else (wait.meets ? now : notNow).push({ ...m, rightNow: wait.now });
  }
  return { now, notNow, unread: now.filter(m => m.rightNow == null).map(m => m.route) };
}
