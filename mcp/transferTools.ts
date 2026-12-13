/**
 * CIV-4433 (Ryan picked 1, third in the build order): transfer_waits, the scheduled waits between two named routes at one
 * named stop. For each trip of the first route arriving there, the wait until the second route's next departure from the
 * same stop (every stop of that name: each side of the street, each platform), by part of the day. Read from the
 * published timetable on both servers, as trip_time and combined_frequency are. Schedules only (CIV-1784): no
 * itineraries, booking, fares, ridership, accessibility or how to ride.
 */
import { PERIOD_KEYS, PERIOD_MINUTES, periodWithHours, MINUTES_PER_DAY, type PeriodKey } from '../shared/config';
import { arrivalsAt, departuresFrom, shardFor } from '../shared/timetable';
import * as data from './atlasData';
import { currentStore } from './atlasData';
import { stopById } from './atlasData/stopsNear';
import { needAgency, validThrough, SOURCE, stopIdNameNote, type Args } from './toolHelpers';
import type { McpStop } from '../shared/mcpStore';
import { MCP_ANSWER_NOTES as N } from './answerNotes';
import { MAX_SHARD_READS } from './tripData';
import { inputError } from '../shared/mcpInputError';

/** The part of the day a minute of the service day falls in; a time past midnight is read as the night it ends. */
function periodOf(m: number): PeriodKey | null {
  for (const k of PERIOD_KEYS) for (const x of [m, m - MINUTES_PER_DAY, m + MINUTES_PER_DAY]) if (x >= PERIOD_MINUTES[k].start && x < PERIOD_MINUTES[k].end) return k;
  return null;
}

/** Each arrival's wait until the next departure at or after it, in minutes; null where none leaves later that service day. */
export function transferWaits(arrivals: readonly number[], departures: readonly number[]): Array<{ arrive: number; wait: number | null }> {
  const deps = [...departures].sort((a, b) => a - b);
  let j = 0;
  return [...arrivals].sort((a, b) => a - b).map(arrive => {
    while (j < deps.length && deps[j] < arrive) j++;
    return { arrive, wait: j < deps.length ? deps[j] - arrive : null };
  });
}

/** The waits of the arrivals in each part of the day: how many arrive, the shortest, typical (middle) and longest wait. */
export function waitsByPeriod(waits: ReadonlyArray<{ arrive: number; wait: number | null }>) {
  const out: Array<{ period: string; arrivals: number; shortestWait?: number; typicalWait?: number; longestWait?: number; noLaterDeparture?: number }> = [];
  for (const k of PERIOD_KEYS) {
    const here = waits.filter(w => periodOf(w.arrive) === k);
    if (!here.length) continue;
    const mins = here.flatMap(w => (w.wait == null ? [] : [w.wait])).sort((a, b) => a - b);
    const none = here.length - mins.length;
    out.push({
      period: periodWithHours(k), arrivals: here.length,
      ...(mins.length ? { shortestWait: mins[0], typicalWait: mins[Math.floor((mins.length - 1) / 2)], longestWait: mins[mins.length - 1] } : {}),
      ...(none ? { noLaterDeparture: none } : {}),
    });
  }
  return out;
}

const text = (v: unknown) => String(v ?? '').trim();

export const transferHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  transfer_waits: async (args) => {
    const fromRoute = text(args.from_route), toRoute = text(args.to_route), stopQ = text(args.stop), stopId = text(args.stop_id);
    if (!fromRoute || !toRoute) throw inputError('Give both routes: from_route (the route changed from) and to_route (the route changed to).');
    if (!stopQ && !stopId) throw inputError('Give the stop where the change between routes happens.');
    const a = await needAgency(args.agency, fromRoute);
    const day = data.parseDay(args.day);
    // The stop, matched as stop_frequency matches it: every stop of the name (each side of the street, each platform).
    let name: string, at: McpStop[], nameNote: ReturnType<typeof stopIdNameNote> = {};
    if (stopId) {
      const one = await stopById(a, stopId);
      if (!one) return { agency: a.name, stopIdNotFound: stopId, note: N.transferStopIdNotFound };
      name = one.name; at = [one];
      nameNote = stopIdNameNote(stopId, name, stopQ);
    } else {
      const m = await data.matchStopPlace(a, stopQ);
      // CIV-4982 (#1537): a name that matched several stops, or none, says so; "No stop has this ID" is for a stop_id only.
      if (m.matched === null) {
        if (m.choices.length) return { agency: a.name, stopNotFound: stopQ, choices: m.choices, note: N.severalStops };
        const closest = await data.closestStopNames(a, stopQ);
        return { agency: a.name, stopNotFound: stopQ, choices: [], ...(closest.length ? { closest } : {}), note: closest.length ? N.noStopMatchClosest : N.noStopMatch };
      }
      name = m.matched; at = m.at;
    }
    // The two routes, through the shared route matcher (findRoute), each with every route id of its name.
    const idNames = await data.routeIdNames(a);
    const byName = new Map<string, { shortName: string; name: string; longName: string | null; mode: string; routeIds: string[] }>();
    for (const [id, v] of idNames) {
      const c = byName.get(v.name);
      if (c) c.routeIds.push(id); else byName.set(v.name, { shortName: v.name, name: v.name, longName: v.longName, mode: v.mode, routeIds: [id] });
    }
    const from = data.findRoute([...byName.values()], fromRoute), to = data.findRoute([...byName.values()], toRoute);
    const notFound = [...(from ? [] : [fromRoute]), ...(to ? [] : [toRoute])];
    if (notFound.length) return { agency: a.name, stop: name, ...nameNote, routeNotFound: notFound, note: N.transferRouteNotFound };
    if (from!.name === to!.name) return { agency: a.name, stop: name, ...nameNote, sameRoute: from!.name, note: N.transferSameRoute };
    const servedHere = new Set(at.flatMap(s => s.routeIds));
    const missing = [from!, to!].filter(r => !r.routeIds.some(id => servedHere.has(id))).map(r => r.name);
    const servingHere = [...new Set([...servedHere].map(id => idNames.get(id)?.name).filter((n): n is string => !!n))].sort();
    if (missing.length) return { agency: a.name, stop: name, ...nameNote, routeNotHere: missing, routesHere: servingHere, note: N.transferRouteNotHere };
    // Both routes' visits at the stop's places (a stop's station counts as one place), from the timetable shards.
    const store = currentStore();
    const index = (await store.timetableIndex?.(a.slug)) ?? null;
    const base = { agency: a.name, from: from!.name, to: to!.name, stop: name, ...nameNote, day, scheduleValidThrough: validThrough(a) };
    if (!index || !store.timetableShard) return { ...base, noTimetable: N.transferNoTimetable };
    const places = [...new Set(at.map(s => s.parent ?? s.id))];
    const shards = [...new Set(places.map(p => shardFor(index, p)))];
    if (shards.length > MAX_SHARD_READS) return { ...base, noTimetable: N.transferNoTimetable };
    const loaded = new Map(await Promise.all(shards.map(async n => [n, (await store.timetableShard!(a.slug, n)) ?? {}] as const)));
    const visitsAt = (p: string) => loaded.get(shardFor(index, p))?.[p];
    const arrivals = arrivalsAt(index, visitsAt, places, day, new Set(from!.routeIds));
    const departures = departuresFrom(index, visitsAt, places, day, new Set(to!.routeIds));
    if (!arrivals.length || !departures.length) {
      return { ...base, scheduleRead: index.days[day], noWaits: !arrivals.length ? `No ${from!.name} trip arrives at ${name} from an earlier stop on this day.` : `No ${to!.name} trip leaves ${name} for a later stop on this day.`, note: N.transferNoWaits };
    }
    const waits = transferWaits(arrivals.map(x => x.arrive), departures.map(x => x.start));
    return {
      ...base, scheduleRead: index.days[day],
      ...(at.length > 1 ? { stopsRead: at.length, stopsNote: N.transferStopsTogether(at.length) } : {}),
      byPeriod: waitsByPeriod(waits),
      note: N.transferReading(from!.name, to!.name), source: SOURCE,
    };
  },
};
