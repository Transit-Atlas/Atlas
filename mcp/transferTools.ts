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
import { routesByName } from './atlasData/routes';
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

/** How many direction pairs (one arriving, one leaving) transfer_waits lists, most arrivals first. */
const TRANSFER_DIRECTION_PAIRS_SHOWN = 6;

const headsignKey = (h: string | null | undefined) => (h ?? '').trim().toLowerCase();

/** A route's direction for each destination its rows carry on the day (CIV-5267): the route's own directionId, by the row's headsign. */
async function directionsByHeadsign(a: Awaited<ReturnType<typeof needAgency>>, day: ReturnType<typeof data.parseDay>, routeName: string): Promise<Map<string, { dir: string; name: string }>> {
  const r = data.findRoute(await data.routeList(a, day), routeName);
  if (!r) return new Map();
  const rows = (await data.routeWithRows(a, day, r)).rows as unknown as Array<{ directionId?: number | string; headsign?: string | null }>;
  return new Map(rows.filter(x => x.headsign && x.directionId != null).map(x => [headsignKey(x.headsign), { dir: String(x.directionId), name: x.headsign!.trim() }]));
}

/**
 * Trips grouped by their route's direction, each named for its destinations, most trips first ("to King George,
 * Production Way-University and 3 more"). A timetable headsign is the row destination it ends with ("Expo Line To
 * Waterfront" is Waterfront); one matching none is its own group, named as it reads.
 */
export function byDirection<T extends { headsign: string | null }>(xs: readonly T[], dirs: ReadonlyMap<string, { dir: string; name: string }>): Map<string, { label: string; items: T[] }> {
  const known = [...dirs].sort((p, q) => q[0].length - p[0].length);
  const rowOf = (h: string | null) => { const k = headsignKey(h); return known.find(([d]) => k === d || k.endsWith(` ${d}`) || k.endsWith(`/${d}`))?.[1] ?? null; };
  const groups = new Map<string, { names: Map<string, number>; items: T[] }>();
  for (const x of xs) {
    const row = rowOf(x.headsign), key = row ? `d:${row.dir}` : `h:${headsignKey(x.headsign)}`, name = row?.name ?? (x.headsign ?? '').trim();
    const g = groups.get(key) ?? groups.set(key, { names: new Map(), items: [] }).get(key)!;
    g.items.push(x);
    if (name) g.names.set(name, (g.names.get(name) ?? 0) + 1);
  }
  const out = new Map<string, { label: string; items: T[] }>();
  for (const [k, g] of groups) {
    const names = [...g.names].sort((p, q) => q[1] - p[1]).map(([n]) => n);
    const shown = names.slice(0, 2), more = names.length - shown.length;
    out.set(k, { label: names.length ? `to ${shown.join(', ')}${more ? ` and ${more} more` : ''}` : 'unnamed direction', items: g.items });
  }
  return out;
}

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
    const byName = routesByName(idNames);
    const from = data.findRoute([...byName.values()], fromRoute), to = data.findRoute([...byName.values()], toRoute);
    const notFound = [...(from ? [] : [fromRoute]), ...(to ? [] : [toRoute])];
    if (notFound.length) return { agency: a.name, stop: name, ...nameNote, routeNotFound: notFound, note: N.transferRouteNotFound };
    if (from!.name === to!.name) return { agency: a.name, stop: name, ...nameNote, sameRoute: from!.name, note: N.transferSameRoute };
    const servedHere = new Set(at.flatMap(s => s.routeIds));
    const missing = [from!, to!].filter(r => !r.routeIds.some(id => servedHere.has(id))).map(r => r.name);
    const servingHere = [...new Set([...servedHere].map(id => idNames.get(id)?.name).filter((n): n is string => !!n))].sort();
    if (missing.length) {
      // #1617 (CIV-5425): a route missing from this stop's name may stop at the same corner under another name (TTC 505's
      // "Dundas St West at Dufferin St", 0 m from the 29's "Dufferin St at Dundas St West"): name where each does stop.
      const nearest = Object.fromEntries(await Promise.all(missing.map(async r => [r, await data.routeStopsNearest(a, r, at)] as const)));
      return { agency: a.name, stop: name, ...nameNote, routeNotHere: missing, routesHere: servingHere, nearestStops: nearest, note: N.transferRouteNotHere };
    }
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
    // CIV-5267 (Atlas-Internal#1626): one transfer is one direction arriving and one direction leaving; all of a stop name's
    // platforms and both directions read together gave TTC 7 to Line 2 at Bathurst a typical wait of 0 (the next train
    // either way). Each pair of directions is its own row, most arrivals first; the blend stays only where there is one.
    // A trip's direction is its route's own (the route rows' directionId by headsign), so short turns and branches one way
    // (Expo Line to King George, Production Way, Edmonds) read as one direction, named for its headsigns.
    const [inDirs, outDirs] = await Promise.all([directionsByHeadsign(a, day, from!.name), directionsByHeadsign(a, day, to!.name)]);
    const inbound = byDirection(arrivals, inDirs), outbound = byDirection(departures, outDirs);
    const pairs = [...inbound.values()].flatMap(i => [...outbound.values()].map(o => ({ arriving: i.label, leaving: o.label, arr: i.items, dep: o.items })))
      .sort((x, y) => y.arr.length - x.arr.length || y.dep.length - x.dep.length).slice(0, TRANSFER_DIRECTION_PAIRS_SHOWN);
    const waits = transferWaits(arrivals.map(x => x.arrive), departures.map(x => x.start));
    const one = inbound.size === 1 && outbound.size === 1;
    return {
      ...base, scheduleRead: index.days[day],
      ...(at.length > 1 ? { stopsRead: at.length, stopsNote: N.transferStopsTogether(at.length) } : {}),
      ...(one ? { byPeriod: waitsByPeriod(waits) } : {
        byDirection: pairs.map(p => ({ arriving: `${from!.name} ${p.arriving}`, leaving: `${to!.name} ${p.leaving}`, byPeriod: waitsByPeriod(transferWaits(p.arr.map(x => x.arrive), p.dep.map(x => x.start))) })),
        byDirectionNote: N.transferByDirection(inbound.size * outbound.size > TRANSFER_DIRECTION_PAIRS_SHOWN),
      }),
      note: N.transferReading(from!.name, to!.name), source: SOURCE,
    };
  },
};
