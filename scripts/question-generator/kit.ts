/** CIV-6875: what the question templates share: the draw, days and hours in words, a route's directions, and answers per date. */
import { TIME_PERIODS } from '../../shared/rules/periods';
import { WEEKDAYS, type DayType } from '../../shared/rules/days';
import { seededShuffle } from '../../shared/seededRandom';
import { clockTime, hourTime } from '../../shared/timeText';
import { MINUTES_PER_DAY } from '../../shared/rules/periods';
import { firstBoarding, isUneven, tripsIn, usualWait, waitIn, type Departure, type Feed, type Route, type Trip, type Wait } from './feed';

export interface Ctx {
  agency: string;
  feed: Feed;
  /** Routes the question may name: public ones Atlas also lists. */
  routes: Route[];
  /** The dates each day type is read on: Monday to Friday, or the one weekend date (YYYYMMDD). */
  dates: Record<DayType, string[]>;
  today: string;
  random: () => number;
}
/** What one template drew: the question, its one-sentence answer, and one entry per set of dates that agree. */
export interface Drawn { route: string | null; question: string; answer: string; day: string | null; hours: string | null; versions: Array<{ dates: string[]; facts: unknown }> }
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
export const waitWords = (w: Wait) => `${typicalWords(w)}, longest ${w.longest} min${w.longestFrom == null ? '' : ` (from ${at(w.longestFrom)})`}, ${w.trips} trips${endWords(w)}`;
/** The usual wait; where trips leave close together, the average, and that the short wait alone is wrong (CIV-6971). */
export const typicalWords = (w: Wait) => (isUneven(w) ? `uneven, ${every(usualWait(w))} on average ("${every(w.typical)}" alone is wrong)` : `${every(w.typical)} typical`);
/** Both answers where a departure falls at exactly the end of the hours. */
export const endWords = (w: Wait) => (w.atEnd ? `; counting the one at exactly the end of those hours, longest ${w.atEnd.longest} min${w.atEnd.longestFrom == null ? '' : ` (from ${at(w.atEnd.longestFrom)})`}, ${w.atEnd.trips} trips (either is right)` : '');

/** Where a trip goes, as its last stop is named. */
export const lastStop = (c: Ctx, t: Trip) => c.feed.stops.get(t.visits[t.visits.length - 1].stop)?.name ?? '';
export const stopName = (c: Ctx, id: string) => c.feed.stops.get(id)?.name ?? '';
export const destinations = (c: Ctx, trips: readonly Trip[]) => {
  const n = new Map<string, number>();
  for (const t of trips) n.set(lastStop(c, t), (n.get(lastStop(c, t)) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
};

/** A route's trips by the feed's own direction; null where the feed gives none (nothing here guesses one). */
export function directionsOf(r: Route): Map<string, Trip[]> | null {
  const out = new Map<string, Trip[]>();
  for (const t of r.trips) {
    if (t.direction == null) return null;
    (out.get(t.direction) ?? out.set(t.direction, []).get(t.direction)!).push(t);
  }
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

export const departures = (c: Ctx, trips: readonly Trip[], stops: ReadonlySet<string>, ymd: string, start: number, end: number): Departure[] => tripsIn(c.feed, trips, ymd, start, end, firstBoarding(stops));
export const waitAt = (c: Ctx, trips: readonly Trip[], stops: ReadonlySet<string>, ymd: string, p: Period): Wait => waitIn((start, end) => departures(c, trips, stops, ymd, start, end), startOf(p), endOf(p));

/** Rule 2: each date worked out on its own, dates with the same answer together; null when any date doesn't suit. */
export function perDate<T>(dates: readonly string[], read: (ymd: string) => T | null): Array<{ dates: string[]; facts: T }> | null {
  const out: Array<{ dates: string[]; facts: T }> = [];
  for (const d of dates) {
    const facts = read(d);
    if (facts == null) return null;
    const same = out.find(v => JSON.stringify(v.facts) === JSON.stringify(facts));
    if (same) same.dates.push(d); else out.push({ dates: [d], facts });
  }
  return out.length ? out.sort((a, b) => b.dates.length - a.dates.length) : null;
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
