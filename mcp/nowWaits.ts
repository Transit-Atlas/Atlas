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
import { arrivalsAt, DAY_BIT, dayStartsByDirectionOf, departuresFrom, shardFor, type TimetableIndex } from '../shared/timetable';
import { boardingsAt } from '../shared/boardableTrips';
import type { DayType } from '../shared/dayTypes';
import * as data from './atlasData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { cutList } from './listCut';
import { outToday, type NowService } from './todayService';
import { MAX_SHARD_READS } from './tripData';
import { isNightBreak, onWindowClock } from './windowEdges';
import { MINUTES_PER_DAY, PERIOD_MINUTES, periodKeyForHour } from '../shared/rules/periods';

type Agency = Parameters<typeof data.routeWithRows>[0];
type Route = Parameters<typeof data.routeWithRows>[2];
interface Reading { directionId: string; toward: string | null; gap: number | null; from: number; to: number; exact: boolean; /** The gap is the one at the direction's first stop, since the figure's own stop couldn't be read. */ atStart?: true; /** The stop's times can't say: see `readings`. */ unsure?: true; /** `times` are when its trips set off, and `toward` is where the one named goes. */ setOff?: true; times: { next: number | null; last: number | null; first: number | null } }

export interface NowWait { meets: boolean; now: string }

const vehicles = (mode: string) => (/bus|demand/i.test(mode) ? 'buses' : /ferry/i.test(mode) ? 'ferries' : /streetcar/i.test(mode) ? 'streetcars' : 'trains');
const one = (mode: string) => vehicles(mode).replace(/ies$/, 'y').replace(/(?<=bus)es$|s$/, '');
const toward = (r: Reading) => (r.toward ? ` toward ${r.toward}` : '');
const around = (times: readonly number[], minute: number) => ({ next: times.find(x => x > minute) ?? null, last: times.at(-1) ?? null, first: times[0] ?? null });

/**
 * A direction's times on the clock of the part of the day now is in, as its figure is read: from 11 PM a trip an agency writes as 3:30 is tonight's 27:30 too (every one of
 * the CTA's night trains). Only the run of service around this minute: the morning's first bus, past the night's break, is not the evening's next one.
 */
export function timesAround(times: readonly number[], minute: number): number[] {
  const { start, end } = PERIOD_MINUTES[periodKeyForHour(Math.floor(minute / 60) % 24)!];
  if (end <= MINUTES_PER_DAY) return [...new Set(times)].sort((a, b) => a - b);
  const all = onWindowClock(times, start, end), breaks = all.flatMap((t, i) => (i && isNightBreak(all[i - 1], t) ? [i] : []));
  const next = breaks.find(i => all[i] > minute) ?? all.length, begins = breaks.filter(i => all[i] <= minute).at(-1) ?? 0;
  // In the break itself, the nearer run: at 12:30 AM a night bus written 1:00 to 5:00 starts next, and didn't leave last at 5:00.
  return next < all.length && all[next - 1] <= minute && all[next] - minute < minute - all[next - 1] ? all.slice(next, breaks.find(i => i > next) ?? all.length) : all.slice(begins, next);
}

/** How long after its last start a direction may still have a bus on the road. */
const LONGEST_RUN_MIN = 120;

/** One bus still to come is no "every 30 min", however close the last two were (CTA 112, Sunday 10:25 PM; Strategy, 2026-12-25). */
const onlyOneLeft = (times: readonly number[], minute: number) => times.filter(x => x > minute).length === 1;

/** One direction in words: its wait now, or when its service starts or ended. */
function words(r: Reading, mode: string, minute: number): string {
  if (r.gap != null && r.atStart) return `${vehicles(mode)} ${Math.round(r.gap)} min apart at ${clockTime(minute)} at the first stop${toward(r)}`;
  if (r.gap != null) return r.exact ? `${vehicles(mode)} ${Math.round(r.gap)} min apart at ${clockTime(minute)}${toward(r)}` : `longest wait ${Math.round(r.gap)} min${toward(r)}, from ${timeRange(r.from, r.to).replace('–', ' to ')}`;
  const { first, next, last } = r.times;
  if (last != null && last <= minute) return `last ${one(mode)}${toward(r)} left at ${clockTime(last)}`;
  if (first != null && first > minute) return `first ${one(mode)}${toward(r)} at ${clockTime(first)}`;
  if (last != null && next === last) return `one more ${one(mode)}${toward(r)}, at ${clockTime(last)}`;
  // Nothing says how many come before it.
  if (last != null && next == null) return `last ${one(mode)}${toward(r)} at ${clockTime(last)}`;
  return next != null ? `next ${one(mode)}${toward(r)} at ${clockTime(next)}` : `no wait to give${toward(r)} at ${clockTime(minute)}`;
}

/**
 * Under half of the direction's trips call at the figure's stop, so its times aren't the direction's (CIV-7978): MBTA's SL3 can be boarded at Congress St @ World Trade
 * Center only twice a day toward South Station, after 1 AM, and "first bus toward South Station at 1:02 AM" stood for a bus every 10 min.
 */
export const fewCallThere = (calls: number, trips: number) => calls * 2 < trips;

/** Where the route's trips that set off at a minute go, that day and direction; null where they go to different places. */
function signReader(index: TimetableIndex, routeIds: readonly string[], day: DayType): (directionId: string, at: number | null) => string | null {
  const ids = new Set(routeIds), signs = new Map<string, Set<string>>();
  index.trips.forEach(([route, headsign, days, , start], trip) => {
    if (start == null || !(days & DAY_BIT[day]) || !ids.has(index.routes[route][0])) return;
    const key = `${index.tripDirections?.[trip]}|${start % MINUTES_PER_DAY}`;
    (signs.get(key) ?? signs.set(key, new Set()).get(key)!).add(index.headsigns[headsign]);
  });
  return (directionId, at) => { const found = at == null ? null : signs.get(`${directionId}|${at % MINUTES_PER_DAY}`); return found?.size === 1 ? [...found][0] || null : null; };
}

/** A direction with no wait to give, in the times its trips set off: the one named goes by its own destination, not the direction's busiest (Racine 30's 3:51 PM goes to Georgetown). */
function bySetOffs(r: Reading, starts: readonly number[], minute: number, signAt: ReturnType<typeof signReader>): Reading {
  const times = around(starts, minute);
  return { ...r, gap: null, times, setOff: true, toward: signAt(r.directionId, times.last != null && times.last <= minute ? times.last : times.next) };
}

/**
 * The reading, or the set-off times where the figure's stop says service is over or not begun and they show otherwise (CIV-7978): a trip still to set off, a later one
 * that left for the same place, or one that left hours before now. 9 of MBTA 4's 17 trips call at its stop, and "last bus left at 8:56 AM" stood at 11:23 AM for a route
 * with eight more from 3 PM. A later trip that went elsewhere (a last run to the garage's end) leaves "last bus toward" true, so it stays.
 */
function unlessSetOffsDiffer(r: Reading, starts: readonly number[], minute: number, reader: () => ReturnType<typeof signReader>): Reading {
  const { first, last } = r.times, setOff = around(starts, minute);
  if (r.gap != null || setOff.last == null || setOff.first == null) return r;
  const over = last != null && last <= minute && (setOff.next != null || (setOff.last > last && reader()(r.directionId, setOff.last) === r.toward));
  return over || (first != null && first > minute && setOff.first <= minute - LONGEST_RUN_MIN) ? bySetOffs(r, starts, minute, reader()) : r;
}

type NeededRow = Parameters<typeof gapsNow>[0][number] & Parameters<typeof directionReadStop>[0] & { directionId?: unknown };
/** What this answer reads of a row. A row's file is many times that, and the whole network's at once wouldn't fit in a Worker beside another question's. */
const needed = (row: object): NeededRow => {
  const r = row as NonNullable<NeededRow>;
  return { directionId: r.directionId, headsign: r.headsign, maxGapByHour: r.maxGapByHour, departuresByHour: r.departuresByHour, departureSpan: r.departureSpan, rowPeriodEdgeStop: directionReadStop(r) ?? undefined };
};

/** `fn` for each item, a few at a time, so no more than those files are held at once. */
const FILES_AT_ONCE = 12;
async function someAtOnce<T, R>(items: readonly T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(FILES_AT_ONCE, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } }));
  return out;
}

/** Each listed route's wait at this minute, by route name and long name; a route whose files hold no hourly gaps is left out, and keeps its part of the day's figure. */
export async function nowWaits(a: Agency, day: DayType, minute: number, every: number, routes: readonly Route[]): Promise<Map<Route, NowWait>> {
  const passes = (r: Reading) => r.gap != null && readingPassesHeadwayFilter({ wait: r.gap, breaks: 0 }, every);
  const store = data.currentStore();
  const index: TimetableIndex | null = (await store.timetableIndex?.(a.slug)) ?? null;
  const out = new Map<Route, NowWait>();
  // From 11 PM a row's own first and last can be the coming morning's (TTC 320's 5:41 to 6:18 AM row), so the trips' starts say when service ends.
  const night = PERIOD_MINUTES[periodKeyForHour(Math.floor(minute / 60) % 24)!].end > MINUTES_PER_DAY;
  const timesOf = (starts: readonly number[], g: { first: number | null; last: number | null }) => (night && starts.length ? around(starts, minute) : { next: around(starts, minute).next, last: g.last, first: g.first });
  const doubtful: Array<{ route: Route; rows: ReadonlyArray<Parameters<typeof directionReadStop>[0] & { directionId?: unknown }>; quick: Reading[]; starts: Reading[] }> = [];
  const say = (route: Route, readings: Reading[]) => {
    const met = readings.filter(passes);
    // Keeps the part of the day's figure, and is named as having no reading for now.
    if (!met.length && readings.some(r => r.unsure)) return;
    const rest = readings.filter(r => !met.includes(r) && !r.unsure);
    out.set(route, { meets: met.length > 0, now: [...met, ...rest].map(r => words(r, route.mode, minute)).join('; ') });
  };
  const read = await someAtOnce(routes, async route => ({ route, rows: ((await store.unkept?.routeRows(a.slug, day, route.key)) ?? (await data.routeWithRows(a, day, route)).rows).map(needed) }));
  for (const { route, rows } of read) {
    if (!rows.some(r => (r as { maxGapByHour?: unknown }).maxGapByHour)) continue;
    const byStart = index ? dayStartsByDirectionOf(index, route.routeIds, day) : null;
    const startsOf = (dir: string) => timesAround(byStart?.get(Number(dir)) ?? [], minute);
    const quick = gapsNow(rows as Parameters<typeof gapsNow>[0], minute).map((g): Reading => ({ directionId: String(g.directionId), toward: g.headsign, gap: g.gap, from: g.from, to: g.to, exact: false, times: timesOf(startsOf(String(g.directionId)), g) }))
      .map(r => (index ? unlessSetOffsDiffer(r, startsOf(r.directionId), minute, () => signReader(index, route.routeIds, day)) : r));
    // One trip left to start is one bus still to come, though the row's own stop, further along, has a second one yet (Medicine Hat 10, Sunday 6:30 PM).
    const starts = quick.map((r): Reading => { const times = startsOf(r.directionId); return { ...r, gap: onlyOneLeft(times, minute) ? null : longerOfTwoGaps(times, minute) }; });
    const missed = quick.some((r, i) => rowsMissService(r.gap, starts[i].gap));
    // Service that ends around this hour is read from its times too, where that direction would keep the route in the list.
    const ending = quick.some(q => passes(q) && serviceEndsSoon(rows as never, q.directionId, minute));
    // The first stop goes quiet while the last buses still pass the others (CTA Green Line, 1:20 AM), and a row can give a wait after they have gone (NJ Transit 27, 1:20 AM:
    // "longest wait 35 min", its last buses at 1:08 and 1:19). So once no wait is left at the first stop, the figure's own stop says when service ends, unless that was long ago.
    const maybeOut = quick.some((r, i) => starts[i].gap == null && startsOf(r.directionId).length > 0 && (r.gap != null || (r.times.last != null && r.times.last > minute - LONGEST_RUN_MIN)));
    // Direction by direction: one way passing only on the rows' gaps and the other only at its first stop is no agreement.
    if (!byStart || (!missed && !ending && !maybeOut && quick.every((r, i) => passes(r) === passes(starts[i])))) say(route, quick);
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
  // one quick reading alone or whose service is ending, then the others that pass, then the rest.
  const doubt = (rows: (typeof doubtful)[number]['rows'], q: Reading, start: Reading) => (!passes({ ...q, gap: unread(q, start) }) ? 0 : rowsMissService(q.gap, start.gap) || serviceEndsSoon(rows as never, q.directionId, minute) ? 2 : 1);
  const wanted = doubtful.flatMap(d => d.quick.map((q, i) => ({ stop: stopOf(d.rows, q.directionId), doubt: doubt(d.rows, q, d.starts[i]) }))).sort((x, y) => y.doubt - x.doubt);
  const shards = cutList([...new Set(wanted.flatMap(w => (w.stop == null ? [] : [shardFor(index!, placeAt(w.stop))])))], MAX_SHARD_READS).rows;
  // Only the stops asked about are kept from each file.
  const places = [...new Set(wanted.flatMap(w => (w.stop == null ? [] : [placeAt(w.stop)])))], visits = new Map<string, readonly number[]>();
  await someAtOnce(shards, async n => {
    const shard = await (store.unkept?.timetableShard(a.slug, n) ?? store.timetableShard?.(a.slug, n))?.catch(() => null);
    for (const p of places) if (shard?.[p] && shardFor(index!, p) === n) visits.set(p, shard[p]);
  });
  const visitsAt = (p: string) => visits.get(p);
  for (const { route, rows, quick, starts } of doubtful) {
    const ids = new Set(route.routeIds), trips = dayStartsByDirectionOf(index!, route.routeIds, day), signAt = signReader(index!, route.routeIds, day);
    const readings = quick.map((read, i): Reading => {
      // The times are every trip's in the direction, so they go by its busiest row's name, not the one row the quick reading came from.
      const busiest = busiestHeadsign(rows as never, read.directionId) ?? read.toward, q = read.setOff ? read : { ...read, toward: busiest };
      const stop = stopOf(rows, q.directionId);
      const place = stop == null ? null : placeAt(stop);
      const leaving = place == null || !visitsAt(place) ? [] : departuresFrom(index!, visitsAt, [place], day, ids).filter(d => String(d.direction ?? q.directionId) === q.directionId).map(d => d.start);
      // A row read where its trips end (NJ Transit 137 at the Port Authority) has only arrivals there.
      const seen = leaving.length || place == null || !visitsAt(place) ? leaving : arrivalsAt(index!, visitsAt, [place], day, ids).filter(d => d.direction == null || String(d.direction) === q.directionId).map(d => d.arrive);
      const times = timesAround(seen, minute);
      const allDay = trips?.get(Number(q.directionId)) ?? [], few = place != null && visitsAt(place) != null && fewCallThere(seen.length, allDay.length);
      const own = timesAround(allDay, minute);
      if (times.length && !few) {
        const readAt = (all: readonly number[]): Reading => ({ ...q, toward: busiest, gap: onlyOneLeft(all, minute) ? null : longerOfTwoGaps(all, minute), exact: true, times: around(all, minute) });
        const once = readAt(times);
        // A trip that calls here twice counts by its first call. CTA Purple Line trains go to the Loop and back past Howard as one trip: at 6:30 PM the ones coming back were missing, and
        // "74 min apart toward Linden" stood for trains every 10. Counting both calls mixes the two ways, so where only that would meet the wait, the times can't say.
        const calls = place == null ? [] : boardingsAt(index!, visitsAt(place), day, ids).filter(c => String(c.direction ?? q.directionId) === q.directionId).map(c => c.at);
        return !passes(once) && calls.length > leaving.length && passes(readAt(timesAround(calls, minute))) ? { ...once, unsure: true } : unlessSetOffsDiffer(once, own, minute, () => signAt);
      }
      const gap = unread(q, starts[i]);
      const atStart = gap != null && gap !== q.gap;
      if (few && (gap == null || (atStart && !passes({ ...q, gap })))) return bySetOffs(q, own, minute, signAt);
      return { ...q, ...(gap == null ? {} : { toward: busiest }), gap, ...(atStart ? { atStart: true as const } : {}) };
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
export async function splitByNow<T extends Listed>(a: Agency, day: DayType, { minutes: minute, service, day: today }: Pick<NowService, 'minutes' | 'service' | 'day'>, every: number, meeting: readonly T[]): Promise<{ now: Array<T & { rightNow?: string }>; notNow: Array<T & { rightNow: string }>; unread: string[] }> {
  const list = await data.routeList(a, day);
  const routeOf = new Map(meeting.map(m => [m, list.find(r => r.name === m.route && r.longName === m.longName)]));
  const waits = await nowWaits(a, day, minute, every, [...routeOf.values()].filter((r): r is Route => r != null));
  const now: Array<T & { rightNow?: string }> = [], notNow: Array<T & { rightNow: string }> = [];
  for (const m of meeting) {
    const route = routeOf.get(m), wait = route ? waits.get(route) : undefined;
    if (route && day === today && outToday(service, route.routeIds)) { notNow.push({ ...m, rightNow: MCP_ANSWER_NOTES.dateNoService('This route', 'trips', service.date) }); continue; }
    if (!wait) now.push(m);
    else (wait.meets ? now : notNow).push({ ...m, rightNow: wait.now });
  }
  return { now, notNow, unread: now.filter(m => m.rightNow == null).map(m => m.route) };
}
