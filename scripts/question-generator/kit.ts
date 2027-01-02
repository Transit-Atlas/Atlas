/** CIV-6875: what the question templates share: the draw, days and hours in words, a route's directions, and answers per date. */
import { TIME_PERIODS } from '../../shared/rules/periods';
import { WEEKDAYS, type DayType } from '../../shared/rules/days';
import { seededShuffle } from '../../shared/seededRandom';
import { clockTime, hourTime } from '../../shared/timeText';
import { MINUTES_PER_DAY } from '../../shared/rules/periods';
import { metresBetween } from '../../shared/geoDistance';
import type { Criteria, ToolCall } from './criteria';
import type { Reading } from './keyCheck';
import { isHoliday, isReduced } from './matchWeek';
import { everyLap, isUneven, tripCountOn, tripsIn, usualWait, waitIn, type Departure, type Feed, type Route, type Trip, type Wait } from './feed';

export interface Ctx {
  agency: string;
  feed: Feed;
  /** Routes the question may name: public ones Atlas also lists. */
  routes: Route[];
  /** The dates each day type is read on: Monday to Friday, or the one weekend date (YYYYMMDD). */
  dates: Record<DayType, string[]>;
  today: string;
  random: () => number;
  /** CIV-8180: told why a question was dropped, so a type can't quietly disappear. */
  drop?: (why: string) => void;
}
/** A route a question may not name: run for schools only. */
export const SCHOOL = /\b(school|tripper|student)\b/i;
/** What one template drew: the question, its one-sentence answer, and one entry per set of dates that agree. */
export interface Drawn { route: string | null; question: string; answer: string; day: string | null; hours: string | null; versions: Array<Version<unknown>>; /** What each figure was read from, and what an answer needs (CIV-8180). */ reads: Reading[]; criteria: Criteria; /** The tool call that should answer it. */ call: ToolCall }
/** Dates with one answer. `week`: the Monday of the one week asked about, where the timetable changes soon. */
export interface Version<T> { dates: string[]; facts: T; week?: string }
export type Template = (c: Ctx) => Drawn | null;
export type Period = (typeof TIME_PERIODS)[number];

export const pick = <T>(c: Ctx, list: readonly T[]): T => list[Math.floor(c.random() * list.length)];
export const shuffled = <T>(c: Ctx, list: readonly T[]): T[] => seededShuffle(list, c.random);

const DAY_WORDS: Record<DayType, string> = { Weekday: 'weekdays', Saturday: 'Saturdays', Sunday: 'Sundays' };
export const dayWords = (d: DayType) => DAY_WORDS[d];
export const startOf = (p: Period) => p.startHour * 60;
export const endOf = (p: Period) => p.endHour * 60;
export const hoursWords = (p: Period) => `from ${hourTime(p.startHour)} to ${hourTime(p.endHour)}`;
export const when = (d: DayType, p: Period) => `on ${dayWords(d)} ${hoursWords(p)}`;
/** A time of the night after midnight says so. */
export const at = (minutes: number) => `${clockTime(((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY)}${minutes >= MINUTES_PER_DAY ? ' (after midnight)' : ''}`;
const round = (n: number) => Math.round(n * 10) / 10;
export const every = (n: number | null) => (n == null ? 'no wait (fewer than two departures)' : `every ${round(n)} min`);
export const routeWords = (name: string) => (/^[A-Za-z]{0,3}\d+[A-Za-z]{0,3}$|^[A-Z]{1,3}$/.test(name) ? `route ${name}` : name);
export const listWords = (list: readonly string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/** The wait's own words: count, typical and longest, for an answer's sentence. */
export const waitWords = (w: Wait) => `${typicalWords(w)}, longest ${w.longest} min${w.longestFrom == null ? '' : ` (from ${at(w.longestFrom)})`}, ${countWords(w)}${endWords(w)}`;
/** Two trips in one minute are one departure (Dutchess D: two pairs all afternoon). */
export const departuresOf = (w: Pick<Wait, 'times'>) => new Set(w.times).size;
const countWords = (w: Wait) => (departuresOf(w) === w.trips ? `${w.trips} trips` : `${departuresOf(w)} departures (${w.trips} trips, some in the same minute; either count is right)`);
/** The usual wait; where trips leave close together, the average, and that the short wait alone is wrong (CIV-6971). */
export const typicalWords = (w: Wait) => (isUneven(w) ? `uneven, ${every(usualWait(w))} on average ("${every(w.typical)}" alone is wrong)` : `${every(w.typical)} typical`);
/** Both answers where a departure falls at exactly the end of the hours, or a far longer wait runs past it. */
export const endWords = (w: Wait) => (w.across ? `; the next after those hours leaves at ${at(w.across.to)}, ${w.across.minutes} min after the last in them (an answer that says so is right)` : w.atEnd ? `; counting the one at exactly the end of those hours, longest ${w.atEnd.longest} min${w.atEnd.longestFrom == null ? '' : ` (from ${at(w.atEnd.longestFrom)})`}, ${w.atEnd.trips} trips (either is right)` : '');

/** CIV-7295: a stop named only by its bay (Centro's "B13") is no place a person would know. */
export const isBayCode = (name: string) => /^[A-Z]{0,2}\d{1,3}[A-Z]?$/i.test(name);
/** Where a trip goes, as its last stop is named; a bare bay code is said with its station's name, else the trip's own sign. */
export const lastStop = (c: Ctx, t: Trip) => {
  const stop = c.feed.stops.get(t.visits[t.visits.length - 1].stop);
  if (!stop || !isBayCode(stop.name)) return stop?.name ?? '';
  const place = c.feed.stops.get(stop.station)?.name;
  const known = place && !isBayCode(place) ? place : t.headsign;
  return known ? `${known} (bay ${stop.name})` : stop.name;
};
export const stopName = (c: Ctx, id: string) => c.feed.stops.get(id)?.name ?? '';
export const destinations = (c: Ctx, trips: readonly Trip[]) => {
  const n = new Map<string, number>();
  for (const t of trips) n.set(lastStop(c, t), (n.get(lastStop(c, t)) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
};

/** Stops of one name farther apart than this are two places, so the name alone has no one answer. */
export const ONE_PLACE_M = 400;

/** One end of a route: its name, and the stops that are it. */
export interface End { name: string; stops: string[] }
/** CIV-8180: where these trips end, most used first. Two bays of one station, or stops within 400 m, are one end (Knoxville's Bay P and Bay O), not branches. */
export function endsOf(c: Ctx, trips: readonly Trip[]): End[] {
  const n = new Map<string, number>();
  for (const t of trips) { const id = t.visits[t.visits.length - 1].stop; n.set(id, (n.get(id) ?? 0) + t.shifts.length); }
  const ends: End[] = [], station = (id: string) => c.feed.stops.get(id)?.station;
  for (const [id] of [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    const same = ends.find(e => station(e.stops[0]) === station(id) || apart(c, e.stops[0], id) <= ONE_PLACE_M);
    if (same) same.stops.push(id); else ends.push({ name: lastStop(c, trips.find(t => t.visits[t.visits.length - 1].stop === id)!), stops: [id] });
  }
  return ends;
}
/** The stops trips with this last stop's name end at. */
export const endNamed = (c: Ctx, trips: readonly Trip[], name: string): string[] => [...new Set(trips.filter(t => lastStop(c, t) === name).map(t => t.visits[t.visits.length - 1].stop))];
/** A trip that comes back to where it starts has no "toward" (Arvin). */
export const isRound = (c: Ctx, t: Trip) => apart(c, firstOf(t), lastOf(t)) <= ONE_PLACE_M;

/** One way's trips and the pattern most of them run. */
interface Way { trips: Trip[]; usual: Trip }
const apart = (c: Ctx, a: string, b: string) => { const x = c.feed.stops.get(a), y = c.feed.stops.get(b); return x && y ? metresBetween(x, y) : NaN; };
const firstOf = (t: Trip) => t.visits[0].stop, lastOf = (t: Trip) => t.visits[t.visits.length - 1].stop;
/** Whether `t` heads back to where `u` comes from. Branches from one end, and a trip that carries on from where `u` stops, don't. */
const headsBack = (c: Ctx, t: Trip, u: Trip) =>
  apart(c, lastOf(t), firstOf(u)) + ONE_PLACE_M < apart(c, firstOf(t), firstOf(u)) && apart(c, firstOf(t), lastOf(u)) + ONE_PLACE_M < apart(c, lastOf(t), lastOf(u));

/**
 * CIV-7294: some feeds file both ways under one direction (Blacksburg CRC, Sunshine CONN-EX#1), so the trips the feed calls one direction
 * are told apart by where they start and end. The rest (short turns, loops) go with the way whose end they share, else whose stops.
 */
function waysIn(c: Ctx, trips: readonly Trip[]): Way[] {
  const patterns = new Map<string, Trip[]>();
  for (const t of trips) { const k = t.visits.map(v => v.stop).join('|'); (patterns.get(k) ?? patterns.set(k, []).get(k)!).push(t); }
  const runs = (list: readonly Trip[]) => list.flatMap(t => t.shifts).length, all = [...patterns.values()].sort((a, b) => runs(b) - runs(a));
  const there = all.find(([t]) => apart(c, firstOf(t), lastOf(t)) > ONE_PLACE_M)?.[0], back = there && all.find(([t]) => headsBack(c, t, there))?.[0];
  if (!there || !back) return [{ trips: [...trips], usual: there ?? all[0][0] }];
  const legs = (t: Trip) => new Set(t.visits.slice(1).map((v, i) => `${t.visits[i].stop}|${v.stop}`)), legsThere = legs(there), legsBack = legs(back);
  const sharesEnd = (t: Trip, u: Trip) => apart(c, firstOf(t), firstOf(u)) <= ONE_PLACE_M || apart(c, lastOf(t), lastOf(u)) <= ONE_PLACE_M;
  const isBack = (t: Trip) => {
    if (headsBack(c, t, there)) return true;
    const a = sharesEnd(t, there), b = sharesEnd(t, back);
    if (a !== b) return b;
    const own = [...legs(t)];
    return own.filter(l => legsBack.has(l)).length > own.filter(l => legsThere.has(l)).length;
  };
  const ways: [Way, Way] = [{ trips: [], usual: there }, { trips: [], usual: back }];
  for (const list of all) ways[isBack(list[0]) ? 1 : 0].trips.push(...list);
  return ways;
}

const directions = new WeakMap<Route, Map<string, Trip[]> | null>();
/** A route's trips by direction: the feed's own, split where it holds both ways; null where the feed gives none (nothing here guesses one). */
export function directionsOf(c: Ctx, r: Route): Map<string, Trip[]> | null {
  const known = directions.get(r);
  if (known !== undefined) return known;
  const byFeed = new Map<string, Trip[]>();
  for (const t of r.trips) if (t.direction != null) (byFeed.get(t.direction) ?? byFeed.set(t.direction, []).get(t.direction)!).push(t);
  let out: Map<string, Trip[]> | null = null;
  if (r.trips.every(t => t.direction != null)) {
    const split = [...byFeed].map(([d, trips]) => ({ d, ways: waysIn(c, trips) }));
    out = new Map(split.map(({ d, ways }) => [d, ways[0].trips]));
    for (const { d, ways: [there, back] } of split) if (back) {
      // Where the feed's other direction already runs that way, they are the same way.
      const same = split.find(o => o.d !== d && headsBack(c, o.ways[0].usual, there.usual));
      if (same) out.get(same.d)!.push(...back.trips); else out.set(`${d} back`, back.trips);
    }
  }
  directions.set(r, out);
  return out;
}

/** The trips that board anyone inside the window, each once, at the first visit there. */
export const runningIn = (c: Ctx, trips: readonly Trip[], ymd: string, start: number, end: number): Trip[] => [
  ...new Set([-1, 0, 1].flatMap(offset => {
    const on = c.feed.servicesOn(c.feed.addDays(ymd, offset));
    return trips.filter(t => on.has(t.service) && t.shifts.some(s => t.visits.some((v, i) => i < t.visits.length - 1 && v.board && v.depart + s + offset * MINUTES_PER_DAY >= start && v.depart + s + offset * MINUTES_PER_DAY < end)));
  })),
];

/** The stop most of these trips board at, the earliest along the way when several tie. */
export function mostServedStop(trips: readonly Trip[]): string | null {
  const n = new Map<string, { trips: number; order: number }>();
  for (const t of trips) {
    const seen = new Set<string>();
    t.visits.forEach((v, i) => {
      if (i === t.visits.length - 1 || !v.board || seen.has(v.stop)) return;
      seen.add(v.stop);
      const e = n.get(v.stop) ?? { trips: 0, order: 0 };
      n.set(v.stop, { trips: e.trips + t.shifts.length, order: e.order + i });
    });
  }
  return [...n].sort((a, b) => b[1].trips - a[1].trips || a[1].order / a[1].trips - b[1].order / b[1].trips || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
}

export const departures = (c: Ctx, trips: readonly Trip[], stops: ReadonlySet<string>, ymd: string, start: number, end: number): Departure[] => tripsIn(c.feed, trips, ymd, start, end, everyLap(stops));
export const waitAt = (c: Ctx, trips: readonly Trip[], stops: ReadonlySet<string>, ymd: string, p: Period): Wait => waitIn((start, end) => departures(c, trips, stops, ymd, start, end), startOf(p), endOf(p));

const everyTrip = new WeakMap<Feed, Trip[]>(), totals = new WeakMap<Feed, Map<string, number>>();
/** A date with its usual service: not a holiday or a temporary timetable, and something runs. */
export function isOrdinary(c: Ctx, ymd: string): boolean {
  const all = everyTrip.get(c.feed) ?? everyTrip.set(c.feed, c.feed.routes.flatMap(r => r.trips)).get(c.feed)!, memo = totals.get(c.feed) ?? totals.set(c.feed, new Map()).get(c.feed)!;
  const tripsOn = (d: string) => memo.get(d) ?? memo.set(d, tripCountOn(c.feed, all, d)).get(d)!;
  return !isHoliday(ymd) && tripsOn(ymd) > 0 && !isReduced(ymd, tripsOn);
}
/** The Monday of a date's week, and its Monday to Friday. */
export const weekStart = (c: Ctx, ymd: string) => c.feed.addDays(ymd, -((c.feed.weekday(ymd) + 6) % 7));
export const weekOf = (c: Ctx, monday: string) => WEEKDAYS.map((_, i) => c.feed.addDays(monday, i));

const LATER_WEEKS = 4;
/**
 * CIV-8180: weekdays that differ because the timetable changes, not by weekday (Westmoreland's "Thursday" was the schedule that began December 31):
 * the dates come from different weeks (DCTA's Monday was December 21, its other days January 12 to 15), or most of the same weekday's next ordinary
 * weeks answer differently. Then one whole week is read, and named: one with the same answer every day, else one whose next ordinary week repeats it.
 */
function oneWeek<T>(c: Ctx, out: ReadonlyArray<Version<T>>, read: (ymd: string) => T | null): Array<Version<T>> | 'mixed' | null {
  const dates = out.flatMap(v => v.dates);
  if (out.length < 2 || dates.some(d => c.feed.weekday(d) % 6 === 0)) return null;
  const said = new Map<string, string>(), say = (d: string) => said.get(d) ?? said.set(d, JSON.stringify(read(d))).get(d)!;
  const first = weekStart(c, [...dates].sort()[0]);
  const changed = dates.some(d => weekStart(c, d) !== first) || dates.some(d => {
    const later = Array.from({ length: LATER_WEEKS }, (_, w) => c.feed.addDays(d, 7 * (w + 1))).filter(x => isOrdinary(c, x)), own = say(d);
    return later.filter(x => say(x) !== own).length * 2 > later.length;
  });
  if (!changed) return null;
  const weeks = Array.from({ length: LATER_WEEKS + 1 }, (_, w) => weekOf(c, c.feed.addDays(first, 7 * w))).filter(week => week.every(d => isOrdinary(c, d) && say(d) !== 'null'));
  const week = weeks.find(w => w.every(d => say(d) === say(w[0]))) ?? weeks.find((w, i) => weeks[i + 1]?.every((d, k) => say(d) === say(w[k])));
  if (!week) return 'mixed';
  const byAnswer = new Map<string, string[]>();
  for (const d of week) byAnswer.set(say(d), [...(byAnswer.get(say(d)) ?? []), d]);
  return [...byAnswer.values()].sort((a, b) => b.length - a.length).map(same => ({ dates: same, facts: read(same[0])!, week: week[0] }));
}

/** Rule 2: each date worked out on its own, dates with the same answer together; null when any date doesn't suit. */
export function perDate<T>(c: Ctx, dates: readonly string[], read: (ymd: string) => T | null): Array<Version<T>> | null {
  const out: Array<Version<T>> = [];
  for (const d of dates) {
    const facts = read(d);
    if (facts == null) return null;
    const same = out.find(v => JSON.stringify(v.facts) === JSON.stringify(facts));
    if (same) same.dates.push(d); else out.push({ dates: [d], facts });
  }
  const week = oneWeek(c, out, read);
  if (week === 'mixed') { c.drop?.('the timetable changes mid-week, and no whole week has one answer'); return null; }
  return week ?? (out.length ? out.sort((a, b) => b.dates.length - a.dates.length) : null);
}

/** The sentence for every version: one, or each with its weekdays named. */
export function sentence<T>(c: Ctx, versions: ReadonlyArray<{ dates: string[]; facts: T }>, words: (facts: T) => string): string {
  if (versions.length === 1) return words(versions[0].facts);
  return versions.map(v => `${listWords(v.dates.map(d => WEEKDAYS[c.feed.weekday(d) - 1] ?? d))}: ${words(v.facts)}`).join(' | ');
}

/** Overnight has its own templates (T13); its few trips suit no wait question. */
export const DAY_PERIODS: readonly Period[] = TIME_PERIODS.filter(p => p.key !== 'overnight');

/** How many route, day and hour draws one template tries before it says it has none here. */
const TRIES = 60;
export function tries<T>(c: Ctx, draw: () => T | null): T | null {
  if (!c.routes.length) return null;
  for (let i = 0; i < TRIES; i++) { const got = draw(); if (got) return got; }
  return null;
}
/** A weekday three times in five, else a weekend day the timetable has. */
export function drawDay(c: Ctx): DayType {
  const d: DayType = c.random() < 0.6 ? 'Weekday' : c.random() < 0.5 ? 'Saturday' : 'Sunday';
  return c.dates[d].length ? d : 'Weekday';
}
