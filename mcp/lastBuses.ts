/**
 * CIV-7530 (Strategy, 2026-12-25): a schedule line ends at the last bus people can board at the stop it is read at. The rows' last time there can be
 * a last trip's arrival (Calgary 9, 1:43 AM), and other buses can leave later from stops further along (AC Transit 86: 10:44 PM, then three from 10:57 PM).
 */
import { MINUTES_PER_DAY } from '../shared/rules/periods';
import { departuresFrom, boardableTripsOf, shardFor } from '../shared/timetable';
import type { DayType } from '../shared/dayTypes';
import * as data from './atlasData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { lastsOfDirections, type LastBuses } from './atlasData/cardLines';

/** A time on the clock of a last that may be past midnight: some files write 1:43 AM as 25:43, others as 1:43. */
const onClockOf = (last: number, t: number) => (last >= MINUTES_PER_DAY && t + MINUTES_PER_DAY <= last ? t + MINUTES_PER_DAY : t);

export async function lastBusesOf(a: Parameters<typeof data.stopsOf>[0], r: Pick<data.RouteRows, 'rows'>, day: DayType, routeIds: Iterable<string>, vehicles: string): Promise<LastBuses | undefined> {
  const store = data.currentStore(), ids = new Set(routeIds);
  const index = (await store.timetableIndex?.(a.slug)) ?? null;
  const trips = index && boardableTripsOf(index, ids, day);
  if (!index || !trips) return undefined;
  const boardedAt = new Map<string, Set<number>>();
  const boarded = new Map<string, { last: number; stop: string } | null>();
  const key = (dirId: string | number, stop: string, last: number) => `${dirId}|${stop}|${last}`;
  for (const { dirId, stop, last } of lastsOfDirections(r.rows)) {
    // Only a last at which a trip of the direction ends can be an arrival, and only a trip that starts after it can leave later from elsewhere, so a stop's times are read for those alone.
    if (boarded.has(key(dirId, stop, last)) || !trips.some(t => t.direction === dirId && ((t.end != null && onClockOf(last, t.end) === last) || t.start > last))) continue;
    const place = (await data.stopsOf(a)).find(s => s.id === stop)?.parent ?? stop;
    const visits = await store.timetableShard?.(a.slug, shardFor(index, place)).catch(() => null);
    const at = visits?.[stop] ? stop : place;
    if (!visits?.[at]) continue;
    // Every trip people can board there (not its last stop), so none of them is said to leave from other stops.
    if (!boardedAt.has(stop)) boardedAt.set(stop, new Set(visits[at].flatMap((trip, i) => (i % 4 === 0 && visits[at][i + 1] < index.trips[trip][3] - 1 ? [trip] : []))));
    const times = departuresFrom(index, p => visits[p], [at], day, ids).filter(d => d.direction === dirId).map(d => onClockOf(last, d.start)).filter(t => t <= last);
    if (times.length) { boarded.set(key(dirId, stop, last), { last: Math.max(...times), stop }); continue; }
    const from = r.rows.filter(p => Number(p.directionId ?? 0) === dirId).map(p => p.stopOrder as string[] | undefined).find(order => order?.includes(stop))?.[0];
    const starts = trips.filter(t => t.direction === dirId).map(t => onClockOf(last, t.start)).filter(t => t < last);
    boarded.set(key(dirId, stop, last), from != null && from !== stop && starts.length ? { last: Math.max(...starts), stop: from } : null);
  }
  return {
    boarded: (dirId, stop, last) => { const known = boarded.get(key(dirId, stop, last)); return known === undefined ? { last, stop } : known; },
    later: (dirId, stop, after) => {
      const here = stop == null ? undefined : boardedAt.get(stop);
      const rest = here ? trips.filter(t => t.direction === Number(dirId) && t.start > after && !here.has(t.trip)) : [];
      if (!rest.length) return null;
      return { towards: [...new Set(rest.flatMap(t => (t.toward ? [t.toward] : [])))], last: Math.max(...rest.map(t => t.start)) };
    },
    say: ways => MCP_ANSWER_NOTES.laterFromOtherStops(vehicles, ways),
  };
}
