/**
 * CIV-3205: trips between two stops, read from the agency's published timetable (shared/timetable.ts) through the
 * store, so the hosted server answers trip_time and combined_frequency as the local server once did from the schedule zip.
 * A place is matched by stops whose name holds the words (a stop's station counts as one place),
 * else, on another agency, stops within SAME_PLACE_METRES of the stops matched elsewhere.
 */
import type { DayType } from '../shared/rules/days';
import type { DirectionSpan } from './atlasData/cardLines';
import { mostStartAt, nightTrips, timedAtOneStop, type OriginTrip } from './atlasData/directionStop';
import { cardRows } from './atlasData/cardRows';
import type { BranchStart } from './atlasData/branches';
import type { RouteRows } from './atlasData/routes';
import { STATION_KIND_WORDS, stopMatchText } from '../shared/stopNameText';
import { commonStopNames } from './atlasData/commonStopNames';
import { STATION_STOPS_MAX_APART_M, TRIP_STOPS_SHOWN } from '../shared/rules/limits';
import { headwayAmount, headwayEvery } from '../shared/headwayText';
import { clockTime } from '../shared/timeText';
import { frequencyShown, frequencyText } from '../shared/frequencyDisplay';
import { metresBetween } from '../shared/geoDistance';
import { nightStartsAfter } from '../shared/nightStarts';
import { noPickupOf } from '../shared/timetablePairs';
import { DAY_BIT, visitsOf, dayFirstAfterNightTail, tripsBetween, departuresFrom, dayStartsByDirectionOf, dayStartsByHeadsignOf, firstDepartureOf, firstStartMayBeNightTail, dayFirstStartOf, dayStartsOf, serviceAmountsOf, shardFor, fullRouteFirstsOf, firstsPastLoneShortTrips, firstsPastShortTrips, readsFullRouteFirst, routeDayTrips, type FullRouteFirsts, type RouteDayTrip, type RowFirsts, type RouteServiceAmount, type TimetableIndex } from '../shared/timetable';
import { partRouteTrips } from '../shared/partRouteTrips';
import { periodWithHours } from '../shared/config';
import { MINUTES_PER_DAY, TIME_PERIODS } from '../shared/rules/periods';
import { PERIOD_KEYS, PERIOD_MINUTES } from '../shared/config';
import { feedPlaceName } from '../shared/nameCase';
import { branchPlaceName, branchRepeatsRouteName } from '../shared/format';
import type { McpStop } from '../shared/mcpStore';
import { pooledReadingInWindow } from '../pipeline/stopPools';
import { departuresInWindow, forCrossMidnightWindow, keepingStartUpTrips } from '../pipeline/headway/windows';
import { closePairs, collapseBunched, departureMerge, gapFitsValue, heldToBestPart, pooledListIsEven, rangeLowEnd } from '../shared/combinedService';
import { middleOrAverageWait } from '../shared/segmentStats';
import { isRiderMeaningfulGap } from '../shared/unevenGap';
import { runningTimeSummary, runsRange } from '../pipeline/runningTime';
import { agencyNames } from '../shared/agencyName';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { serviceClock } from './atlasData/serviceSpan';
import type { VisitsAt } from './atlasData/stretchRuns';
import { closestNamesIn, currentStore, routeLongNames, findRoute } from './atlasData';
import { routeLabels } from '../shared/format';
import { inputError } from '../shared/mcpInputError';
import { cutList } from './toolHelpers.js';
import { isNightBreak } from './windowEdges';

export { runningTimeSummary, runsRange };
/** How near a stop on another agency must be to the matched stops to count as the same place: a short walk. */
const SAME_PLACE_METRES = 500;
/** Shard reads one answer may make: the hosted server allows 50 reads a call, and the stops and index take some. The transfer
 *  tools read the same limit (CIV-4827). */
export const MAX_SHARD_READS = 30;

/**
 * CIV-5418's words, "while that route is running" (#2136): a route's own wait holds the combined figure unless riders wait too
 * long for it (gapFitsValue) while the route isn't running, outside its first to last departure.
 */
function waitWhileRunning(all: readonly number[], list: readonly number[], start: number, end: number): number | null {
  const wait = pooledReadingInWindow(list, start, end).value;
  if (wait == null) return null;
  const inside = (times: readonly number[]) => times.filter(t => t >= start && t <= end).sort((a, b) => a - b);
  const own = inside(list), merged = inside(all), first = own[0], last = own[own.length - 1];
  const longest = Math.max(0, ...merged.slice(1).map((t, i) => merged[i] >= first && t <= last ? 0 : t - merged[i]));
  return gapFitsValue(longest, wait) ? wait : null;
}

/**
 * CIV-7296: the waits between the trips counted in a window, in order. Never the one before the first of them (CIV-4372). The one from the last to the
 * first bus after these hours is among them only where the reading's own words name a wait longer than the rest, since that is the one they name
 * (Strategy, 2026-12-27): TTC 8693 read "waits up to 85 min" beside a longest wait of 30. An early bus Overnight's figure leaves out (withoutStartUpTrips) still counts: it runs.
 */
function waitsBetweenTrips(starts: number[], start: number, end: number, words = ''): Array<{ minutes: number; from: number; to: number }> {
  const read = (withNext: boolean) => keepingStartUpTrips(() => departuresInWindow(starts, start, end, withNext));
  const list = read(false), last = list[list.length - 1], waits = list.slice(1).map((to, i) => ({ minutes: Math.round(to - list[i]), from: list[i], to }));
  const named = Math.max(0, ...[...words.matchAll(/(\d+) min/g)].map(m => Number(m[1]))), next = read(true).find(t => t > last && t >= end);
  return next != null && named > Math.max(0, ...waits.map(w => w.minutes)) ? [...waits, { minutes: Math.round(next - last), from: last, to: next }] : waits;
}

/**
 * How often any of the departures leaves in a window, by the rule Atlas combines trips at a stop with (trips leaving in the same minute count as one; every other trip counts,
 * CIV-5146).
 * Uneven combined trips read as the stops read them (#1667, CIV-53; #2009): the typical wait to the longest gap, in the one range rule's
 * words, and only the longest gap where that rule shows no range.
 */
export function combinedReading(starts: number[], start: number, end: number, parts?: ReadonlyMap<string, number[]>) {
  const r = pooledReadingInWindow(starts, start, end);
  // #1686 (CIV-5404): adding a route's trips can't make anyone wait longer, so the combined wait is held to the best route's
  // own even wait (heldToBestPart, the map's shared-stretch rule): Halifax 29 every 15 read "uneven: waits up to 19" merged.
  // #2136 (CIV-5418's words, "while that route is running"): a route holds it only where no wait outside its own hours is too long for its
  // figure. GO 71's departures at 9:08, 9:13 and 9:18 PM read "every 5" for all of 7-11 PM.
  // CIV-6918: where an uneven list's range starts, one reading for the held line and the unheld one, from the departures the wait
  // itself is read from (Overnight's list ends with the 6 AM bus).
  const list = departuresInWindow(starts, start, end, true);
  const low = r.value == null && r.typical != null ? rangeLowEnd(r.typical, list.slice(1).map((t, i) => t - list[i])) : null;
  const own = parts ? [...parts].map(([route, list]) => ({ route, wait: waitWhileRunning(starts, list, start, end) })) : [];
  const held = heldToBestPart(r.value ?? r.worstWait ?? null, own.map(p => p.wait));
  if (held.fromPart && held.wait != null) {
    const { trips, departures } = departureMerge(starts, start, end);
    const route = own.find(p => p.wait === held.wait)!.route;
    // A range ("every 13–25") keeps its shorter end and only its longer end is held ("every 13–19"), read by the shared
    // display rule (frequencyText): the merged trips do come that often at times, so a flat "every 19" would read worse.
    const best = Math.round(held.wait), usual = r.value == null && r.typical != null ? Math.round(r.typical) : null;
    const ranged = (from: number | null) => frequencyShown(from, best)?.top != null, fits = (wait: number) => gapFitsValue(r.worstWait!, wait);
    // CIV-6859 (Strategy, 2026-12-23): where that leaves a real wait too long for the usual one unsaid, give both, neither held: Vail's Golden Peak,
    // weekday evening, read "every 18 min" with nothing boarding from 8:52 to 10:42 PM. CIV-6918: also where a range's held end hides one
    // (CTA Halsted & Madison, weekday late: "every 12–18" with a 29 min wait).
    if (usual != null && usual <= best && r.worstWait != null && (!fits(best) || (!fits(usual) && !(ranged(low) && ranged(usual))))) {
      // CIV-7043 (Strategy, 2026-12-24): "usually" only where most waits are close to that one, by the shared uneven-gap test read either way: STO's
      // de la Cité-des-Jeunes / du Quartz, weekday 3 to 7 PM, waits 44, 26, 5, 25, 4, 29, 22 and 6 min and read "usually every 24".
      const typical = middleOrAverageWait(list) ?? usual, kept = collapseBunched(list), waits = kept.slice(1).map((t, i) => t - kept[i]);
      if (waits.filter(w => !isRiderMeaningfulGap(Math.max(w, typical), Math.min(w, typical))).length * 2 > waits.length) return { trips, departures, every: MCP_ANSWER_NOTES.usualAndLongest(typical, r.worstWait) };
      // Overnight's trips counted as its waits read them: a 5:10 AM bus is among them.
      const counted = departureMerge(forCrossMidnightWindow(starts, end), start, end), between = waitsBetweenTrips(starts, start, end).map(w => w.minutes);
      return { trips: counted.trips, departures: counted.departures, every: MCP_ANSWER_NOTES.waitsFromTo(MCP_ANSWER_NOTES.tripsOrDepartures(counted.trips, counted.departures), Math.min(...between), Math.max(...between)) };
    }
    // CIV-6918 (Strategy, 2026-12-23): where the new low end shows no range, the line reads from the usual wait, never the held one alone:
    // TTC McCowan at Milner, weekday PM peak, comes every 4 min, and the held route alone every 8.
    const every = ranged(low) ? frequencyText(low, best) : usual != null && usual < best ? frequencyText(usual, best) : headwayEvery(best);
    return { trips, departures, every, heldToRoute: route, note: MCP_ANSWER_NOTES.combinedHeldToRoute(route) };
  }
  // #2026: departures is the count after the merge, the same list the wait is read from; trips is every trip listed.
  const { trips, departures: n } = departureMerge(starts, start, end);
  const uneven = r.worstWait == null ? null
    : frequencyShown(low, r.worstWait)?.top != null ? frequencyText(low, r.worstWait)
    : `uneven: waits up to ${headwayAmount(r.worstWait)}`;
  // Atlas-Internal#1569: Dufferin Station southbound, 68 departures in 6 hours read every 7 (pairs 2 minutes apart), and a
  // reader divided the hours by the departures (every 5). Said only where that division gives a shorter wait than the reading.
  const pairs = closePairs(starts, start, end) > 0 && r.value != null && n > 0 && Math.round(r.value) > Math.round((end - start) / n);
  return { trips, departures: n, every: r.value != null ? headwayEvery(Math.round(r.value)) : uneven ?? (n ? 'too few trips for a regular frequency' : 'no trips'), ...(pairs ? { note: MCP_ANSWER_NOTES.closePairs } : {}) };
}
export { departureMerge };
/**
 * CIV-7296 (Strategy, 2026-12-24): the longest real wait between two trips in a window, with the times it runs between, whether or not
 * the reading is held to one route: Tahoe 50 and 51 read "every 30" with nothing from 8:52 to 9:38 PM.
 * One that may be the night (buses at 5:55 and 7:30 AM are a real 95-minute wait too) is named, and the next longest never given in its place.
 */
export function longestWaitIn(starts: number[], start: number, end: number, words = ''): { longestWaitMinutes?: number; longestWaitBetween?: string; nightBreak?: string } {
  const [longest] = waitsBetweenTrips(starts, start, end, words).sort((a, b) => b.minutes - a.minutes);
  const clock = (t: number) => clockTime(t % MINUTES_PER_DAY);
  if (longest && isNightBreak(longest.from, longest.to)) return { nightBreak: MCP_ANSWER_NOTES.nightBreak(clock(longest.from), clock(longest.to)) };
  return longest ? { longestWaitMinutes: longest.minutes, longestWaitBetween: `${clock(longest.from)} and ${clock(longest.to)}` } : {};
}
/**
 * Strategy, 2026-12-25: beside a gap named as what may be the night break, the wait's words come from the other gaps only: OC Transpo 1174 read "waits
 * up to 139 min", the night itself. "Usually" only where they pass the settled evenness test
 * (Strategy, 2026-12-27: LA Metro's Wilshire/Western, 7 PM to 8 AM, read "usually every 7 min" with evening trains every 20), else the trips and those waits.
 */
function besideNightBreak(starts: number[], start: number, end: number, words: string): ReturnType<typeof combinedReading> {
  // Only the one gap named is left out: a second long one near the night (5:50 to 7:40 AM, after 1:00 to 5:50) is a wait like the others.
  const all = waitsBetweenTrips(starts, start, end, words), night = Math.max(...all.map(w => w.minutes)), named = all.findIndex(w => w.minutes === night);
  const others = all.filter((_, i) => i !== named).map(w => w.minutes), waits = [...others].sort((a, b) => a - b);
  const { trips, departures } = departureMerge(forCrossMidnightWindow(starts, end), start, end);
  if (waits.length < 2) return { trips, departures, every: 'too few trips for a regular frequency' };
  // The two sides of the night joined, so the usual wait is the shared one (the middle or the average, whichever is longer): buses 1 and 14 min apart in turn aren't every 1.
  const joined = others.reduce((times, w) => [...times, times[times.length - 1] + w], [0]);
  const typical = middleOrAverageWait(joined)!, longest = waits[waits.length - 1];
  const usual = pooledListIsEven(longest, waits.reduce((sum, w) => sum + w, 0) / waits.length, typical);
  return { trips, departures, every: usual ? MCP_ANSWER_NOTES.usualWait(typical) : MCP_ANSWER_NOTES.waitsBesideNight(MCP_ANSWER_NOTES.tripsOrDepartures(trips, departures), waits[0], longest) };
}
const withLongest = (starts: number[], start: number, end: number, parts?: ReadonlyMap<string, number[]>) => {
  const reading = combinedReading(starts, start, end, parts), longest = longestWaitIn(starts, start, end, reading.every);
  if (longest.nightBreak) return { reading: besideNightBreak(starts, start, end, reading.every), longest };
  // Two trips have one wait, which their times say already: KATS, 7 to 8 AM, gave "longest wait 5 min" with the next bus 55 minutes on.
  if (reading.departures === 2) return { reading, longest: {} as ReturnType<typeof longestWaitIn>, apart: longest.longestWaitMinutes };
  return { reading: rangeToLongest(reading, starts, start, end, longest.longestWaitMinutes), longest };
};
/**
 * Strategy, 2026-12-27: a range ends at the longest wait (Ryan's #1667), never at a route's own where the reading is held to one: KATS 2 and 5, 9 AM to 3 PM,
 * read "every 34–75 min" beside a longest wait of 115. Too wide a range, by the range rule, gives the trips and their waits. Nothing is held then, so no route is named.
 */
function rangeToLongest(reading: ReturnType<typeof combinedReading>, starts: number[], start: number, end: number, longest: number | undefined): ReturnType<typeof combinedReading> {
  const range = 'heldToRoute' in reading ? /^every (\d+)\u2013(\d+) min$/.exec(reading.every) : null;
  if (!range || longest == null || longest <= Number(range[2])) return reading;
  const { trips, departures } = reading, low = Number(range[1]);
  const shortest = Math.min(...waitsBetweenTrips(starts, start, end).map(w => w.minutes));
  return { trips, departures, every: frequencyShown(low, longest)?.top != null ? frequencyText(low, longest) : MCP_ANSWER_NOTES.waitsFromTo(MCP_ANSWER_NOTES.tripsOrDepartures(trips, departures), shortest, longest) };
}
/** Every route's trips read together, with the longest real wait and its times (CIV-7296): what combined_frequency gives. */
export const combinedWithLongest: typeof combinedReading = (starts, start, end, parts) => {
  const { reading, longest } = withLongest(starts, start, end, parts);
  return { ...reading, ...longest };
};
/** One route's own reading: as combinedReading, but a gap that may be its night break is named as that, never as its wait (OC Transpo 12, midnight to 6 AM: "waits up to 139 min"). */
export const routeReading: typeof combinedReading = (starts, start, end) => {
  const { reading, longest: { nightBreak } } = withLongest(starts, start, end);
  return nightBreak ? { ...reading, nightBreak } : reading;
};
/** The same for a stop, whose answer lists every side and part of the day: the minutes only, as the times grew it by 8%, not 4%. */
const stopReading: typeof combinedReading = (starts, start, end, parts) => {
  const { reading, longest: { longestWaitMinutes, nightBreak }, apart } = withLongest(starts, start, end, parts);
  if (apart != null && reading.every.startsWith('too few')) return { ...reading, every: MCP_ANSWER_NOTES.twoTripsApart(MCP_ANSWER_NOTES.tripsOrDepartures(reading.trips, reading.departures), apart) };
  return { ...reading, ...(longestWaitMinutes != null ? { longestWaitMinutes } : {}), ...(nightBreak ? { nightBreak } : {}) };
};
/** #2026: the leaveTogether line for one window, whose counts add up: tripsListed − departuresCountedAsOne = departures. */
export function leaveTogether(window: string, starts: number[], start: number, end: number) {
  const m = departureMerge(starts, start, end);
  return { window, tripsListed: m.trips, sameMinute: m.sameMinute, departuresCountedAsOne: m.sameMinute, departures: m.departures };
}
export const LEAVE_TOGETHER_NOTE = `tripsListed is every route's trips added up. Trips leaving the same minute (sameMinute) count as one departure; every other trip counts. That leaves departures, the combined count the wait is read from: tripsListed − departuresCountedAsOne = departures. So the combined wait can read longer than the trips listed.`;

/** A short label for an agency in a list of several: its short name, never a city (CIV-4003). */
export const agencyLabel = (name: string) => agencyNames(name).name;
/** A route named with its agency, without repeating a word ("LA Metro" and "Metro E Line": "LA Metro E Line"). */
export function withAgency(label: string, route: string): string {
  const last = label.split(' ').pop()!;
  return route.toLowerCase().startsWith(`${last.toLowerCase()} `) ? `${label} ${route.slice(last.length + 1)}` : `${label} ${route}`;
}

const placeOf = (s: McpStop) => s.parent ?? s.id;
type StopMatch = (stops: McpStop[], query: string) => McpStop[];
// #2245 (CIV-4383): a platform's "towards" clause names where its trains go, not where it is: TTC's "Union Station -
// Northbound Platform Towards Vaughan Metropolitan Centre" matched a trip to Vaughan Metropolitan Centre.
const placeText = (name: string) => ` ${stopMatchText(name).replace(/ towards? .*$/, '')} `;
// Whole words only (#2010): "Finch" matched "Martin Grove Rd / Goldfinch Pl". #2241 (CIV-4379): stops named exactly the
// query come first, so CTA "O'Hare" reads O'Hare, not Damen-O'Hare (reached first, so every trip ended there at 8 min).
export const named: StopMatch = (stops, query) => {
  const want = stopMatchText(query), q = ` ${want} `;
  const exact = stops.filter(s => stopMatchText(s.name) === want);
  if (!exact.length) return stops.filter(s => placeText(s.name).includes(q));
  // #1624 (CIV-5427): a station's name is all of it: TTC "Lawrence West Station" matched one stop of that name (2 early
  // trips on the 52) and left out "Lawrence West Station at Bus Bay 5" (74). Its bays and platforms, named for it and within
  // a station's spread of the stop named exactly, are read with it.
  if (!STATION_KIND_WORDS.has(want.split(' ').pop() ?? '')) return exact;
  const bays = stops.filter(s => !exact.includes(s) && stopMatchText(s.name).startsWith(`${want} `)
    && exact.some(e => metresBetween({ lat: s.lat, lon: s.lon }, { lat: e.lat, lon: e.lon }) <= STATION_STOPS_MAX_APART_M));
  return [...exact, ...bays];
};
// CIV-4379: every word of the query as a whole word, in any order: Calgary "Brentwood Station" reads "Brentwood LRT
// Station", which the phrase match misses (it found only a bus stop "S. of Brentwood Station", with no CTrain trip).
export const namedByWords: StopMatch = (stops, query) => {
  const words = stopMatchText(query).split(' ').filter(Boolean);
  const hits = words.length ? stops.filter(s => { const n = placeText(s.name); return words.every(w => n.includes(` ${w} `)); }) : [];
  // CIV-7436: the names people use that differ by a word, as the other stop tools read them.
  return hits.length ? hits : commonStopNames(stops, query);
};
/** The stops nearer to `own` points than to `other` points (the other end of a trip). */
export const nearerTo = (stops: McpStop[], own: ReadonlyArray<{ lat: number; lon: number }>, other: ReadonlyArray<{ lat: number; lon: number }>) => {
  const closest = (s: McpStop, pts: ReadonlyArray<{ lat: number; lon: number }>) => Math.min(...pts.map(p => metresBetween(p, { lat: s.lat, lon: s.lon })));
  return other.length ? stops.filter(s => closest(s, own) < closest(s, other)) : stops;
};
const near = (stops: McpStop[], points: ReadonlyArray<{ lat: number; lon: number }>) => stops.filter(s => points.some(p => metresBetween(p, { lat: s.lat, lon: s.lon }) <= SAME_PLACE_METRES));

/**
 * Atlas-Internal#2072: the matched stops within a short walk of a stop named exactly the query, where any feed has one. Sound
 * Transit's "Westlake" is the downtown station, while King County Metro's stops holding the word run 3 km up Westlake Ave N.
 */
export const atNamedPlace = (matched: McpStop[], exact: McpStop[]) => (exact.length ? near(matched, exact) : matched);

/** One side of the street or platform at a stop: its most common destinations and every departure from it, in minutes. */
/** byRoute (#1686, CIV-5404): each route's own starts here, so the every-route reading is held to the best route's own wait at this stop. */
/** One departure for a count split by direction (directionSplit). */
export interface DirectionTrip { route: string | null; start: number; direction?: number; towards: string }

export interface StopDepartures {
  towards: string[]; starts: number[]; byRoute?: ReadonlyMap<string, number[]>;
  /** CIV-7045: each departure's route, its direction in the timetable and where it goes, so a count over both directions says so. */
  trips?: ReadonlyArray<DirectionTrip>;
  /** CIV-6221: the side's first or last departure, the times the answer gives (stopSideSpan), is one Atlas worked out. */
  estimated?: true;
}

/**
 * #2184: a departure's destination through the cards' cleanup with its own route's name (so "36 Finch West Station" and
 * "West: Finch West Station" read as one), cleaned before counting; a headsign that only repeats the route names nothing.
 */
export function towardsOfDeparture(headsign: string | null, route: string | null, longName: string | null = null): string {
  if (!headsign?.trim()) return '';
  const short = route ?? '';
  // CIV-5143: with the route's full name too, so a loop whose headsign is that name (Bangor's O) names no destination, as on the card.
  if (branchRepeatsRouteName(headsign, short, longName)) return '';
  return branchPlaceName(headsign, short, longName) || feedPlaceName(headsign);
}

/** The most common of the names (a stop side's destinations), most common first, at most `n`. */
export function mostCommon(names: Iterable<string>, n = 4): string[] {
  const count = new Map<string, number>();
  for (const name of names) if (name) count.set(name, (count.get(name) ?? 0) + 1);
  return cutList([...count.entries()].sort((a, b) => b[1] - a[1]), n, e => e[1]).rows.map(([name]) => name);
}

/** CIV-3571 (#2044): a route's first departure on a day type from the published timetable, or null (see firstDepartureOf), whether it may be the night before's tail (CIV-3629), and the day's first start after that tail (CIV-3935). */
export async function routeFirstDeparture(slug: string, routeIds: readonly string[], day: DayType): Promise<{ first: number | null; mayBeNightTail: boolean; dayFirst: number | null }> {
  const index = (await currentStore().timetableIndex?.(slug)) ?? null;
  return index
    ? { first: firstDepartureOf(index, routeIds, day), mayBeNightTail: firstStartMayBeNightTail(index, routeIds, day), dayFirst: dayFirstStartOf(index, routeIds, day) }
    : { first: null, mayBeNightTail: false, dayFirst: null };
}

/** CIV-6783: the route's first full-route buses the timetable bears out (fullRouteFirstsOf), on the routes read that way (readsFullRouteFirst); null on any other, or without a timetable. */
export async function routeFullFirsts(slug: string, routeIds: readonly string[], day: DayType, firsts: ReadonlyMap<number, number | null> | null): Promise<FullRouteFirsts | null> {
  if (!readsFullRouteFirst(slug, routeIds)) return null;
  const index = (await currentStore().timetableIndex?.(slug)) ?? null;
  return index && fullRouteFirstsOf(index, routeIds, day, firsts);
}

/** CIV-6937: the line's and directions' firsts past its short trips (firstsPastShortTrips); null where the line's first isn't one (laterFirsts), the timetable doesn't bear it out, or there is none. */
export async function routeFirstsPastShortTrips(slug: string, r: { routeIds: readonly string[]; laterFirsts?: ReadonlyArray<[number, number]>; rowFirsts?: RowFirsts }, day: DayType): Promise<FullRouteFirsts | null> {
  if (!r.laterFirsts?.length && !r.rowFirsts) return null;
  const index = (await currentStore().timetableIndex?.(slug)) ?? null;
  // CIV-6956: a direction's own short first is put right before the line is read against it.
  if (!index) return null;
  const lone = r.rowFirsts ? firstsPastLoneShortTrips(index, r.routeIds, day, r.rowFirsts) : null;
  if (lone?.moved?.size || !r.laterFirsts?.length) return lone;
  const later = firstsPastShortTrips(index, r.routeIds, day, new Map(r.laterFirsts));
  return later ? { ...later, stuck: lone?.stuck, stuckLine: lone?.stuckLine } : lone;
}

/** CIV-5103 (#1576): every trip start of a route on a day type by headsign, for each direction's first; null without a timetable. */
export async function routeStartsByHeadsign(slug: string, routeIds: readonly string[], day: DayType): Promise<Map<string, number[]> | null> {
  const index = (await currentStore().timetableIndex?.(slug)) ?? null;
  return index ? dayStartsByHeadsignOf(index, routeIds, day) : null;
}

/** #1595 (CIV-5164): every trip start of a route on a day type by the trip's direction; null without a timetable, or one built before trips carried it. */
export async function routeStartsByDirection(slug: string, routeIds: readonly string[], day: DayType): Promise<Map<number, number[]> | null> {
  const index = (await currentStore().timetableIndex?.(slug)) ?? null;
  return index ? dayStartsByDirectionOf(index, routeIds, day) : null;
}

/**
 * CIV-4813: every trip start of a route on a day type from the published timetable, both directions together, sorted; null
 * when the agency has no timetable here. route_standards reads its first and last waits from these.
 */
export async function routeTripStarts(slug: string, routeIds: readonly string[], day: DayType): Promise<number[] | null> {
  const index = (await currentStore().timetableIndex?.(slug)) ?? null;
  return index ? dayStartsOf(index, routeIds, day).sort((a, b) => a - b) : null;
}

/** CIV-7471: a route's trips on a day with their direction, length and ends (routeDayTrips), and the places the ends stand for; null without a timetable that holds them. */
export async function routeTripsByEnds(slug: string, routeIds: readonly string[], day: DayType): Promise<{ trips: RouteDayTrip[]; ends: NonNullable<TimetableIndex['ends']> } | null> {
  const index = (await currentStore().timetableIndex?.(slug)) ?? null, trips = index && routeDayTrips(index, routeIds, day);
  return trips && index.ends ? { trips, ends: index.ends } : null;
}

/**
 * CIV-3264 (#1971): every departure from the stops with this exact name, one entry per place (a side of the street, or a
 * station), from the published timetable, so both servers give stop_frequency's every-route reading. Null when the agency
 * has no timetable yet or no departures there.
 */
/** Each route's starts in one list of departures (a departure with no route is left out). */
function startsByRoute(deps: ReadonlyArray<{ route?: string | null; start: number }>): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const d of deps) if (d.route) (out.get(d.route) ?? out.set(d.route, []).get(d.route)!).push(d.start);
  return out;
}
/** CIV-6221: whether a departure at the earliest or latest start in the list, the two times a stop side's answer gives, is an estimated one. */
function endsEstimated(deps: ReadonlyArray<{ start: number; estimated?: true }>): boolean {
  if (!deps.length) return false;
  const lo = Math.min(...deps.map(d => d.start)), hi = Math.max(...deps.map(d => d.start));
  return deps.some(d => d.estimated && (d.start === lo || d.start === hi));
}
export async function departuresAtStop(slug: string, stopName: string, day: DayType, stopId?: string | null, onlyRoutes?: readonly string[] | null, stopIds?: readonly string[] | null): Promise<StopDepartures[] | null> {
  const raw = await rawDeparturesAtStop(slug, stopName, day, stopId, onlyRoutes, stopIds);
  const longNames = raw ? await routeLongNames(slug) : null;
  const towards = (d: { headsign: string | null; route: string | null }) => towardsOfDeparture(d.headsign, d.route, d.route ? longNames?.get(d.route) ?? null : null);
  const out = raw?.map(deps => ({ towards: mostCommon(deps.map(towards)), starts: deps.map(d => d.start), byRoute: startsByRoute(deps), trips: deps.map(d => ({ route: d.route, start: d.start, direction: d.direction, towards: towards(d) })), ...(endsEstimated(deps) ? { estimated: true as const } : {}) })).filter(e => e.starts.length);
  return out?.length ? out : null;
}

/**
 * CIV-6045: the route names an agency's published timetable holds, each by its name and by its route ID, or null with no
 * timetable. Atlas-Internal#2078: a route with no short name is its ID on the stop card (Washington State Ferries "37") and
 * its long name in the timetable ("Bainbridge Island ↔ Seattle"). A name always wins over another route's ID.
 */
export async function timetableRouteNames(slug: string): Promise<ReadonlyMap<string, string> | null> {
  const index = (await currentStore().timetableIndex?.(slug)) ?? null;
  return index && new Map([...index.routes.map(([id, name]) => [id, name] as const), ...index.routes.map(([, name]) => [name, name] as const)]);
}

/** departuresAtStop's own read, before it keeps only each side's destinations and minutes: every departure with its feed headsign and route (CIV-4789 keeps one direction's by headsign). */
export async function rawDeparturesAtStop(slug: string, stopName: string, day: DayType, stopId?: string | null, onlyRoutes?: readonly string[] | null, stopIds?: readonly string[] | null): Promise<Array<Array<{ start: number; headsign: string | null; route: string | null; direction?: number; estimated?: true }>> | null> {
  const store = currentStore();
  const index = (await store.timetableIndex?.(slug)) ?? null;
  if (!index || !store.timetableShard) return null;
  const want = stopMatchText(stopName);
  // #2181: with a stop ID, only that one stop (one side of the street), not every stop of its name.
  // CIV-5288 (#1647): with the stops the answer matched (a station's bays and platforms, "Kipling Station at Bus Bay 2"), those
  // stops: matching their name again found none at TTC Kipling and Vaughan Metropolitan Centre, so no combined figure.
  const ids = stopIds?.length ? new Set(stopIds) : null;
  const allStops = (await store.stops(slug)) ?? [];
  const at = allStops.filter(s => stopId ? s.id === stopId : ids ? ids.has(s.id) : stopMatchText(s.name) === want);
  const places = [...new Set(at.map(placeOf))];
  // #2227: a place is the parent station, which can hold other platforms (TTC Union's streetcar platform sits under the
  // station with the subway), so only the matched stops' own routes count; #2228: with a route asked for, only that route.
  // #2330: a route asked for that doesn't stop here reads nothing, never every route at the stop.
  if (onlyRoutes && !onlyRoutes.length) return null;
  const routes = new Set(onlyRoutes ?? at.flatMap(s => s.routeIds));
  const routeIds = routes.size ? routes : null;
  const shards = [...new Set(places.map(p => shardFor(index, p)))];
  if (!places.length || shards.length > MAX_SHARD_READS) return null;
  const loaded = new Map(await Promise.all(shards.map(async n => [n, (await store.timetableShard!(slug, n)) ?? {}] as const)));
  // CIV-4513 (#2315): where the station has several child stops, a matched stop reads its own visits (its bay or platform,
  // filed in the station's shard under its stop id), so Ossington's northbound Bay 2 never pools the southbound bays.
  const keyOf = (s: McpStop) => (s.parent && loaded.get(shardFor(index, s.parent))?.[s.id] ? s.id : placeOf(s));
  // CIV-5928 (Atlas-Internal#1786): where the station's stops are filed one by one, a stop with no visits of its own (OC Transpo's old
  // "HURDMAN D" id beside the one in use) has no departures; read as the whole station it counted the route a second time.
  const filedByStop = new Set(allStops.filter(s => s.parent && loaded.get(shardFor(index, s.parent))?.[s.id]).map(s => s.parent));
  const allKeys = [...new Set(at.filter(s => !s.parent || !filedByStop.has(s.parent) || keyOf(s) === s.id).map(keyOf))];
  // Atlas-Internal#2116: a station's own record holds its platforms' visits too (Sound Transit's Westlake: C03 beside 1108 and
  // 1121), so where a matched platform reads its own, the station's is left out, or every train counts twice.
  const readByPlatform = new Set(at.filter(s => s.parent && keyOf(s) === s.id).map(s => s.parent));
  const keys = allKeys.filter(k => !readByPlatform.has(k));
  const visitsAt = (k: string) => { const s = at.find(x => x.id === k && x.parent); return loaded.get(shardFor(index, s ? s.parent! : k))?.[k]; };
  const out = keys.map(p => departuresFrom(index, visitsAt, [p], day, routeIds)).filter(deps => deps.length);
  return out.length ? out : null;
}

/** CIV-7070: the routes' trips that day someone can board, each with its direction and the place it is first boarded at, and a reader of names and visits. */
async function originsOf(slug: string, routeIds: readonly string[], day: DayType, nameOf: (stopId: string) => string | null) {
  const store = currentStore(), index = (await store.timetableIndex?.(slug)) ?? null;
  const { tripDirections, tripFrom, fromPlaces } = index ?? {};
  if (!index || !tripDirections || !tripFrom || !fromPlaces || !store.timetableShard) return null;
  const stops = (await store.stops(slug)) ?? [], shut = noPickupOf(index);
  return {
    index,
    trips: index.trips.flatMap((t, i) => (t[2] & DAY_BIT[day] && routeIds.includes(index.routes[t[0]][0]) && tripFrom[i] >= 0 ? [{ i, dir: tripDirections[i], from: fromPlaces[tripFrom[i]] }] : [])),
    // A place is a station or a stop of its own; the route's own stop names may hold only the station's bays, or neither.
    placeName: (place: string): string | null => nameOf(place)
      ?? stops.find(s => s.id === place)?.name ?? stops.filter(s => s.parent === place).map(s => nameOf(s.id) ?? s.name)[0] ?? null,
    placeOf: (stopId: string): string => stops.find(s => s.id === stopId)?.parent ?? stopId,
    // Each trip's calls there that someone can board: its last stop, and one that only lets people off, are no departure.
    visitsAt: async (place: string) => visitsOf(((await store.timetableShard!(slug, shardFor(index, place))) ?? {})[place]).filter(v => v.pos < index.trips[v.trip][3] - 1 && !shut?.get(v.trip)?.has(v.pos)),
  };
}

/** CIV-7752: the day whose file holds a day's buses after midnight, where they are written as 0:xx: a weekday stands for its own next morning (CIV-7522). */
export const dayAfter = (day: DayType): DayType => (day === 'Saturday' ? 'Sunday' : 'Weekday');

/** When each direction's trips set off the day before, whose last buses this day's file starts with; null where the timetable has no service that day. */
export async function startsDayBefore(slug: string, routeIds: readonly string[], day: DayType): Promise<Map<number, number[]> | null> {
  const before = day === 'Sunday' ? 'Saturday' : 'Weekday', index = (await currentStore().timetableIndex?.(slug)) ?? null;
  return index?.trips.some(t => t[2] & DAY_BIT[before]) ? routeStartsByDirection(slug, routeIds, before) : null;
}

/** CIV-7752: the routes' trips on the day after; null where the timetable has no service that day. */
async function nextNightOf(slug: string, routeIds: readonly string[], day: DayType, index: TimetableIndex) {
  if (!index.trips.some(t => t[2] & DAY_BIT[dayAfter(day)])) return null;
  return (await originsOf(slug, routeIds, dayAfter(day), () => null))?.trips ?? [];
}

/** These trips, each with its call at every place one of them starts. */
async function originTrips(read: NonNullable<Awaited<ReturnType<typeof originsOf>>>, trips: ReadonlyArray<{ i: number; dir: number; from: string; next?: boolean }>): Promise<Array<OriginTrip & { dir: number; i: number; next?: boolean }>> {
  const at = new Map<number, Map<string, { pos: number; dep: number }>>(trips.map(t => [t.i, new Map()]));
  for (const [place, visits] of await Promise.all([...new Set(trips.map(t => t.from))].map(async p => [p, await read.visitsAt(p)] as const))) for (const v of visits) {
    const own = at.get(v.trip), seen = own?.get(place);
    // Its own first place: the first visit there is the boarding one (tripOrigins).
    if (own && (!seen || v.pos < seen.pos)) own.set(place, { pos: v.pos, dep: v.dep });
  }
  return trips.flatMap(t => (at.get(t.i)!.has(t.from) ? [{ ...t, stops: read.index.trips[t.i][3], at: at.get(t.i)! }] : []));
}

/** CIV-7740: a trip as the line's hours read it: when it leaves the first stop people can board at, when it ends, its stops, and whether it runs only part of the route or the whole of it (a short branch does neither). */
export interface BoardableTrip { dir: number; start: number; end: number; stops: number; part: boolean; whole: boolean }

/** CIV-7740: the routes' trips that day someone can board, and when every trip runs, one that takes no riders too; null where the timetable can't say, or files some of the route's trips that day under another of its IDs. */
export async function boardableTrips(slug: string, routeIds: readonly string[], day: DayType): Promise<{ boardable: BoardableTrip[]; runs: Array<[start: number, end: number]> } | null> {
  const read = await originsOf(slug, routeIds, day, () => null);
  if (!read?.trips.length) return null;
  const { routes, trips } = read.index, names = new Set(routes.filter(([id]) => routeIds.includes(id)).map(([, name]) => name));
  const elsewhere = new Set(routes.flatMap(([id, name], i) => (names.has(name) && !routeIds.includes(id) ? [i] : [])));
  if (elsewhere.size && trips.some(t => t[2] & DAY_BIT[day] && elsewhere.has(t[0]))) return null;
  const kinds = partRouteTrips(read.index, routeIds, day);
  const runs = trips.flatMap(([route, , mask, , start, end]): Array<[number, number]> => (mask & DAY_BIT[day] && routeIds.includes(routes[route][0]) && start != null && end != null ? [[start, end]] : []));
  return { runs, boardable: (await originTrips(read, read.trips)).map(t => ({ dir: t.dir, start: t.at.get(t.from)!.dep, end: trips[t.i][5] ?? t.at.get(t.from)!.dep, stops: t.stops, part: kinds?.part.has(t.i) ?? false, whole: kinds?.whole.has(t.i) ?? false })) };
}

/** CIV-7070: route_frequency's directionSpans with first and last timed at one stop; as given where the timetable can't say. */
export async function spansAtOneStop(slug: string, routeIds: readonly string[], day: DayType, rows: RouteRows['rows'], spans: DirectionSpan[], nameOf: (stopId: string) => string | null, fullFirsts: FullRouteFirsts | null): Promise<DirectionSpan[]> {
  const read = spans.length ? await originsOf(slug, routeIds, day, nameOf) : null;
  if (!read) return spans;
  const next = await nextNightOf(slug, routeIds, day, read.index), calls = await originTrips(read, [...read.trips, ...(next ?? []).map(t => ({ ...t, next: true }))]);
  const trips = calls.filter(t => !t.next), early = next && calls.filter(t => t.next);
  // directionSpansFor's own order: the card rows' directions, by id.
  const dirs = [...new Set(cardRows(rows).map(p => Number(p.directionId ?? 0)))].sort((a, b) => a - b);
  const beforeStarts = await startsDayBefore(slug, routeIds, day);
  return spans.map((span, k) => {
    const own = trips.filter(t => t.dir === dirs[k]), before = beforeStarts && nightStartsAfter(beforeStarts.get(dirs[k]) ?? [], own.map(t => t.at.get(t.from)!.dep));
    return timedAtOneStop(span, own, read.placeName, fullFirsts?.byDirection.get(dirs[k]) ?? null, day === 'Weekday', early && nightTrips(own, early.filter(t => t.dir === dirs[k])), before);
  });
}

/**
 * CIV-7070: BranchStart from the timetable. Only where the trips that way ending at the branch's end are as many as the branch counts, so they are its own.
 * A trip that starts further back but calls at the stop named leaves it too: people can board there.
 */
export function branchStartsReader(slug: string, routeIds: readonly string[], day: DayType, nameOf: (stopId: string) => string | null): BranchStart {
  let origins: ReturnType<typeof originsOf> | undefined;
  return async (direction, end, count, kept) => {
    const read = await (origins ??= originsOf(slug, routeIds, day, nameOf)), { ends, tripEnds } = read?.index ?? {};
    if (!read || !ends || !tripEnds) return null;
    const place = read.placeOf(end), own = read.trips.filter(t => t.dir === direction && ends[tripEnds[t.i]]?.[1] === place);
    if (own.length !== count) return null;
    const trips = await originTrips(read, own), stop = kept ? read.placeOf(kept) : mostStartAt(trips), from = read.placeName(stop);
    if (!from) return null;
    const placeText = (n: string | null) => n && feedPlaceName(n);
    const call = new Set((await read.visitsAt(stop)).map(v => v.trip)), others = own.filter(t => !call.has(t.i));
    const starts = [...new Set(others.map(t => t.from))].map(p => ({ p, n: others.filter(t => t.from === p).length })).sort((a, b) => b.n - a.n);
    return { from, ...(others.length ? { startsNote: MCP_ANSWER_NOTES.branchStarts({ stop: feedPlaceName(from), leave: own.length - others.length, others: others.length, most: starts[0].n, at: placeText(read.placeName(starts[0].p)), tied: starts[1]?.n === starts[0].n }) } : {}) };
  };
}

/** CIV-6873: a reader of one route's trips at a stop, by direction, each stop read once; null with no timetable or no trip directions in it. */
export function routeVisitsReader(slug: string, day: DayType, routeIds: readonly string[]): VisitsAt {
  const read = new Map<string, Promise<Map<number, readonly [number, number]> | null>>();
  const visits = async (stopId: string, dirId: number) => {
    const store = currentStore();
    const index = (await store.timetableIndex?.(slug)) ?? null;
    if (!index?.tripDirections || !store.timetableShard) return null;
    const place = (await store.stops(slug))?.find(s => s.id === stopId)?.parent ?? stopId;
    const shard = await store.timetableShard(slug, shardFor(index, place));
    const at = shard?.[stopId] ?? shard?.[place] ?? [];
    const out = new Map<number, readonly [number, number]>();
    for (let i = 0; i < at.length; i += 4) {
      const trip = index.trips[at[i]];
      if (!trip || !(trip[2] & DAY_BIT[day]) || !routeIds.includes(index.routes[trip[0]][0]) || index.tripDirections[at[i]] !== dirId) continue;
      if (!out.has(at[i])) out.set(at[i], [at[i + 1], at[i + 2]]);
    }
    return out;
  };
  return (stopId, dirId) => {
    const key = `${dirId}|${stopId}`;
    if (!read.has(key)) read.set(key, visits(stopId, dirId));
    return read.get(key)!;
  };
}

/**
 * #2300 (CIV-4486): the answer key stop_frequency puts this reading under. With a route asked for it reads that route alone, so
 * it never goes out as "allRoutes", which an assistant read as every route at the stop (or quoted as the route's own figure).
 */
export const STOP_READING_KEY = { everyRoute: 'allRoutes', oneRoute: 'thisRoute' } as const;
export const stopReadingKey = (oneRoute: boolean) => oneRoute ? STOP_READING_KEY.oneRoute : STOP_READING_KEY.everyRoute;

/**
 * CIV-4449 (Atlas-Internal#1366): the destinations a stop's departures go to that no destination row names (RIPTA 20 at Elmwood & Reservoir:
 * one row every 30, the route's reading every 15), so the reading's faster figure can be checked against what it counts.
 */
export function destinationsWithoutRow(routes: readonly { destinations: readonly { towards: string | null }[] }[], stops: readonly StopDepartures[]): string[] {
  const named = new Set(routes.flatMap(r => r.destinations.map(d => d.towards)).filter((t): t is string => !!t).map(stopMatchText));
  return [...new Set(stops.flatMap(s => s.towards))].filter(t => t && !named.has(stopMatchText(t)));
}

/**
 * CIV-5197 (Atlas-Internal#1543): a start before the day's first period (6 AM) read on the period clock, as the stop card and
 * isHourInPeriod read it: Overnight (2-6 AM) is 26-30 h, so a 4:42 AM start counts there (Kingston 2 at St. Lawrence College:
 * the card's "1 trip from 4-5 AM" beside thisRoute's counts, which left it out and so read 31 against trip_time's 32).
 */
export const onPeriodClock = (start: number): number => (start < PERIOD_MINUTES[PERIOD_KEYS[0]].start ? start + MINUTES_PER_DAY : start);

/** CIV-5339: a stop side's combined reading in each part of the day it has departures in, by the part's label with its hours, on the period clock (onPeriodClock). */
const periodReadings = (starts: readonly number[], byRoute?: ReadonlyMap<string, number[]>, read = combinedReading) => TIME_PERIODS
  .map(p => [periodWithHours(p.key), read(starts.map(onPeriodClock), PERIOD_MINUTES[p.key].start, PERIOD_MINUTES[p.key].end,
    byRoute ? new Map([...byRoute].map(([r, list]) => [r, list.map(onPeriodClock)])) : undefined)] as const)
  .filter(([, r]) => r.departures > 0);

/**
 * CIV-5941 (Atlas-Internal#1744: MiWay 70, 71 and 108 at Kipling read as "morning only", since every row gave only its parts
 * of the day): a stop side's first and last departure of the service day, on the service clock (a GTFS time past midnight
 * reads "(after midnight)"), so the hours this stop is served are stated, not pieced together from the period rows.
 */
export function stopSideSpan(starts: readonly number[]) {
  if (!starts.length) return {};
  // Atlas-Internal#2087: a day's list can open with the night before's trips past midnight (CTA Brown Line at Clark/Lake, Sunday:
  // 12:45 AM, then the morning), by the same rule the route's own first trip is read by.
  const dayFirst = dayFirstAfterNightTail(starts);
  const night = dayFirst == null ? [] : starts.filter(t => t < dayFirst);
  return {
    firstDeparture: serviceClock(dayFirst ?? Math.min(...starts)), lastDeparture: serviceClock(Math.max(...starts)),
    ...(night.length ? { nightBefore: MCP_ANSWER_NOTES.stopNightBefore(night.length, serviceClock(Math.min(...night)), serviceClock(Math.max(...night))) } : {}),
  };
}

/** stop_frequency's every-route reading (CIV-2089): each side of the stop by part of the day, by the combined_frequency rule. */
/**
 * CIV-7045 (Atlas-Internal#2201; Strategy, 2026-12-23): how a count that covers both of a route's directions splits between them,
 * each with its own trips and where they go; null where they all run one way or the timetable gives no direction.
 */
export function directionSplit(trips: readonly DirectionTrip[]): string | null {
  const ways = new Map<number, DirectionTrip[]>();
  for (const t of trips) { if (t.direction == null) return null; (ways.get(t.direction) ?? ways.set(t.direction, []).get(t.direction)!).push(t); }
  if (ways.size < 2) return null;
  return MCP_ANSWER_NOTES.bothDirections([...ways.entries()].sort(([a], [b]) => a - b).map(([, ts]) => ({ trips: ts.length, towards: ts.every(t => t.towards) ? mostCommon(ts.map(t => t.towards)).join(' or ') : null })));
}

/** CIV-7045: a stop side whose trips of the one route run both ways says so, over the whole day. */
function sideSplit(s: StopDepartures): { directions?: string } {
  const split = s.trips ? directionSplit(s.trips) : null;
  return split ? { directions: split } : {};
}

export function allRoutesReading(stops: readonly StopDepartures[], oneRoute = false, countsOnly = false) {
  // #1558 (West Coast Express at Waterfront: the stop card's "every 35" beside this reading's "every 38" for the same trains):
  // where the card has the route's own row here, the one-route reading gives counts only, so the MCP says what the card says.
  if (countsOnly) return {
    stops: stops.map(s => ({ towards: s.towards, ...sideSplit(s), ...stopSideSpan(s.starts), periods: Object.fromEntries(periodReadings(s.starts).map(([label, { trips, departures }]) => [label, { trips, departures }])) })),
    rule: `Only this route's departures at this stop, one entry per side of the street or platform, with ${MCP_ANSWER_NOTES.stopSideSpan}: trips listed, and departures after counting trips in the same minute as one. How often it comes is the stop card's figure (routes[].destinations), the one the site shows: give that, never a frequency worked out from these counts.`,
  };
  return {
    stops: stops.map(s => ({
      // CIV-2915: destinations in normal case, as everywhere else. #2178: through the cards' cleanup ("West: Downtown Los
      // Angeles" reads "Downtown Los Angeles"); several routes share a stop, so no one route's number is stripped.
      towards: s.towards,
      ...(oneRoute ? sideSplit(s) : {}),
      ...stopSideSpan(s.starts),
      // #1686 (CIV-5404): every route together is held to the best route's own departures at this stop (never its card row,
      // which may be read at the route's measuring stop: Queen/Spadina's 501 row says 9, its departures here read 10).
      periods: Object.fromEntries(periodReadings(s.starts, !oneRoute && s.byRoute && s.byRoute.size > 1 ? s.byRoute : undefined, oneRoute ? combinedReading : stopReading)),
    })),
    // #2228: with a route asked for, the reading is that route's alone, and says so.
    rule: `${oneRoute ? 'Only this route' : 'Every route leaving this stop together'}, the way combined_frequency counts them: departures in the same minute count as one, so the combined wait can read longer than the trips listed.${oneRoute ? '' : ` ${MCP_ANSWER_NOTES.longestWait}`} One entry per side of the street or platform (towards: its most common destinations), since each is its own place to board, with ${MCP_ANSWER_NOTES.stopSideSpan}.`,
  };
}

/** An agency's stops grouped by the feed their routes came from (one group when it has one feed). */
function byFeed(stops: McpStop[], index: TimetableIndex): McpStop[][] {
  if (!index.routeFeeds) return [stops];
  const feedOf = new Map(index.routes.map(([id], i) => [id, index.routeFeeds![i]]));
  const groups = new Map<number, McpStop[]>();
  for (const s of stops) { const k = feedOf.get(s.routeIds.find(r => feedOf.has(r)) ?? '') ?? 0; (groups.get(k) ?? groups.set(k, []).get(k)!).push(s); }
  return [...groups.values()];
}

/**
 * #2128: the route ids a `routes` filter names. A timetable route is named by its short name, else its long name, so "6" never
 * equals Athens' "Line 6 Chauncey". Every name that equals a query exactly counts as before; a query with no exact name is
 * resolved by findRoute, the rule route_frequency uses (short name, long name, route id, "Line 6", the map's search).
 */
export function routeIdsNamed(routes: ReadonlyArray<[string, string]>, longNames: ReadonlyMap<string, string | null>, want: ReadonlySet<string>): Set<string> {
  const ids = new Set<string>();
  const byName = new Map<string, { shortName: string; name: string; longName: string | null; mode: string; routeIds: string[] }>();
  for (const [id, name] of routes) {
    if (want.has(name.toLowerCase())) ids.add(id);
    const r = byName.get(name) ?? byName.set(name, { shortName: name, name, longName: longNames.get(name) ?? null, mode: '', routeIds: [] }).get(name)!;
    r.routeIds.push(id);
  }
  const list = [...byName.values()];
  for (const q of want) {
    // CIV-7103: "id:PM" is that route id alone, never the others its name groups with it.
    const one = q.startsWith('id:') ? routes.find(([id]) => `id:${id.toLowerCase()}` === q) : undefined;
    if (one) { ids.add(one[0]); continue; }
    if (routes.some(([, n]) => n.toLowerCase() === q)) continue;
    const hit = findRoute(list, q);
    if (hit) hit.routeIds.forEach(id => ids.add(id));
  }
  return ids;
}

export interface TripAgency { slug: string; name: string; label: string; scheduleEnds: string | null }

/**
 * Trips from one place to another on one or more agencies. With more than one agency, routes are named with their agency.
 * `routes` limits the answer to those route names. Agencies with no timetable are listed in `noTimetable`.
 */
export async function tripTimes(agencies: readonly TripAgency[], fromQuery: string, toQuery: string, day: DayType, routes: readonly string[]) {
  const store = currentStore();
  const loaded = await Promise.all(agencies.map(async a => ({ a, stops: (await store.stops(a.slug)) ?? [], index: (await store.timetableIndex?.(a.slug)) ?? null, longNames: await routeLongNames(a.slug) })));
  // CIV-4379: the phrase match first; where it finds no trip, every word of each name, sharing one shard-read budget so
  // the retry never reads past the hosted limit (over it, the first answer stands).
  const budget = { reads: 0 };
  const byWords = () => tripTimesBy(namedByWords, loaded, agencies, fromQuery, toQuery, day, routes, budget);
  let first: Awaited<ReturnType<typeof tripTimesBy>>;
  try { first = await tripTimesBy(named, loaded, agencies, fromQuery, toQuery, day, routes, budget); } catch (err) {
    try { return await byWords(); } catch { throw err; }
  }
  if (first.byRoute.size && !missingAgencies(first, agencies).length) return first;
  let retry: Awaited<ReturnType<typeof tripTimesBy>>;
  try { retry = await byWords(); } catch { return first; }
  if (!first.byRoute.size) return retry.byRoute.size || (retry.oneWayStops.length && !first.oneWayStops.length) ? retry : first;
  // CIV-5268 (Atlas-Internal#1627): with also_agencies, an agency whose stops the phrase found no trip for is read by every
  // word too, as it is alone: TTC's 49 from Kipling Station to Dundas St West at Aukland Rd was dropped beside MiWay's
  // nine routes, as only the agencies together fell back to the word match.
  return withAgencyRoutes(first, retry, new Set(missingAgencies(first, agencies)));
}

/** CIV-5508 (D5): the stops a trip read matched past the ones listed, said with how to read fewer; nothing when none were cut. */
export function stopsCut(read: { fromAll: readonly string[]; toAll: readonly string[] }): { fromMore?: string; toMore?: string } {
  const how = 'name the station or stop as the agency writes it to read one place';
  return {
    ...(read.fromAll.length > TRIP_STOPS_SHOWN ? { fromMore: MCP_ANSWER_NOTES.shownOf(TRIP_STOPS_SHOWN, read.fromAll.length, how) } : {}),
    ...(read.toAll.length > TRIP_STOPS_SHOWN ? { toMore: MCP_ANSWER_NOTES.shownOf(TRIP_STOPS_SHOWN, read.toAll.length, how) } : {}),
  };
}

/** The agencies asked that a trip read lists no route for. */
export function missingAgencies(read: Awaited<ReturnType<typeof tripTimesBy>>, agencies: readonly TripAgency[]): string[] {
  const found = new Set([...read.routeIdsOf.values()].map(r => r.slug));
  return agencies.length > 1 ? agencies.map(a => a.slug).filter(slug => !found.has(slug)) : [];
}

/** CIV-7346: the names of the agencies whose trips a read gives, for their credits: one asked also that runs no trip here isn't among them. */
export function agenciesGiven(read: Awaited<ReturnType<typeof tripTimesBy>>, agencies: readonly TripAgency[]): string[] {
  const missing = new Set(read.byRoute.size ? missingAgencies(read, agencies) : []);
  return agencies.filter(a => !missing.has(a.slug)).map(a => a.name);
}

/** A trip read with the routes of `slugs` added from another read (their stops and route ids too). */
export function withAgencyRoutes(base: Awaited<ReturnType<typeof tripTimesBy>>, more: Awaited<ReturnType<typeof tripTimesBy>>, slugs: ReadonlySet<string>): Awaited<ReturnType<typeof tripTimesBy>> {
  const added = [...more.routeIdsOf].filter(([, r]) => slugs.has(r.slug));
  // CIV-7481: another read's one-way stops, for these agencies only: one already answered for keeps its own.
  const oneWay = more.oneWayStops.filter(m => slugs.has(m.slug) && !base.oneWayStops.some(b => b.route === m.route && b.only === m.only));
  if (!added.length) return oneWay.length ? { ...base, oneWayStops: [...base.oneWayStops, ...oneWay] } : base;
  const byRoute = new Map(base.byRoute), routeIdsOf = new Map(base.routeIdsOf);
  for (const [name, ids] of added) { routeIdsOf.set(name, ids); byRoute.set(name, more.byRoute.get(name) ?? []); }
  const ends = [base.scheduleEnds, more.scheduleEnds].filter((x): x is string => !!x).sort();
  const fromAll = [...new Set([...base.fromAll, ...more.fromAll])], toAll = [...new Set([...base.toAll, ...more.toAll])];
  return {
    ...base, byRoute, routeIdsOf,
    fromAll, toAll,
    from: cutList(fromAll, TRIP_STOPS_SHOWN).rows, to: cutList(toAll, TRIP_STOPS_SHOWN).rows,
    fromIds: new Set([...base.fromIds, ...more.fromIds]), toIds: new Set([...base.toIds, ...more.toIds]),
    scheduleEnds: ends[0] ?? null, noDirectTrip: !byRoute.size, oneWayStops: [...base.oneWayStops, ...oneWay].filter(r => !byRoute.has(r.route)),
  };
}

/** CIV-7481: a route that stops at both places, but where nobody can board at the first (`letOff`) or get off at the second (`pickUp`): the stops, and the route's mode. */
export interface OneWayStop { slug: string; route: string; only: 'letOff' | 'pickUp'; stops: string[]; mode: string; /** Those buses are known to let people off there: the timetable says where people can get off, and none of the trips only starts there. */ offRead: boolean; /** When those buses leave the first stop, in service-day minutes. */ starts: number[] }
/** The names of the stop one call of a trip is at: at a station filed bay by bay (childStops), the bay the trip uses; else the place's own stops that serve the route. */
function stopsCalledAt(stops: readonly McpStop[], shard: Readonly<Record<string, readonly number[]>>, trip: number, { place, pos }: { place: string; pos: number }, routeId: string): string[] {
  const here = stops.filter(s => placeOf(s) === place);
  const bay = here.filter(s => { const v = s.id !== place ? shard[s.id] : null; return !!v && v.some((x, i) => i % 4 === 0 && x === trip && v[i + 1] === pos); });
  return (bay.length ? bay : here.filter(s => s.routeIds.includes(routeId))).map(s => s.name);
}
type LoadedAgency = { a: TripAgency; stops: McpStop[]; index: TimetableIndex | null; longNames: Map<string, string | null> };

async function tripTimesBy(named: StopMatch, loaded: LoadedAgency[], agencies: readonly TripAgency[], fromQuery: string, toQuery: string, day: DayType, routes: readonly string[], budget: { reads: number }) {
  const store = currentStore();
  const [fromExact, toExact] = [fromQuery, toQuery].map(q => loaded.flatMap(l => l.stops.filter(s => stopMatchText(s.name) === stopMatchText(q))));
  const fromPts = atNamedPlace(loaded.flatMap(l => named(l.stops, fromQuery)), fromExact);
  const toPts = atNamedPlace(loaded.flatMap(l => named(l.stops, toQuery)), toExact);
  const names = agencies.map(a => a.label).join(', ');
  // #1671 (CIV-5360): the closest stop names to try, from the stops already loaded.
  const closest = (q: string) => MCP_ANSWER_NOTES.closestNames(closestNamesIn(loaded.flatMap(l => l.stops.map(s => s.name)), q));
  if (!fromPts.length) throw inputError(`No stop matching "${fromQuery}" in ${names}.${closest(fromQuery) || ' Try a station or stop name as the agency writes it.'}`);
  if (!toPts.length) throw inputError(`No stop matching "${toQuery}" in ${names}.${closest(toQuery) || ' Try a station or stop name as the agency writes it.'}`);
  const many = agencies.length > 1;
  const want = new Set(routes.map(r => r.trim().toLowerCase()));
  const byRoute = new Map<string, Array<{ start: number; minutes: number; estimated?: true; flagged?: true; flaggedLegs?: Array<{ minutes: number; km: number }> }>>();
  /** CIV-153: each answer route's agency and feed route ids, so combined_frequency can name its mode. */
  const routeIdsOf = new Map<string, { slug: string; ids: Set<string> }>();
  const from: string[] = [], to: string[] = [], ends: string[] = [], noTimetable: string[] = [];
  // #2244 (CIV-4382): the stops matched, kept even where no trip joins them, so an answer with no direct trip still says
  // which stops it read (Calgary's Brentwood to City Hall gave two empty lists).
  const matchedFrom: string[] = [], matchedTo: string[] = [];
  // #1679: the matched stops' ids (and their stations), and each listed route's own short name, for the card comparison.
  const fromIds = new Set<string>(), toIds = new Set<string>();
  const routeShortNames = new Map<string, string>(), oneWayStops: OneWayStop[] = [];
  let readOn: string | null = null;
  for (const { a, stops, index, longNames } of loaded) {
    if (!index) { noTimetable.push(a.label); continue; }
    // Feed by feed, as the local tool read each schedule file: a feed whose stop names don't match (LA Metro's bus feed
    // against "7th Street / Metro Center", named only in its rail feed) uses its stops a short walk from the matched ones.
    const f: McpStop[] = [], t: McpStop[] = [];
    for (const g of byFeed(stops, index)) {
      let gf = named(g, fromQuery), gt = named(g, toQuery);
      // Atlas-Internal#2072: another feed's stop is named exactly this, and here the words are also a street's, along which the
      // stops run on: this feed is read at that stop, by distance, as a feed with no stop of the name is.
      if (atNamedPlace(gf, fromExact).length < gf.length) gf = [];
      if (atNamedPlace(gt, toExact).length < gt.length) gt = [];
      // CIV-5268 (#1627): a stop a short walk from both ends counts for the end it is closer to, so where the two are close
      // (Kipling Station and Dundas St West at Aukland Rd, about 300 m) MiWay's Aukland stops are not read as leaving Kipling.
      if (!gf.length) gf = nearerTo(near(g, fromPts), fromPts, toPts);
      if (!gt.length) gt = nearerTo(near(g, toPts), toPts, fromPts);
      if (gf.length && gt.length) { f.push(...gf); t.push(...gt); }
    }
    if (!f.length || !t.length) continue;
    matchedFrom.push(...f.map(s => s.name)); matchedTo.push(...t.map(s => s.name));
    const fromPlaces = new Set(f.map(placeOf)), toPlaces = new Set(t.map(placeOf));
    const shards = [...new Set([...fromPlaces, ...toPlaces].map(p => shardFor(index, p)))];
    budget.reads += shards.length;
    if (budget.reads > MAX_SHARD_READS) throw inputError(`"${fromQuery}" or "${toQuery}" matches too many stops in ${a.label}. Name a station or a stop as the agency writes it.`);
    const loadedShards = new Map(await Promise.all(shards.map(async n => [n, (await store.timetableShard!(a.slug, n)) ?? {}] as const)));
    const visitsAt = (p: string) => loadedShards.get(shardFor(index, p))?.[p];
    const routeIds = want.size ? routeIdsNamed(index.routes, longNames, want) : undefined;
    if (routeIds && !routeIds.size) continue;
    // CIV-3507: the route as the map names it ("Viva Blue", not the feed's "blue").
    const label = (route: string) => routeLabels({ shortName: route, longName: longNames.get(route) ?? null, agencySlug: a.slug, agencyName: a.name }).text;
    const runs = tripsBetween(index as TimetableIndex, visitsAt, fromPlaces, toPlaces, day, routeIds);
    // CIV-7481: the routes nobody can board at the first stop or get off at the second, so an answer says that and never that none comes.
    if (index.noPickup?.length || index.noDropOff?.length) {
      const told = new Set(runs.map(r => r.routeId));
      for (const [only, overlook, end] of [['letOff', 'noBoarding', 'from'], ['pickUp', 'both', 'to']] as const) {
        // Only the stops these trips call at: across the street, or in the next bay, the same route's other buses may let people on and off.
        const calls = new Map<string, { route: string; at: Set<string>; starts: number[]; letsOff: boolean }>();
        for (const r of tripsBetween(index as TimetableIndex, visitsAt, fromPlaces, toPlaces, day, routeIds, overlook)) {
          if (!told.has(r.routeId)) {
            const call = calls.get(r.routeId) ?? calls.set(r.routeId, { route: r.route, at: new Set(), starts: [], letsOff: true }).get(r.routeId)!, { at } = call;
            call.starts.push(r.start);
            // Nobody is aboard yet where a trip starts, so it lets nobody off there.
            if (r.calls!.from.pos === 0) call.letsOff = false;
            for (const name of stopsCalledAt(stops, loadedShards.get(shardFor(index, r.calls![end].place)) ?? {}, r.calls!.trip, r.calls![end], r.routeId)) at.add(name);
          }
        }
        for (const [routeId, { route, at, starts, letsOff }] of calls) {
          told.add(routeId);
          const mode = (await store.routeNames?.(a.slug))?.find(([id]) => id === routeId)?.[3] ?? '';
          oneWayStops.push({ slug: a.slug, route: many ? withAgency(a.label, label(route)) : label(route), only, stops: cutList([...at], TRIP_STOPS_SHOWN).rows, mode, offRead: index.noDropOff != null && letsOff, starts });
        }
      }
    }
    if (!runs.length) continue;
    from.push(...f.map(s => s.name)); to.push(...t.map(s => s.name)); readOn ??= index.days[day];
    for (const st of f) { fromIds.add(st.id); if (st.parent) fromIds.add(st.parent); }
    for (const st of t) { toIds.add(st.id); if (st.parent) toIds.add(st.parent); }
    if (a.scheduleEnds) ends.push(a.scheduleEnds);
    if (!many) for (const r of runs) routeShortNames.set(label(r.route), r.route);
    for (const r of runs) { const n = many ? withAgency(a.label, label(r.route)) : label(r.route); (routeIdsOf.get(n) ?? routeIdsOf.set(n, { slug: a.slug, ids: new Set() }).get(n)!).ids.add(r.routeId); (byRoute.get(n) ?? byRoute.set(n, []).get(n)!).push({ start: r.start, minutes: r.minutes, ...(r.estimated ? { estimated: true as const } : {}), ...(r.flagged ? { flagged: true as const } : {}), ...(r.flaggedLegs ? { flaggedLegs: r.flaggedLegs } : {}) }); }
  }
  const every = (names: string[], matched: string[]) => [...new Set(names.length ? names : matched)];
  const fromAll = every(from, matchedFrom), toAll = every(to, matchedTo);
  return { from: cutList(fromAll, TRIP_STOPS_SHOWN).rows, to: cutList(toAll, TRIP_STOPS_SHOWN).rows, fromAll, toAll, readOn, byRoute, routeIdsOf, fromIds, toIds, routeShortNames, scheduleEnds: ends.sort()[0] ?? null, noDirectTrip: !byRoute.size, noTimetable, oneWayStops: oneWayStops.filter(r => !byRoute.has(r.route)) };
}

/**
 * CIV-4446: each route's scheduled trips, trip minutes and km on a day type (serviceAmountsOf), with the calendar date the
 * day type was read on. Null when the agency has no timetable, or one released before service amounts.
 */
export async function serviceAmounts(slug: string, day: DayType): Promise<{ date: string | null; byRoute: Map<string, RouteServiceAmount>; kmMeasured: boolean } | null> {
  const index = (await currentStore().timetableIndex?.(slug)) ?? null;
  const byRoute = index ? serviceAmountsOf(index, day) : null;
  // #1568: a timetable built before km was measured has no km for any trip; that is not "no shape".
  return index && byRoute ? { date: index.days[day], byRoute, kmMeasured: index.kmMeasured === true } : null;
}

/** #1679: the spread of the gaps between departures in a window, smallest and largest, whole minutes; null under two departures. */
export function gapSpread(starts: readonly number[], start: number, end: number): { shortest: number; longest: number } | null {
  const inside = [...starts].filter(t => t >= start && t < end).sort((x, y) => x - y);
  const gaps = inside.slice(1).map((t, i) => t - inside[i]).filter(g => g > 0);
  return gaps.length ? { shortest: Math.round(Math.min(...gaps)), longest: Math.round(Math.max(...gaps)) } : null;
}
