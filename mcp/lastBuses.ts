/**
 * CIV-7530 (Strategy, 2026-12-25): a schedule line ends at the last bus people can board at the stop it is read at. The rows' last time there can be
 * a last trip's arrival (Calgary 9, 1:43 AM), and other buses can leave later from stops further along (AC Transit 86: 10:44 PM, then three from 10:57 PM).
 */
import { MINUTES_PER_DAY, PERIOD_KEYS, PERIOD_MINUTES, PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN } from '../shared/rules/periods';
import { DAY_BIT, firstOpenCall, shardFor, tripsOfRoutes, type TimetableIndex } from '../shared/timetable';
import { noPickupOf } from '../shared/timetablePairs';
import { boardableTripsOf, boardingsAt, dropsOffOnly, firstCallsAt } from '../shared/boardableTrips';
import type { DayType } from '../shared/dayTypes';
import { vehiclesWordForLabels } from '../shared/modeVehicles';
import * as data from './atlasData';
import { nightStartsAfter } from '../shared/nightStarts';
import { dayAfter, towardsOfDeparture } from './tripData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { lastsOfDirections, readStopsOfDirections, type LastBuses } from './atlasData/cardLines';
import { leavingFor, sameMinute, type Leaving } from './atlasData/departureTimes';

/** A time on the clock of a last that may be past midnight: some files write 1:43 AM as 25:43, others as 1:43. */
const onClockOf = (last: number, t: number) => (last >= MINUTES_PER_DAY && t + MINUTES_PER_DAY <= last ? t + MINUTES_PER_DAY : t);

/** Up to when an early time in a file can still be the night before's, in minutes. */
const MORNING = PERIOD_MINUTES.overnight.end - MINUTES_PER_DAY + PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN;

/**
 * The buses after a time of the service day, each with when it leaves: some files write the rest of the night as the next morning's early times (TTC 352 to
 * Sunnybrook: 28:25, then 4:44 and 4:55; the Staten Island Ferry: 23:30, then 0:00), so those follow the same night while no wait is over 90 minutes.
 * `allNight` where they go on past 6 AM, so none of them is a last one.
 */
function busesAfter<T extends { start: number }>(buses: readonly T[], after: number): { buses: Array<T & { at: number }>; allNight: boolean } {
  const same = buses.filter(b => b.start > after).map(b => ({ ...b, at: b.start }));
  let end = Math.max(after, ...same.map(b => b.at));
  const next = buses.filter(b => b.start <= after && b.start < MORNING && b.start + MINUTES_PER_DAY > after).map(b => ({ ...b, at: b.start + MINUTES_PER_DAY })).sort((a, b) => a.at - b.at);
  const following = next.filter(b => { if (b.at - end > PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN) return false; end = Math.max(end, b.at); return true; });
  return { buses: [...same, ...following], allNight: end >= PERIOD_MINUTES.overnight.end };
}

/** The minutes people can board some bus of each route and direction, anywhere on it, on each day: read once for an agency's lists. */
const boardedMinutes = new WeakMap<TimetableIndex, Map<DayType, Promise<Map<string, Set<number>>>>>();
function minutesBoarded(index: TimetableIndex, slug: string, day: DayType): Promise<Map<string, Set<number>>> {
  const days = boardedMinutes.get(index) ?? boardedMinutes.set(index, new Map()).get(index)!, store = data.currentStore();
  if (!days.has(day)) days.set(day, (async () => {
    const out = new Map<string, Set<number>>(), every = new Set(index.routes.map(([id]) => id));
    for (let n = 0; n < index.shards; n++) for (const visits of Object.values((await store.timetableShard?.(slug, n)) ?? {})) for (const c of boardingsAt(index, visits, day, every)) {
      const key = `${index.trips[c.trip][0]}|${c.direction}`;
      const own = out.get(key) ?? out.set(key, new Set()).get(key)!;
      // The TTC's times carry seconds, and a line gives them rounded or cut.
      for (const at of [Math.floor(c.at), Math.round(c.at)]) own.add(at % MINUTES_PER_DAY);
    }
    return out;
  })());
  return days.get(day)!;
}

export async function lastBusesOf(a: Parameters<typeof data.stopsOf>[0], r: Pick<data.RouteRows, 'rows'>, day: DayType, routeIds: Iterable<string>, vehicles: string, forList = false): Promise<LastBuses | undefined> {
  const store = data.currentStore(), ids = new Set(routeIds);
  const index = (await store.timetableIndex?.(a.slug)) ?? null;
  const trips = index && boardableTripsOf(index, ids, day);
  if (!index || !trips) return undefined;
  const next = dayAfter(day), tomorrow = next === day ? null : boardableTripsOf(index, ids, next);
  // Another day's timetable follows a weekend night: its early buses are this night's, and the day's own are the night before's (CTA 21 on Sunday: 12:14 AM, not
  // Saturday night's 12:16; LIRR 9's 2:24). CIV-7752's one rule says which trips those are; `tonight` is null where it can't. Null on a weekday, whose own file holds both.
  // Read from every trip, also one nobody can board at its very first stop: without those, SEPTA 23's night seems to end at 2:39 AM.
  const listTrips = (on: DayType) => tripsOfRoutes(index, ids, on).map(i => ({ trip: i, direction: index.tripDirections![i], start: index.trips[i][4] as number, end: index.trips[i][5] ?? null }));
  const today = listTrips(day), following = tomorrow && listTrips(next), everyTrip = (on: DayType) => (on === day ? today : on === next && following ? following : listTrips(on));
  const nights = new Map<number, { before: Set<number>; tonight: Set<number> | null } | null>();
  const nightOf = (dirId: number) => {
    if (!nights.has(dirId)) {
      type List = ReturnType<typeof everyTrip>;
      const way = (on: DayType): List => everyTrip(on).filter(t => t.direction === dirId), starts = (list: List) => list.map(t => t.start), at = (list: List, night: number[] | null) => night && new Set(list.filter(t => night.includes(t.start + MINUTES_PER_DAY)).map(t => t.trip));
      const own = way(day), after = way(next), before = tomorrow && (at(own, nightStartsAfter(starts(way(day === 'Sunday' ? 'Saturday' : 'Weekday')), starts(own))) ?? new Set<number>());
      nights.set(dirId, before && { before, tonight: at(after, nightStartsAfter(starts(own.filter(t => !before.has(t.trip))), starts(after))) });
    }
    return nights.get(dirId)!;
  };
  /** This night's buses that way at a stop, from the next day's file, a day later. */
  const nightTimes = (dirId: number, visits: readonly number[] | null | undefined) => boardingsAt(index, visits ?? [], next, ids).filter(c => nightOf(dirId)?.tonight?.has(c.trip)).map(c => c.at + MINUTES_PER_DAY);
  /** When people can board that way at a stop on this day, with this night's buses a day later where the next day's file has them. */
  const timesAt = (dirId: number, visits: readonly number[] | null | undefined, ownFile = false): number[] => {
    const own = boardingsAt(index, visits ?? [], day, ids).filter(c => c.direction === dirId), night = nightOf(dirId);
    if (ownFile || !night?.tonight) return own.map(c => c.at);
    return [...own.filter(c => !night.before.has(c.trip)).map(c => c.at), ...nightTimes(dirId, visits)];
  };
  // A place is named as the route's own lines name it ("Dalhousie Station", not the file's DALHOUSIE STATION).
  const named = (toward: string) => towardsOfDeparture(toward, r.rows[0]?.routeShortName ?? null, r.rows[0]?.routeLongName ?? null);
  const boardedAt = new Map<string, Set<number>>();
  const boarded = new Map<string, ReturnType<typeof endAt> | null>();
  // A place is the station where a stop has one, which the list can leave out: then any stop of it names it.
  const stopList = await data.stopsOf(a), stopNames = new Map([...stopList.flatMap(s => (s.parent ? [[s.parent, s.name] as const] : [])), ...stopList.map(s => [s.id, s.name] as const)]);
  const parentOf = new Map([...stopList].reverse().map(s => [s.id, s.parent] as const));
  /** Every time people can board the routes' trips at a stop, and which trips, so none of them is said to leave from other stops; null where its times can't be read. */
  const visitsAt = async (stop: string) => {
    const place = parentOf.get(stop) ?? stop;
    const visits = await store.timetableShard?.(a.slug, shardFor(index, place)).catch(() => null);
    return visits?.[stop] ?? visits?.[place] ?? null;
  };
  const callsAt = async (stop: string) => {
    const calls = await visitsAt(stop);
    if (!calls) return null;
    const at = boardingsAt(index, calls, day, ids);
    boardedAt.set(stop, new Set([...at, ...(tomorrow ? boardingsAt(index, calls, next, ids) : [])].map(c => c.trip)));
    return at;
  };
  const opens = firstOpenCall(index);
  const leaving = new Map<string, Leaving | null>();
  /** The trips of a direction that call at a stop nobody can board them at, each with its start; null where people can board there, or where a trip's start isn't found. */
  const leavingFrom = async (dirId: number, stop: string): Promise<Leaving | null> => {
    const visits = await visitsAt(stop);
    if (!visits || boardingsAt(index, visits, day, ids).some(c => c.direction === dirId)) return null;
    return startsOf(dirId, stop, visits);
  };
  /** The trips of a direction that nobody can board at a stop, each with its start. */
  const startsOf = async (dirId: number, stop: string, visits: readonly number[]): Promise<Leaving | null> => {
    const open = new Set(boardingsAt(index, visits, day, ids).map(c => c.trip));
    const there = firstCallsAt(index, visits, day, ids).filter(c => c.direction === dirId && !open.has(c.trip) && opens(c.trip) < c.pos);
    if (!there.length) return null;
    const from = new Map<number, { leaves: number; from: string; pos: number }>();
    // A trip's start is one of the first stops of the direction's rows, nearly always the very first. One that starts elsewhere (STM 777's garage trips) counts from the first of them it calls at.
    const orders = r.rows.filter(p => Number(p.directionId ?? 0) === dirId).map(p => (p.stopOrder as string[] | undefined) ?? []);
    const near = 3 * orders.length, shut = noPickupOf(index);
    // A stop that only lets people off is no start: AVTA 787's rows begin in Los Angeles, after the last stop people can board at.
    for (const [n, next] of [...new Set(Array.from({ length: Math.max(0, ...orders.map(o => o.length)) }, (_, i) => orders.map(o => o[i])).flat())].entries()) {
      if (there.every(c => (n < near ? from.get(c.trip)?.pos === opens(c.trip) : from.has(c.trip)))) break;
      if (next == null || next === stop) continue;
      for (const c of firstCallsAt(index, await visitsAt(next) ?? [], day, ids)) if (c.pos >= opens(c.trip) && !shut?.get(c.trip)?.has(c.pos) && !((from.get(c.trip)?.pos ?? Infinity) <= c.pos)) from.set(c.trip, { leaves: c.dep, from: next, pos: c.pos });
    }
    return { trips: there.flatMap(c => { const at = from.get(c.trip); return at && at.pos < c.pos ? [{ there: c.arr, leaves: at.leaves, from: at.from }] : []; }) };
  };
/** The last bus to leave a stop that way, `latest` or one after it there. */
  const endAt = (dirId: number, stop: string, latest: number, visits: readonly number[] | null | undefined): { last: number; stop: string; night?: true; overnight?: { last: number; stop: string; night?: true } } => {
    const as = (last: number) => ({ last, stop, ...(last > PERIOD_MINUTES.overnight.start ? { night: true as const } : {}) });
    const { buses, allNight } = busesAfter(timesAt(dirId, visits, true).map(start => ({ start })), latest), file = as(allNight ? Infinity : Math.max(latest, ...buses.map(b => b.at)));
    if (!nightOf(dirId)?.tonight) return file;
    // The next day's file goes on with the line only while no wait is over 90 minutes, as one file does (CTA 76 on Sunday: to 10:22 PM, and a bus at 12:07 AM).
    const more = nightTimes(dirId, visits).sort((x, y) => x - y), own = timesAt(dirId, visits).filter(t => !more.includes(t) && t + MINUTES_PER_DAY > latest);
    const from = own.length ? Math.max(...own) : latest;
    // From 2 to 6 AM the card's figures are the day's own early buses, so its end there is theirs too (TTC 345 on Sunday).
    return { ...as(more.reduce((end, t) => (t > end && t - end <= PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN ? t : end), from)), overnight: file };
  };
  const key = (dirId: string | number, stop: string, last: number) => `${dirId}|${stop}|${last}`;
  // Only a time at which a trip of the direction ends, or a route with stops that only let people off, can be read where nobody can board.
  // Read from every trip, also one nobody can board at its very first stop.
  const dropOff = index.trips.some((t, i) => (t[2] & DAY_BIT[day]) !== 0 && ids.has(index.routes[t[0]]?.[0] ?? '') && dropsOffOnly(index, i));
  await Promise.all(readStopsOfDirections(r.rows).map(async ({ dirId, stop, times }) => {
    if (!dropOff && times.length && !times.some(time => trips.some(t => t.direction === dirId && t.end != null && onClockOf(time, t.end) === time))) return;
    leaving.set(`${dirId}|${stop}`, await leavingFrom(dirId, stop));
  }));
  // Every time people can board that way at the stops those trips leave from.
  const leavesAt = new Map<string, readonly number[]>();
  await Promise.all([...new Set([...leaving].flatMap(([k, l]) => (l?.trips ?? []).map(t => `${k.split('|')[0]}|${t.from}`)))].map(async k => {
    const dirId = parseInt(k, 10), stop = k.slice(k.indexOf('|') + 1);
    for (const file of [false, true]) leavesAt.set(`${file}|${k}`, timesAt(dirId, await visitsAt(stop), file).flatMap(t => [t, t + MINUTES_PER_DAY]).sort((x, y) => x - y));
  }));
  // Where a direction is read at such a stop, when people can board at its other reading stops.
  const boards = new Map<string, readonly number[]>(), readStops = readStopsOfDirections(r.rows);
  await Promise.all(readStops.filter(({ dirId, stop }) => !leaving.get(`${dirId}|${stop}`) && readStops.some(o => o.dirId === dirId && leaving.get(`${dirId}|${o.stop}`))).map(async ({ dirId, stop }) => {
    boards.set(`${dirId}|${stop}`, ((await callsAt(stop)) ?? []).filter(c => c.direction === dirId).map(c => c.at));
  }));
  // CIV-7718: a list's words can be read at any of these stops, and don't say which; a time there can be an arrival also where people can board other trips
  // (San Francisco Bay Ferry to Vallejo: 11:25 AM is the 10:25 getting in, though evening boats go on from there).
  const opensAt = new Map<string, number[]>();
  const listed = !forList ? [] : (await Promise.all(readStops.map(async ({ dirId, stop }) => {
    const visits = await visitsAt(stop);
    if (!visits) return [];
    const open = boardingsAt(index, visits, day, ids);
    for (const file of [false, true]) opensAt.set(`${file}|${dirId}|${stop}`, timesAt(dirId, visits, file));
    const can = new Set(open.map(c => c.trip));
    const gets = firstCallsAt(index, visits, day, ids).filter(c => c.direction === dirId && !can.has(c.trip) && opens(c.trip) < c.pos).map(c => c.arr);
    return [{ dirId, gets, ends: await startsOf(dirId, stop, visits) }];
  }))).flat();
  // A time at which some bus of the direction can be boarded is left as the route's own line gives it, so the two never disagree (MBTA B on Saturday: 12:54 AM).
  const minutes = forList && listed.length ? await minutesBoarded(index, a.slug, day) : null, mine = index.routes.flatMap(([id], i) => (ids.has(id) ? [i] : []));
  const someBoards = (time: number, dirId: number) => mine.some(i => minutes?.get(`${i}|${dirId}`)?.has(Math.floor(time) % MINUTES_PER_DAY));
  // What a line gives where its wait doesn't fit when its buses leave: each trip of the direction with its start, first stop and end, and the reading stops it calls at.
  /** A part of the day read from the day's own file alone: 2 to 6 AM, as its figures are. */
  const ofFile = (at: number) => at >= PERIOD_MINUTES.overnight.start;
  const wayTrips = new Map<string, Array<{ trip: number; start: number; end: number; from: string | null }> | null>(), calling = new Map<string, Set<number>>();
  const firstBoardings = async (stop: string, on: DayType) => {
    const first = new Map<number, number>();
    for (const c of boardingsAt(index, await visitsAt(stop) ?? [], on, ids)) first.set(c.trip, Math.min(c.at, first.get(c.trip) ?? c.at));
    return first;
  };
  const tripsOfWay = async (dirId: number, ownFile: boolean) => {
    const out: Array<{ trip: number; start: number; end: number; from: string | null }> = [], openAt = new Map<string, Map<number, number>>();
    // Trips alike in every stop and time count once (CIV-6327: CDTA 805's 7:51 AM trip is listed twice).
    const repeats = (on: DayType) => new Set((index.sameTime ?? []).flatMap((x, k, all) => (k % 2 === 0 && all[k + 1] & DAY_BIT[on] ? [x] : [])));
    // This night's trips from the next day's file, a day later, in place of the night before's.
    const night = ownFile ? null : nightOf(dirId), both: Array<[on: DayType, later: number]> = night?.tonight ? [[day, 0], [next, MINUTES_PER_DAY]] : [[day, 0]];
    for (const [on, later] of both) { openAt.clear(); const twice = repeats(on); for (const [i, t] of index.trips.entries()) {
      if (night?.tonight && (later ? !night.tonight.has(i) : night.before.has(i))) continue;
      if (twice.has(i) || index.tripDirections?.[i] !== dirId || !(t[2] & DAY_BIT[on]) || !ids.has(index.routes[t[0]]?.[0] ?? '') || opens(i) >= t[3] - 1) continue;
      const pos = opens(i), from = index.tripFrom && index.fromPlaces ? index.fromPlaces[index.tripFrom[i]] ?? null : null;
      const start = pos === 0 ? t[4] : from == null ? undefined : (openAt.get(from) ?? openAt.set(from, await firstBoardings(from, on)).get(from)!).get(i);
      // One trip whose start isn't known would make the count wrong.
      if (start == null || t[5] == null) return null;
      out.push({ trip: i, start: start + later, end: t[5] + later, from });
    } }
    return out;
  };
  for (const { dirId, stop, last } of lastsOfDirections(r.rows)) {
    // Every trip that way ends at the stop, or only lets people off there: the last of them to leave its own first stop.
    const left = leaving.get(`${dirId}|${stop}`);
    if (left) {
      const own = left.trips.filter(t => onClockOf(last, t.there) <= last).map(t => ({ ...t, at: onClockOf(last, t.leaves) })), latest = own.reduce<(typeof own)[number] | null>((x, y) => (x && x.at >= y.at ? x : y), null);
      // Every bus that leaves there that way, also one that turns back before the stop (Eastern Sierra's Purple Line: 4:45 PM, then 5:15).
      boarded.set(key(dirId, stop, last), latest ? endAt(dirId, latest.from, latest.at, await visitsAt(latest.from)) : null);
      continue;
    }
    // Only a last at which a trip of the direction ends can be an arrival, and only a trip that starts after it can leave later from elsewhere, so a stop's times are read for those alone.
    if (boarded.has(key(dirId, stop, last)) || (last <= PERIOD_MINUTES.overnight.start && !trips.some(t => t.direction === dirId && t.end != null && onClockOf(last, t.end) === last) && !busesAfter(today.filter(t => t.direction === dirId), last).buses.length && !following?.some(t => t.direction === dirId && t.start < MORNING && (t.end ?? t.start) + MINUTES_PER_DAY > last))) continue;
    const here = await callsAt(stop);
    if (!here) continue;
    const times = here.filter(c => c.direction === dirId).map(c => onClockOf(last, c.at)).filter(t => t <= last);
    boarded.set(key(dirId, stop, last), times.length ? endAt(dirId, stop, Math.max(...times), await visitsAt(stop)) : null);
  }
  const ways = new Set([...readStops.filter(o => leaving.get(`${o.dirId}|${o.stop}`)).map(o => o.dirId), ...listed.filter(s => s.gets.length).map(s => s.dirId), ...[...boarded].filter(([k, b]) => b == null || PERIOD_KEYS.some(p => PERIOD_MINUTES[p].start >= b.last && PERIOD_MINUTES[p].start < Number(k.split('|')[2]))).map(([k]) => Number(k.split('|')[0]))]);
  await Promise.all([...ways].map(async dirId => {
    for (const file of [false, true]) wayTrips.set(`${file}|${dirId}`, await tripsOfWay(dirId, file));
    for (const { stop } of readStops.filter(o => o.dirId === dirId)) calling.set(`${dirId}|${stop}`, new Set([...firstCallsAt(index, await visitsAt(stop) ?? [], day, ids).filter(c => c.direction === dirId), ...(nightOf(dirId)?.tonight ? firstCallsAt(index, await visitsAt(stop) ?? [], next, ids).filter(c => nightOf(dirId)!.tonight!.has(c.trip)) : [])].map(c => c.trip)));
  }));
  /** The trips of a direction that start after a time, with this night's from the next day's file where it holds them. */
  const goingOn = (night: ReturnType<typeof nightOf> | null, own: NonNullable<typeof trips>, after: number, keep: (t: NonNullable<typeof trips>[number]) => boolean = () => true) => (!night ? busesAfter(own, after)
    : { buses: [...own.map(t => ({ ...t, at: t.start })), ...tomorrow!.filter(t => night.tonight!.has(t.trip) && keep(t)).map(t => ({ ...t, at: t.start + MINUTES_PER_DAY }))].filter(t => t.at > after), allNight: false });
  return {
    leaveTimes: (dirId, stops, part) => {
      const inPart = (at: readonly number[] | undefined) => at?.flatMap(t => [t, t + MINUTES_PER_DAY]).filter(t => t >= part.start && t < part.end).map(Math.floor).sort((x, y) => x - y);
      const own = stops?.map(s => inPart(opensAt.get(`${ofFile(part.start)}|${dirId}|${s}`))), way = wayTrips.get(`${ofFile(part.start)}|${dirId}`);
      // A stop the line is read at can have none of its buses in this part of the day (CTA 206 on weekday mornings, eastbound): then when each leaves its first stop.
      const at = own?.find(x => x?.length) ?? inPart(way?.map(t => t.start));
      return at?.length ? at : inPart(trips.filter(t => t.direction === Number(dirId)).map(t => t.start)) ?? null;
    },
    trips: (dirId, stops, part) => {
      const all = wayTrips.get(`${ofFile(part.start)}|${dirId}`), at = stops?.map(s => calling.get(`${dirId}|${s}`)).filter(s => s?.size);
      if (!all?.length || (at && !at.length)) return null;
      const own = all.filter(t => !at || at.some(s => s!.has(t.trip))).flatMap(t => [0, MINUTES_PER_DAY].map(d => ({ ...t, start: t.start + d, end: t.end + d })));
      const starts = own.filter(t => t.start >= part.start && t.start < part.end).sort((x, y) => x.start - y.start), first = starts[0], end = starts.at(-1);
      if (first && end) return { value: MCP_ANSWER_NOTES.tripsLeave(starts.length, first.start, end.start), stops: [first.from, end.from].filter(s => s != null) };
      const onTheWay = own.filter(t => t.start < part.start && t.end > part.start).map(t => t.end);
      return { value: MCP_ANSWER_NOTES.noTripsStart(vehicles, part.start, part.end, onTheWay.length ? Math.max(...onTheWay) : null), stops: [] };
    },
    boarded: (dirId, stop, last, period) => { const known = boarded.get(key(dirId, stop, last)); return known === undefined ? { last, stop } : (period === 'overnight' && known?.overnight) || known; },
    leaving: (dirId, stop) => (stop == null ? null : leaving.get(`${dirId}|${stop}`) ?? null),
    leavingLine: (dirId, stops, times) => {
      const all = [...new Set([...stops, ...readStops.filter(o => o.dirId === Number(dirId)).map(o => o.stop)])], at = (stop: string) => leaving.get(`${dirId}|${stop}`) ?? null;
      const onTime = (t: number) => all.some(stop => boards.get(`${dirId}|${stop}`)?.some(b => sameMinute(b, t)));
      if (!all.some(at) || times.every(onTime)) return null;
      const found = all.map(at).find(l => l != null && times.every(t => leavingFor(l, t) != null));
      return found ?? (stops.length && stops.every(at) ? 'unknown' : null);
    },
    arrival: (time, dirId) => {
      const own = listed.filter(s => dirId == null || s.dirId === Number(dirId));
      if (own.some(s => someBoards(time, s.dirId))) return null;
      const from = own.flatMap(s => (s.ends && leavingFor(s.ends, time)) ?? []);
      // The start found can itself be a stop nobody can board at (Island Transit 1C on Saturday: 5:11 PM, a minute after its one boarding).
      if (from.length) { const at = Math.max(...from.map(f => f.at)); return own.some(s => someBoards(at, s.dirId)) ? at : 'unknown'; }
      // It gets in then, but the rows don't say where it starts (Duluth 404).
      return own.some(s => s.gets.some(t => sameMinute(t, time))) ? 'unknown' : null;
    },
    later: (dirId, stop, after, period) => {
      // With no stop, every bus that way.
      const here = stop === null ? new Set<number>() : stop == null ? undefined : boardedAt.get(stop);
      if (!here) return null;
      // From 2 to 6 AM the line is read from the day's own file, so the buses after it are too (TTC 336 on Saturday: 4:55 AM, then 5:07 and 5:22).
      const way = trips.filter(t => t.direction === Number(dirId)), night = period === 'overnight' ? null : nightOf(Number(dirId));
      if (night && !night.tonight) return null;
      const rest = goingOn(night, way.filter(t => !here.has(t.trip)), after, t => !here.has(t.trip)).buses;
      // Read from every bus that way: NYC's Bx24 runs all night, and its 4:55 AM from other stops was given as the last, with one from here at 5:36.
      if (!rest.length || (!night && busesAfter(way, after).allNight)) return null;
      return { towards: [...new Set(rest.map(t => named(t.toward ?? '')).filter(Boolean))], last: Math.max(...rest.map(t => t.at)), next: Math.min(...rest.map(t => t.at)) };
    },
    runsTo: (dirId, last, period) => {
      const night = period === 'overnight' ? null : nightOf(Number(dirId));
      if (night && !night.tonight) return last;
      const { buses, allNight } = goingOn(night, trips.filter(t => t.direction === Number(dirId)), last);
      return allNight ? Infinity : Math.max(last, ...buses.map(t => t.at));
    },
    goesOn: (dirId, stop, from, most) => leavesAt.get(`${ofFile(from)}|${dirId}|${stop}`)?.reduce((at, t) => (t > at && t - at <= most ? t : at), from) ?? null,
    nameOf: stop => stopNames.get(stop) ?? null,
    say: ways => MCP_ANSWER_NOTES.laterFromOtherStops(vehicles, ways),
  };
}

/** CIV-7718: the last buses a list row's words need, for the ready-made summaries. */
export const listLastBuses = (a: Parameters<typeof data.stopsOf>[0], r: Pick<data.RouteRows, 'rows' | 'mode'>, day: DayType, routeIds: Iterable<string> = r.rows.map(row => String(row.routeId))): Promise<LastBuses | undefined> =>
  lastBusesOf(a, r, day, routeIds, vehiclesWordForLabels([r.mode]), true).catch(() => undefined);
