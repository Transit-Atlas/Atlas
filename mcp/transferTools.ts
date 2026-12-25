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
import { caseTwinKeyOf, onePerStop, stopById, withoutCaseTwins } from './atlasData/stopsNear';
import { exactRouteMatches, routeAskedFor } from './atlasData/routes';
import { cutList, needAgency, validThrough, SOURCE, stopIdNameNote, type Args } from './toolHelpers';
import type { McpStop } from '../shared/mcpStore';
import { MCP_ANSWER_NOTES as N } from './answerNotes';
import { MAX_SHARD_READS } from './tripData';
import { inputError } from '../shared/mcpInputError';
import { metresBetween } from '../shared/geoDistance';
import { placeParts, stopMatchText } from '../shared/stopNameText';
import { STATION_STOPS_MAX_APART_M, TURNED_CORNER_MAX_APART_M } from '../shared/rules/limits';

/** The part of the day a minute of the service day falls in; a time past midnight is read as the night it ends. */
function periodOf(m: number): PeriodKey | null {
  for (const k of PERIOD_KEYS) for (const x of [m, m - MINUTES_PER_DAY, m + MINUTES_PER_DAY]) if (x >= PERIOD_MINUTES[k].start && x < PERIOD_MINUTES[k].end) return k;
  return null;
}

/** Each arrival's wait until the next departure at or after it, in minutes; null where none leaves later that service day. */
/** #1710 (D9): a station's stop names, at most TRANSFER_STOPS_SHOWN, and how many more were read. */
const TRANSFER_STOPS_SHOWN = 4;
const shownNames = (key: string, stops: readonly { name: string; lat: number; lon: number }[]) => {
  // CIV-6057: one entry per stop, though two spellings differ only by case (where they stand together, CIV-6368).
  const cut = cutList(withoutCaseTwins([...new Set(stops.map(s => s.name))], caseTwinKeyOf(stops)), TRANSFER_STOPS_SHOWN);
  return { [key]: cut.rows, ...(cut.truncated ? { [`${key}More`]: N.moreLeftOut(cut.leftOut, 'stops of this place read', 'every one is counted in the waits') } : {}) };
};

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
    // CIV-5420: whole minutes, as the schedule gives them (TTC's 504 street stops carry times to the second).
    const mins = here.flatMap(w => (w.wait == null ? [] : [Math.round(w.wait)])).sort((a, b) => a - b);
    const none = here.length - mins.length;
    out.push({
      period: periodWithHours(k), arrivals: here.length,
      ...(mins.length ? { shortestWait: mins[0], typicalWait: mins[Math.floor((mins.length - 1) / 2)], longestWait: mins[mins.length - 1] } : {}),
      ...(none ? { noLaterDeparture: none } : {}),
    });
  }
  return out;
}

/** CIV-5508 (D11): the parts of the day no trip arrives in, by name with hours, or "none"; a part missing from byPeriod is never left unsaid. */
export function noArrivalsIn(rows: ReadonlyArray<{ period: string }>): string[] | 'none' {
  const missing = PERIOD_KEYS.map(k => periodWithHours(k)).filter(label => !rows.some(r => r.period === label));
  return missing.length ? missing : 'none';
}

const text = (v: unknown) => String(v ?? '').trim();

/** How many direction pairs (one arriving, one leaving) transfer_waits lists, most arrivals first. */
const TRANSFER_DIRECTION_PAIRS_SHOWN = 6;

/** CIV-7344: how much farther a route's farthest stop at the corner must be than its closest for the answer to say so. */
const STOPS_APART_SAID_M = 50;

/** CIV-5420: how far another agency's stop may be from the stop asked (Kipling Station to MiWay's Kipling Terminal). */
const OTHER_AGENCY_STOP_M = STATION_STOPS_MAX_APART_M;

/** CIV-5420: the stops of these names where they are all one station's (within STATION_STOPS_MAX_APART_M); else null. */
async function stationStops(a: Awaited<ReturnType<typeof needAgency>>, names: readonly string[]): Promise<McpStop[] | null> {
  // CIV-6057: the choices keep one spelling per stop, so stops are found by the twin key, twins included (CIV-6368: only twins that stand together).
  const all = await data.stopsOf(a);
  const keyOf = caseTwinKeyOf(all);
  const keys = new Set(names.map(keyOf));
  const stops = await onePerStop(a, all.filter(s => keys.has(keyOf(s.name))));
  if (stops.length < 2) return null;
  return stops.every((x, i) => stops.slice(i + 1).every(y => metresBetween(x, y) <= STATION_STOPS_MAX_APART_M)) ? stops : null;
}

/**
 * CIV-7344 (Atlas-Internal#2314): the stops at this corner named with its two streets the other way round, no farther than TURNED_CORNER_MAX_APART_M.
 * The TTC names a stop for its own street first: the 504's is "Queen St West at Lansdowne Ave", the 47's, 38 m away,
 * "Lansdowne Ave at Queen St West". Only names of the same two streets count, so a stop round the corner on a third street never does.
 */
export function sameCornerStops<S extends { name: string; lat: number; lon: number }>(all: readonly S[], name: string, at: readonly S[]): S[] {
  const parts = placeParts(name);
  if (parts.length !== 2 || parts[0] === parts[1]) return [];
  const turned = stopMatchText(`${parts[1]} ${parts[0]}`);
  return all.filter(s => { const p = placeParts(s.name); return p.length === 2 && stopMatchText(p.join(' ')) === turned && at.some(q => metresBetween(q, s) <= TURNED_CORNER_MAX_APART_M); });
}

/** How far apart the two routes' stops are, in a straight line to the nearest 10 m: the closest pair, and the farthest where it is a different place to walk to. */
export function stopsApart(from: readonly { lat: number; lon: number }[], to: readonly { lat: number; lon: number }[]): { metresApart?: number; metresApartAtMost?: number } {
  const all = from.flatMap(x => to.map(y => metresBetween(x, y)));
  if (!all.length) return {};
  const near = Math.round(Math.min(...all) / 10) * 10, far = Math.round(Math.max(...all) / 10) * 10;
  return { metresApart: near, ...(far - near >= STOPS_APART_SAID_M ? { metresApartAtMost: far } : {}) };
}

/** CIV-5420: another agency's stops at the place: those of the name there (or one station's), else its stops a short walk from `near`. */
export async function otherAgencyStops(b: Awaited<ReturnType<typeof needAgency>>, stopQ: string, near: readonly McpStop[]): Promise<McpStop[]> {
  if (stopQ) {
    const m = await data.matchStopPlace(b, stopQ);
    if (m.matched !== null) return m.at;
    const station = m.choices.length && !m.more ? await stationStops(b, m.choices) : null;
    if (station) return station;
  }
  return onePerStop(b, (await data.stopsOf(b)).filter(s => near.some(p => metresBetween(p, s) <= OTHER_AGENCY_STOP_M)));
}

/** One agency's timetable visits at these stops' places (a stop's station counts as one place); null with no timetable here. */
async function timetableAt(b: Awaited<ReturnType<typeof needAgency>>, stops: readonly McpStop[]) {
  const store = currentStore();
  const index = (await store.timetableIndex?.(b.slug)) ?? null;
  if (!index || !store.timetableShard || !stops.length) return null;
  const places = [...new Set(stops.map(s => s.parent ?? s.id))];
  const shards = [...new Set(places.map(p => shardFor(index, p)))];
  if (shards.length > MAX_SHARD_READS) return null;
  const loaded = new Map(await Promise.all(shards.map(async n => [n, (await store.timetableShard!(b.slug, n)) ?? {}] as const)));
  return { index, places, visitsAt: (p: string) => loaded.get(shardFor(index, p))?.[p] };
}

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
  // CIV-5420: a trailing "Station" is read on neither side (TTC rows say "Dundas West", headsigns "towards Dundas West Station").
  const bare = (x: string) => x.replace(/\s+(station|stn)$/, '');
  const rowOf = (h: string | null) => { const k = bare(headsignKey(h)); return known.find(([raw]) => { const d = bare(raw); return k === d || k.endsWith(` ${d}`) || k.endsWith(`/${d}`); })?.[1] ?? null; };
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
    const nameCut = cutList(names, 2), shown = nameCut.rows, more = nameCut.leftOut;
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
    // CIV-5420 (Atlas-Internal#1626): to_agency, for a change to another agency's route (TTC Line 2 to MiWay 26 at Kipling).
    const toA = text(args.to_agency) ? await needAgency(args.to_agency, toRoute) : a;
    const cross = toA.slug !== a.slug;
    if (cross) {
      const [za, zb] = await Promise.all([data.timeZoneOf(a.slug), data.timeZoneOf(toA.slug)]);
      if (za && zb && za !== zb) return { agency: a.name, toAgency: toA.name, note: N.transferOtherTimeZone(za, zb) };
    }
    const day = data.parseDay(args.day);
    // The stop, matched as stop_frequency matches it: every stop of the name (each side of the street, each platform).
    let name: string, at: McpStop[], nameNote: ReturnType<typeof stopIdNameNote> = {}, oneStation = false;
    if (stopId) {
      const one = await stopById(a, stopId);
      if (!one) return { agency: a.name, stopIdNotFound: stopId, note: N.transferStopIdNotFound };
      name = one.name; at = [one];
      nameNote = stopIdNameNote(stopId, name, stopQ);
    } else {
      const m = await data.matchStopPlace(a, stopQ);
      // CIV-4982 (#1537): a name that matched several stops, or none, says so; "No stop has this ID" is for a stop_id only.
      if (m.matched === null) {
        // CIV-5420: names that are all one station's stops (King Station's street stops and its platforms, within
        // STATION_STOPS_MAX_APART_M) are read as the station: each route at the stops it serves there.
        const station = m.choices.length && !m.more ? await stationStops(a, m.choices) : null;
        if (!station) {
          if (m.choices.length) return { agency: a.name, stopNotFound: stopQ, choices: m.choices, note: N.severalStops };
          const closest = await data.closestStopNames(a, stopQ);
          return { agency: a.name, stopNotFound: stopQ, choices: [], ...(closest.length ? { closest } : {}), note: closest.length ? N.noStopMatchClosest : N.noStopMatch };
        }
        name = stopQ; at = station; oneStation = true;
      } else { name = m.matched; at = m.at; }
    }
    // The two routes, through the shared route matcher (findRoute), each with every route id of its name, in its own agency.
    const idNames = await data.routeIdNames(a), toIdNames = cross ? await data.routeIdNames(toA) : idNames;
    const [from, to] = await Promise.all([routeAskedFor(a, idNames, fromRoute), routeAskedFor(toA, toIdNames, toRoute)]);
    const notFound = [...(from ? [] : [fromRoute]), ...(to ? [] : [toRoute])];
    if (notFound.length) return { agency: a.name, ...(cross ? { toAgency: toA.name } : {}), stop: name, ...nameNote, routeNotFound: notFound, note: N.transferRouteNotFound };
    if (!cross && from!.routeIds.some(id => to!.routeIds.includes(id))) return { agency: a.name, stop: name, ...nameNote, sameRoute: from!.name, note: N.transferSameRoute };
    // CIV-5420: the other agency's stops are the ones of the name there, else its stops a short walk from these.
    const toPlace = cross ? await otherAgencyStops(toA, stopQ, at) : at;
    const serves = (r: { routeIds: string[] }) => (s: McpStop) => r.routeIds.some(id => s.routeIds.includes(id));
    // CIV-7344: a route with no stop of this name is read at the same corner's stop named the other way round, where it has one.
    const lacks = (r: { routeIds: string[] }) => !cross && !oneStation && !at.some(serves(r));
    const turned = lacks(from!) || lacks(to!) ? await onePerStop(a, sameCornerStops(await data.stopsOf(a), name, at)) : [];
    const oneCorner = turned.length > 0 && [from!, to!].every(r => !lacks(r) || turned.some(serves(r)));
    const ownStops = oneStation || cross || oneCorner;
    const cornerAt = oneCorner ? [...at, ...turned] : null;
    const fromAt = ownStops ? (cornerAt ?? at).filter(serves(from!)) : at, toAt = ownStops ? (cornerAt ?? toPlace).filter(serves(to!)) : at;
    const fromMissing = !(fromAt.length && fromAt.some(serves(from!)));
    const missing = [...(fromMissing ? [from!.name] : []), ...(toAt.length && toAt.some(serves(to!)) ? [] : [to!.name])];
    const servingHere = [...new Set([...at.flatMap(s => s.routeIds.map(id => idNames.get(id)?.name)), ...(cross ? toPlace.flatMap(s => s.routeIds.map(id => toIdNames.get(id)?.name)) : [])].filter((n): n is string => !!n))].sort();
    if (missing.length) {
      // #1617 (CIV-5425): a route missing here may stop at the same corner under another name (TTC 505's "Dundas St West at
      // Dufferin St", 0 m from the 29's "Dufferin St at Dundas St West"): name where each does stop, in its own agency.
      const ownAgency = (r: string) => (cross && r === to!.name && r !== from!.name ? toA : a);
      const nearest = Object.fromEntries(await Promise.all(missing.map(async r => [r, await data.routeStopsNearest(ownAgency(r), r, at, 3, (r === from!.name && fromMissing ? from! : to!).routeIds)] as const)));
      // CIV-7155: where neither route of a shared name stops here, each has its own nearest stops (GO "Milton": the 21 bus and the train).
      for (const [asked, r, ag] of [[fromRoute, from!, a], [toRoute, to!, toA]] as const) {
        if (!missing.includes(r.name)) continue;
        for (const o of exactRouteMatches(await data.routeList(ag, day), asked).filter(x => x.name !== r.name && !servingHere.includes(x.name))) {
          missing.push(o.name); nearest[o.name] = await data.routeStopsNearest(ag, o.name, at, 3, o.routeIds);
        }
      }
      return { agency: a.name, ...(cross ? { toAgency: toA.name } : {}), stop: name, ...nameNote, routeNotHere: missing, routesHere: servingHere.map(n => (missing.includes(n) ? `the other ${n}` : n)), nearestStops: nearest, note: N.transferRouteNotHere };
    }
    const base = { agency: a.name, ...(cross ? { toAgency: toA.name } : {}), from: from!.name, to: to!.name, stop: name, ...nameNote, day, scheduleValidThrough: validThrough(a), ...(cross ? { toScheduleValidThrough: validThrough(toA) } : {}) };
    // Both routes' visits at their stops' places (a stop's station counts as one place), from each agency's timetable shards.
    const [inRead, outRead] = await Promise.all([timetableAt(a, fromAt), ownStops ? timetableAt(toA, toAt) : null]);
    const out = outRead ?? inRead;
    if (!inRead || !out) return { ...base, noTimetable: N.transferNoTimetable };
    const arrivals = arrivalsAt(inRead.index, inRead.visitsAt, inRead.places, day, new Set(from!.routeIds));
    const departures = departuresFrom(out.index, out.visitsAt, out.places, day, new Set(to!.routeIds));
    const scheduleRead = inRead.index.days[day];
    const stopsRead = ownStops ? { ...shownNames('fromStops', fromAt), ...shownNames('toStops', toAt), ...(oneCorner ? stopsApart(fromAt, toAt) : {}), stopsNote: oneCorner ? N.transferOneCorner : N.transferOwnStops } : {};
    if (!arrivals.length || !departures.length) {
      return { ...base, scheduleRead, ...stopsRead, noWaits: !arrivals.length ? `Atlas has no ${from!.name} trip that arrives at ${name} from an earlier stop on this day.` : `Atlas has no ${to!.name} trip that leaves ${name} for a later stop on this day.`, note: N.transferNoWaits };
    }
    // CIV-5267 (Atlas-Internal#1626): one transfer is one direction arriving and one direction leaving; all of a stop name's
    // platforms and both directions read together gave TTC 7 to Line 2 at Bathurst a typical wait of 0 (the next train
    // either way). Each pair of directions is its own row, most arrivals first; the blend stays only where there is one.
    // A trip's direction is its route's own (the route rows' directionId by headsign), so short turns and branches one way
    // (Expo Line to King George, Production Way, Edmonds) read as one direction, named for its headsigns.
    const [inDirs, outDirs] = await Promise.all([directionsByHeadsign(a, day, fromRoute), directionsByHeadsign(toA, day, toRoute)]);
    const inbound = byDirection(arrivals, inDirs), outbound = byDirection(departures, outDirs);
    const pairList = [...inbound.values()].flatMap(i => [...outbound.values()].map(o => ({ arriving: i.label, leaving: o.label, arr: i.items, dep: o.items })))
      .sort((x, y) => y.arr.length - x.arr.length || y.dep.length - x.dep.length);
    const pairs = cutList(pairList, TRANSFER_DIRECTION_PAIRS_SHOWN, p => p.arr.length).rows;
    const waits = transferWaits(arrivals.map(x => x.arrive), departures.map(x => x.start));
    const one = inbound.size === 1 && outbound.size === 1;
    return {
      ...base, scheduleRead,
      ...(ownStops ? stopsRead : at.length > 1 ? { stopsRead: at.length, stopsNote: N.transferStopsTogether(at.length) } : {}),
      ...(one ? (() => { const byPeriod = waitsByPeriod(waits); return { byPeriod, noArrivalsIn: noArrivalsIn(byPeriod) }; })() : {
        byDirection: pairs.map(p => { const byPeriod = waitsByPeriod(transferWaits(p.arr.map(x => x.arrive), p.dep.map(x => x.start))); return { arriving: `${from!.name} ${p.arriving}`, leaving: `${to!.name} ${p.leaving}`, byPeriod, noArrivalsIn: noArrivalsIn(byPeriod) }; }),
        byDirectionNote: N.transferByDirection(inbound.size * outbound.size > TRANSFER_DIRECTION_PAIRS_SHOWN),
      }),
      note: N.transferReading(from!.name, to!.name), leftOutNote: N.transferLeftOut(from!.name, to!.name), source: SOURCE,
    };
  },
};
