/**
 * CIV-7530 (Strategy, 2026-12-25): a schedule line ends at the last bus people can board at the stop it is read at. The rows' last time there can be
 * a last trip's arrival (Calgary 9, 1:43 AM), and other buses can leave later from stops further along (AC Transit 86: 10:44 PM, then three from 10:57 PM).
 */
import { MINUTES_PER_DAY, PERIOD_MINUTES, PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN } from '../shared/rules/periods';
import { boardableTripsOf, boardingsAt, shardFor } from '../shared/timetable';
import type { DayType } from '../shared/dayTypes';
import * as data from './atlasData';
import { towardsOfDeparture } from './tripData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { lastsOfDirections, type LastBuses } from './atlasData/cardLines';

/** A time on the clock of a last that may be past midnight: some files write 1:43 AM as 25:43, others as 1:43. */
const onClockOf = (last: number, t: number) => (last >= MINUTES_PER_DAY && t + MINUTES_PER_DAY <= last ? t + MINUTES_PER_DAY : t);

/** Up to when an early time in a file can still be the night before's, in minutes. */
const MORNING = PERIOD_MINUTES.overnight.end - MINUTES_PER_DAY + PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN;

/** The trips that start after a time of the service day, with when: one written as the next morning's (1:45 AM as 1:45) follows the same night while no wait is over 90 minutes. */
function startingAfter<T extends { start: number }>(trips: readonly T[], after: number): Array<T & { at: number }> {
  const same = trips.filter(t => t.start > after).map(t => ({ ...t, at: t.start }));
  let end = Math.max(after, ...same.map(t => t.at));
  const next = trips.filter(t => t.start <= after && t.start < MORNING && t.start + MINUTES_PER_DAY > after).map(t => ({ ...t, at: t.start + MINUTES_PER_DAY })).sort((a, b) => a.at - b.at);
  return [...same, ...next.filter(t => { if (t.at - end > PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN || t.at >= PERIOD_MINUTES.overnight.end) return false; end = Math.max(end, t.at); return true; })];
}

/**
 * A night's real last departure after `last` (minutes past 2 AM of the service day): some files write the rest of the night as the next morning's early
 * times (TTC 352 to Sunnybrook: 28:25, then 4:44 and 4:55), so the two are read as one while no wait is over 90 minutes. Infinity where buses go on past 6 AM.
 */
function lastOfNight(starts: readonly number[], last: number): number {
  let at = last;
  for (const t of starts.map(s => (s < MORNING ? s + MINUTES_PER_DAY : s)).sort((a, b) => a - b)) if (t > at) { if (t - at > PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN) break; at = t; }
  return at >= PERIOD_MINUTES.overnight.end ? Infinity : at;
}

export async function lastBusesOf(a: Parameters<typeof data.stopsOf>[0], r: Pick<data.RouteRows, 'rows'>, day: DayType, routeIds: Iterable<string>, vehicles: string): Promise<LastBuses | undefined> {
  const store = data.currentStore(), ids = new Set(routeIds);
  const index = (await store.timetableIndex?.(a.slug)) ?? null;
  const trips = index && boardableTripsOf(index, ids, day);
  if (!index || !trips) return undefined;
  // A place is named as the route's own lines name it ("Dalhousie Station", not the file's DALHOUSIE STATION).
  const named = (toward: string) => towardsOfDeparture(toward, r.rows[0]?.routeShortName ?? null, r.rows[0]?.routeLongName ?? null);
  const boardedAt = new Map<string, Set<number>>();
  const boarded = new Map<string, ReturnType<LastBuses['boarded']>>();
  /** Every time people can board the routes' trips at a stop, and which trips, so none of them is said to leave from other stops; null where its times can't be read. */
  const callsAt = async (stop: string) => {
    const place = (await data.stopsOf(a)).find(s => s.id === stop)?.parent ?? stop;
    const visits = await store.timetableShard?.(a.slug, shardFor(index, place)).catch(() => null);
    const calls = visits?.[stop] ?? visits?.[place];
    if (!calls) return null;
    const at = boardingsAt(index, calls, day, ids);
    boardedAt.set(stop, new Set(at.map(c => c.trip)));
    return at;
  };
  const endAt = (stop: string, starts: readonly number[], latest: number) => (latest > PERIOD_MINUTES.overnight.start ? { last: lastOfNight(starts, latest), stop, night: true as const } : { last: latest, stop });
  const key = (dirId: string | number, stop: string, last: number) => `${dirId}|${stop}|${last}`;
  for (const { dirId, stop, last } of lastsOfDirections(r.rows)) {
    // Only a last at which a trip of the direction ends can be an arrival, and only a trip that starts after it can leave later from elsewhere, so a stop's times are read for those alone.
    if (boarded.has(key(dirId, stop, last)) || (last <= PERIOD_MINUTES.overnight.start && !trips.some(t => t.direction === dirId && t.end != null && onClockOf(last, t.end) === last) && !startingAfter(trips.filter(t => t.direction === dirId), last).length)) continue;
    const here = await callsAt(stop);
    if (!here) continue;
    const starts = here.filter(c => c.direction === dirId).map(c => c.at), times = starts.map(t => onClockOf(last, t)).filter(t => t <= last);
    if (times.length) { boarded.set(key(dirId, stop, last), endAt(stop, starts, Math.max(...times))); continue; }
    // Every trip that way ends at the stop: the direction's first stop, with every bus that leaves it that way.
    const from = r.rows.filter(p => Number(p.directionId ?? 0) === dirId).map(p => p.stopOrder as string[] | undefined).find(order => order?.includes(stop))?.[0];
    const own = from != null && from !== stop ? (await callsAt(from))?.filter(c => c.direction === dirId).map(c => c.at) ?? [] : [];
    boarded.set(key(dirId, stop, last), own.length ? endAt(from!, own, Math.max(...own)) : null);
  }
  return {
    boarded: (dirId, stop, last) => { const known = boarded.get(key(dirId, stop, last)); return known === undefined ? { last, stop } : known; },
    later: (dirId, stop, after) => {
      const here = stop == null ? undefined : boardedAt.get(stop);
      const rest = here ? startingAfter(trips.filter(t => t.direction === Number(dirId) && !here.has(t.trip)), after) : [];
      if (!rest.length) return null;
      return { towards: [...new Set(rest.map(t => named(t.toward ?? '')).filter(Boolean))], last: Math.max(...rest.map(t => t.at)) };
    },
    say: ways => MCP_ANSWER_NOTES.laterFromOtherStops(vehicles, ways),
  };
}
