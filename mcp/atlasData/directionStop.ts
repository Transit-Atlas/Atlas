/**
 * CIV-7070 (Atlas-Internal#2210): a direction's first and last are timed at one named stop, its main first stop (where most of
 * its trips start that day), so a time is never given beside a stop its bus doesn't leave. A bus from another stop is given
 * separately, only where it makes service earlier or later. Only departures someone can board are read (tripOrigins).
 */
import { MCP_ANSWER_NOTES } from '../answerNotes';
import { MINUTES_PER_DAY } from '../../shared/rules/periods';
import { nightStartsAfter } from '../../shared/nightStarts';
import { dayFirstAfterNightTail } from '../../shared/timetable';
import { serviceClock, serviceClockMinutes } from './serviceSpan';
import type { DirectionSpan } from './cardLines';

/** One trip of a direction: the place it is first boarded at, how many stops it makes, and its position and departure at each place some trip starts. */
export interface OriginTrip { from: string; stops: number; at: ReadonlyMap<string, { pos: number; dep: number }> }

const NOON = MINUTES_PER_DAY / 2;

const leaves = (t: OriginTrip) => t.at.get(t.from)!.dep;
const earliest = (list: readonly OriginTrip[]) => list.reduce((a, b) => (leaves(b) < leaves(a) ? b : a));
const latest = (list: readonly OriginTrip[]) => list.reduce((a, b) => (leaves(b) > leaves(a) ? b : a));

/** The same trip on the clock of the day before, where an after-midnight bus is that day's last. */
const aDayLater = (t: OriginTrip): OriginTrip => ({ ...t, at: new Map([...t.at].map(([place, v]) => [place, { ...v, dep: v.dep + MINUTES_PER_DAY }])) });

/** CIV-7752: the next day's early trips of this direction that end this day's night (nightStartsAfter), a day later; null where that can't be told. */
export function nightTrips(day: readonly OriginTrip[], next: readonly OriginTrip[]): OriginTrip[] | null {
  const night = nightStartsAfter(day.map(leaves), next.map(leaves));
  return night && next.map(aDayLater).filter(t => night.includes(leaves(t)));
}

/** The place most trips start at, where it starts at least half. */
function mainStart(trips: readonly OriginTrip[]): string | null {
  const most = mostStartAt(trips);
  return trips.filter(t => t.from === most).length * 2 < trips.length ? null : most;
}

/** The place most trips start at; of a tie, the one further back along the line. */
export function mostStartAt(trips: readonly OriginTrip[]): string {
  const count = new Map<string, number>();
  for (const t of trips) count.set(t.from, (count.get(t.from) ?? 0) + 1);
  const most = Math.max(...count.values());
  const before = (a: string, b: string) => trips.some(t => t.at.has(a) && t.at.has(b) && t.at.get(a)!.pos < t.at.get(b)!.pos);
  return [...count].filter(([, n]) => n === most).map(([place]) => place).reduce((a, b) => (before(b, a) ? b : a));
}

/** `night`: the early trips of the next day's file that end this night, a day later (nightTrips), and `priorNight`: when this day's own that end the night before leave; null where either can't be told. `fullFirst`: where the span's first is its first full-route bus, the buses before it are already named (shorterTripsFirst). `ownNight`: this day's own file holds the buses after its midnight. */
export function timedAtOneStop(asGiven: DirectionSpan, all: readonly OriginTrip[], nameOf: (place: string) => string | null, fullFirst: number | null = null, ownNight = false, night: readonly OriginTrip[] | null = null, priorNight: readonly number[] | null = null): DirectionSpan {
  if (!all.length || (asGiven.first == null && asGiven.last == null)) return asGiven;
  // The night before's after-midnight trips written as 0:xx are no first of this day.
  // A break found only later on isn't the night's: DRT 901 runs from 5:53 AM to 12:36 AM with one more bus at 5:31, and that one is no first.
  // Nor is a morning gap where the first already given comes before it: NJ Transit 501 runs at 4:30, 5:25 and 6:30 AM, then from 9:30.
  const afterTail = dayFirstAfterNightTail(all.map(leaves)), given = asGiven.first == null ? null : serviceClockMinutes(asGiven.first);
  const morning = priorNight && all.map(leaves).filter(start => !priorNight.includes(start + MINUTES_PER_DAY));
  const dayFirst = morning ? (priorNight!.length && morning.length ? Math.min(...morning) : null) : afterTail != null && afterTail < NOON && (given == null || given >= Math.floor(afterTail)) ? afterTail : null;
  // A bus of the night before is no shorter trip ahead of this day's first (LIRR West Hempstead: 12:22 AM beside a last at 12:22 AM).
  const span = dayFirst == null ? asGiven : withoutShorterBefore(asGiven, dayFirst);
  // Those trips are this day's last buses: the file writes CTA 28's 12:25 AM as 0:25, and without it the last read 11:55 PM. On a weekday they always are
  // (`ownNight`; CTA 67: 2:16 AM). A Saturday's or Sunday's are the night before's, so this night's are read from the next day's file (`night`, CIV-7752: CTA 12 on Saturday, 1:18 AM and not Friday night's 1:22).
  // Where that can't say, none later than the last given counts (NJ Transit 139 on Sunday: 12:41 AM, not Saturday night's 2:07).
  const givenLast = span.last == null ? null : serviceClockMinutes(span.last);
  const ending = night ? [...all, ...night] : dayFirst == null || givenLast == null ? all : all.map(t => (leaves(t) < dayFirst && (ownNight || Math.floor(leaves(t)) + MINUTES_PER_DAY <= givenLast) ? aDayLater(t) : t));
  // Only where the buses before it are named: TTC 44's 5:16 AM from another stop, and Gary R3's 6 AM, were on no list.
  const floor = fullFirst != null && span.first === serviceClock(fullFirst) && (span.shorterTripsFirst?.length || span.firstIsShort) ? fullFirst : dayFirst;
  const fromFloor = floor == null ? all : all.filter(t => leaves(t) >= floor);
  const opening = fromFloor.length ? fromFloor : all;
  // A first full-route bus that sets off from another stop says nothing of a stop's own first (Pierce Transit 212 on Saturday: 9:11 AM, not 11:11). Of two at that minute it is the longer (TransLink 250: 6:05 AM from Horseshoe Bay).
  const fullTrip = floor != null && floor === fullFirst ? all.filter(t => serviceClock(leaves(t)) === serviceClock(floor)).reduce<OriginTrip | null>((a, b) => (a && a.stops >= b.stops ? a : b), null) : null;
  const openingAt = (place: string) => (floor !== fullFirst || floor == null || fullTrip?.from === place ? opening : dayFirst == null ? all : all.filter(t => leaves(t) >= dayFirst));
  // Every bus people can board at a stop counts, one that set off further back too (OC Transpo 35: 6:24 AM at Place d'Orléans, not 9:29).
  const edgesAt = (place: string) => { const dep = (list: readonly OriginTrip[]) => list.flatMap(t => t.at.get(place)?.dep ?? []), open = dep(openingAt(place)); return { first: Math.min(...(open.length ? open : dep(all))), last: Math.max(...dep(ending)) }; };
  const main = mainStart(all);
  if (main == null) {
    const starts = [...new Set(all.map(t => t.from))].flatMap(place => { const name = nameOf(place); return name ? [{ from: name, ...edgesAt(place) }] : []; });
    const first = Math.min(leaves(earliest(opening)), ...starts.map(s => s.first));
    return withTimes({ ...pastShorter(span, first), from: null, origins: starts.map(s => s.from), originTimes: starts.map(s => ({ ...s, first: serviceClock(s.first), last: serviceClock(s.last) })) }, serviceClock(first), serviceClock(leaves(latest(ending))), span);
  }
  const ends = [earliest(opening).from, latest(ending).from];
  const stop = ends[0] === ends[1] ? ends[0] : main, name = nameOf(stop);
  if (!name) return span;
  const { first, last } = edgesAt(stop), own = all.filter(t => t.at.has(stop)), ownOpening = openingAt(stop).filter(t => t.at.has(stop));
  // Its own time is earlier (or later) than the one given, and at a stop the main trips call at, than theirs there too: the Expo Line's 7:09 AM from
  // three stops on is no earlier trip beside a first at 7:06 (Strategy, 2026-12-27).
  const there = (place: string, list: readonly OriginTrip[]) => list.flatMap(t => t.at.get(place)?.dep ?? []);
  const others = (list: readonly OriginTrip[]) => list.filter(t => t.from !== stop);
  // One already listed as a shorter trip isn't said again; the next is, so no full bus goes unsaid (LA Metro 108 on Sunday: 4:33 AM listed, 4:50 AM from another stop).
  // One that gets here after the first bus counts, and isn't set against itself (TransLink 320 on Sunday: 5:59 AM from another stop, here at 6:37, after the 6:13).
  const earlier = others(openingAt(stop)).filter(t => t.at.get(stop)?.dep !== first).filter(t => { const theirs = there(t.from, ownOpening.filter(o => o !== t)); return !span.shorterTripsFirst?.some(isTrip(t)) && leaves(t) < first && leaves(t) < Math.min(...theirs, Infinity); });
  const later = others(ending).filter(t => { const theirs = there(t.from, ending.filter(o => o.at.has(stop))); return leaves(t) > last && leaves(t) > Math.max(...theirs, -Infinity); });
  const sentence = (trip: OriginTrip, words: (stop: string, time: string) => string) => { const at = nameOf(trip.from); return at ? words(at, serviceClock(leaves(trip))) : null; };
  const before = span.first != null && earlier.length ? sentence(earliest(earlier), MCP_ANSWER_NOTES.earlierElsewhere) : null;
  const after = span.last != null && later.length ? sentence(latest(later), MCP_ANSWER_NOTES.laterElsewhere) : null;
  // The first trip here may have set off further back (OC Transpo 35: 6:24 AM at Place d'Orléans, from another stop at 6:12). Not where one also starts here at that minute.
  const firstTrips = own.filter(t => serviceClock(t.at.get(stop)!.dep) === serviceClock(first)), origin = span.first == null || !firstTrips.length || firstTrips.some(t => t.from === stop) ? null : earliest(firstTrips);
  const originName = origin && nameOf(origin.from), started = origin && originName && originName !== name ? MCP_ANSWER_NOTES.firstStartsEarlier(serviceClock(first), originName, serviceClock(leaves(origin))) : null;
  const { origins: _origins, ...rest } = pastShorter(span, first, started ? origin : null);
  return withTimes({ ...rest, from: name, ...(started ? { firstStartsEarlier: started } : {}), ...(before ? { earlierElsewhere: before } : {}), ...(after ? { laterElsewhere: after } : {}) }, serviceClock(first), serviceClock(last), span);
}

/** The time a direction's sentence names: "An earlier trip leaves Braintree at 5:10 AM." A stop's own name can hold "at" too. */
const timeSaid = (sentence: string | undefined): string | null => (sentence && /.* at ([^,]*)\.$/.exec(sentence)?.[1]) || null;

/** Every start a direction gives: its first, when that trip set off where it was further back (Beaumont 4: 6:30 AM, not 7:02), and an earlier trip from another stop (MBTA Red Line: 5:10 AM from Braintree). The line's own first is no later than any. */
export const startsGiven = (spans: readonly DirectionSpan[]): Array<{ first: string | null }> =>
  spans.flatMap(s => [s, ...[s.firstStartsEarlier, s.earlierElsewhere].flatMap(said => { const first = timeSaid(said); return first ? [{ first }] : []; })]);

/**
 * The latest last a direction gives, in minutes, a later trip from another stop included. It is when a bus leaves the stop named, which can be after the
 * line's last bus set off (Edmonton 002: 2:53 AM, 2:35 at its first stop), so the line's own last is taken back to a start (withBoardableTrips). Null where none is exact.
 */
export const latestLastGiven = (spans: readonly DirectionSpan[]): number | null => {
  const lasts = spans.flatMap(s => [s.last, timeSaid(s.laterElsewhere)]).flatMap(at => (at == null ? [] : serviceClockMinutes(at) ?? []));
  return lasts.length ? Math.max(...lasts) : null;
};

/** Whether a listed shorter trip is this one. */
const isTrip = (t: OriginTrip) => (listed: { leaves: string; stops: number }): boolean => listed.leaves === serviceClock(leaves(t)) && listed.stops === t.stops;

/** The span without the shorter trips that leave before this minute. */
function withoutShorterBefore({ shorterTripsFirst, ...span }: DirectionSpan, from: number): DirectionSpan {
  const kept = shorterTripsFirst?.filter(t => (serviceClockMinutes(t.leaves) ?? 0) >= Math.floor(from));
  return kept?.length ? { ...span, shorterTripsFirst: kept } : span;
}

/** A shorter trip is one before the first given, never that first itself (`firstTrip`, where it set off further back: TransLink 250's 5:30 AM is its 5:34 at Marine Drive). */
function pastShorter({ shorterTripsFirst, ...span }: DirectionSpan, first: number, firstTrip: OriginTrip | null = null): DirectionSpan {
  const shorter = shorterTripsFirst?.filter(t => (serviceClockMinutes(t.leaves) ?? 0) < Math.floor(first) && !(firstTrip && isTrip(firstTrip)(t)));
  return shorter?.length ? { ...span, shorterTripsFirst: shorter } : span;
}

/** The new times, none where none was given (TransLink N24's last on Saturday); what was said of the old first or last trip goes where that time moved. */
function withTimes(next: DirectionSpan, first: string, last: string, was: DirectionSpan): DirectionSpan {
  const { firstIsShort, lastAtLineStop, ...rest } = next;
  return { ...rest, first: was.first == null ? null : first, last: was.last == null ? null : last, ...(firstIsShort && first === was.first ? { firstIsShort } : {}), ...(lastAtLineStop && (was.last == null || last === was.last) ? { lastAtLineStop } : {}) };
}
