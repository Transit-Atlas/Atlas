/**
 * CIV-7335 (Transit-Atlas/Atlas-Internal#2307): the first and last trip of a combined_frequency reading, and "from" or "until" on its wait where
 * service starts or stops partway through the hours asked about: CTA's X9 read "every 12 min" for 6 PM to midnight, with its last bus at 8:14 PM.
 * Whether it starts or stops there is the card's own test (periodEdge), read from each end apart so that a route can do both.
 */
import { MINUTES_PER_DAY, PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN, asNextNight } from '../shared/rules/periods';
import { PERIOD_KEYS, PERIOD_MINUTES } from '../shared/config';
import { clockTime } from '../shared/timeText';
import { periodEdge } from '../pipeline/periodEdges';
import { breakAfter } from './atlasData/serviceBreaks';

/** Just past a trip, so a window that ends there still holds it. */
const JUST_AFTER = 0.001;

/**
 * A route's day on the clock of the hours read. The timetable can write 5:10 AM as 5:10 or 29:10, and 1 AM as 1:00 or 25:00: hours that run past
 * midnight take each time both ways, as their wait is read (forCrossMidnightWindow), and hours before the first part of the day take the
 * night's as clock times, as startsInWindow does.
 */
export function onWindowClock(times: readonly number[], start: number, end: number): number[] {
  const day = end > MINUTES_PER_DAY ? [...times, ...asNextNight(times)] : start < PERIOD_MINUTES[PERIOD_KEYS[0]].start ? [...times, ...times.filter(t => t >= MINUTES_PER_DAY).map(t => t - MINUTES_PER_DAY)] : [...times];
  return [...new Set(day)].sort((a, b) => a - b);
}

/**
 * Whether the wait between two trips may be the hours with no service at night, between the last bus and the morning's first: it takes in some of
 * Overnight and is longer than the shared limit for a night's last trips.
 */
export function isNightBreak(from: number, to: number): boolean {
  const { start, end } = PERIOD_MINUTES.overnight;
  return to - from > PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN && [-2 * MINUTES_PER_DAY, -MINUTES_PER_DAY, 0, MINUTES_PER_DAY].some(by => from < end + by && to > start + by);
}

/** `next` and `before`: the trip after an `until` and the one before a `from`, where service runs on that day at a slower pace (the card's test says "until" there too). */
export interface RunHours { first: string; last: string; from?: string; until?: string; next?: string; before?: string }

/**
 * `shown` is the trips of the window, `all` the route's trips all day, so service that runs on at the same spacing past the window's end isn't
 * taken for an end. Null with no trip in the window.
 */
export function runHours(shown: readonly number[], all: readonly number[], start: number, end: number): RunHours | null {
  const trips = onWindowClock(shown, start, end).filter(t => t >= start && t < end);
  if (!trips.length) return null;
  const first = trips[0], last = trips[trips.length - 1], clock = (t: number) => clockTime((t + MINUTES_PER_DAY) % MINUTES_PER_DAY);
  const every = [...new Set([...onWindowClock(all, start, end), ...trips])].sort((a, b) => a - b);
  // periodEdge also gives where a wait changes partway, with buses still running: only an edge at the first or last trip itself is service starting or stopping.
  const late = periodEdge(every, start, last + JUST_AFTER, Math.ceil(first - start))?.from === first;
  const stop = periodEdge(every, first, end, Math.ceil(end - last)), early = stop?.until === last && stop.then == null;
  // MiWay's Kipling to Square One, weekday 6 AM to 10:15 PM, read "every 14 min until 9:50 PM" with buses at 10:20, 10:50 and 11:20.
  const round = all.flatMap(t => [t - MINUTES_PER_DAY, t, t + MINUTES_PER_DAY]);
  const next = early ? Math.min(...round.filter(t => t > last && t >= end)) : Infinity, before = late ? Math.max(...round.filter(t => t < first && t < start)) : -Infinity;
  return {
    first: clock(first), last: clock(last),
    ...(late ? { from: clock(first), ...(Number.isFinite(before) && !isNightBreak(before, first) ? { before: clock(before) } : {}) } : {}),
    ...(early ? { until: clock(last), ...(Number.isFinite(next) && !isNightBreak(last, next) ? { next: clock(next) } : {}) } : {}),
  };
}

/** A reading with its first and last trip, and its wait given only for the hours it holds. */
export function withRunHours<R extends { every: string }>(reading: R, hours: RunHours | null): R & { first?: string; last?: string; tripBefore?: string; nextTrip?: string } {
  if (!hours) return reading;
  const { first, last, from, until, next, before } = hours;
  // With too few trips for a wait there is no pace to end: "too few trips for a regular frequency, from 5:28 AM" read as the shortage starting then.
  if (reading.every.startsWith('too few')) return { ...reading, first, last };
  // In headwayPeriodShape's words and order; "to" would read as the hours asked about, not as service stopping.
  const edge = [from && `from ${from}`, until && `until ${until}`].filter(Boolean).join(' ');
  // "10 trips until 8:14 PM, with waits from 1 to 56 min": after the waits, "until" would read as part of them.
  const every = !edge ? reading.every : /^\d+ (trips|departures), with/.test(reading.every) ? reading.every.replace(',', ` ${edge},`) : `${reading.every}${reading.every.startsWith('every') ? ' ' : ', '}${edge}`;
  return { ...reading, every, first, last, ...(before ? { tripBefore: before } : {}), ...(next ? { nextTrip: next } : {}) };
}

/** A route whose first or last trip of the day is inside the hours read, while others there run without it. `departures` and `longest` are the hours it's missing from; no `longest` where that wait may be the night break (CIV-7296). `until` is when a route that stops for a break past those hours runs again. */
export interface RouteEdge { route: string; edge: 'first' | 'last'; at: number; until?: number; others: string[]; departures: number; longest: number | null }

/**
 * CIV-7404: each route that stops or starts partway through the hours read while others run, in time order, with the departures left without it and the
 * longest wait among them, its own trip included (Calgary 8 and 105, Sunday 6 to 10 PM: the 105's last is at 8:53 PM, and the 8 alone leaves waits up to 35 min).
 */
export function routesPartway(routes: ReadonlyMap<string, { shown: readonly number[]; all: readonly number[] }>, { start, end }: { start: number; end: number }): RouteEdge[] {
  const out: RouteEdge[] = [];
  const atNight = start < PERIOD_MINUTES[PERIOD_KEYS[0]].start || end > MINUTES_PER_DAY;
  /**
   * Whether a route has another trip past this one, on the clock of these hours. In hours that take in the night, one after the night break is the next service, not the same.
   * After the last one of an evening, a bus written 0:30 is that night's too, while the next morning's first is past the break.
   */
  const runsOn = (all: readonly number[], at: number, edge: 'first' | 'last') => {
    const day = onWindowClock(all, start, end), next = edge === 'first' ? day.filter(t => t < at).at(-1) : day.find(t => t > at);
    if (next == null) return edge === 'last' && !atNight && asNextNight(all).some(to => to > at && !isNightBreak(at, to));
    const [from, to] = next < at ? [next, at] : [at, next];
    return !(atNight && isNightBreak(from, to));
  };
  for (const [route, { shown, all }] of routes) {
    if (!shown.length) continue;
    for (const edge of ['first', 'last'] as const) {
      const at = edge === 'first' ? Math.min(...shown) : Math.max(...shown), beyond = (t: number) => (edge === 'first' ? t < at : t > at);
      // One that runs again only after a break past these hours has stopped in them too (Strategy, 2026-12-25): 7 to 9 AM and 3 to 6 PM, asked 8 AM to 2 PM.
      const until = edge === 'last' && runsOn(all, at, edge) ? breakAfter(all, at) : null;
      if (until != null ? until < end : runsOn(all, at, edge)) continue;
      const without = [...routes].map(([name, r]) => ({ name, times: r.shown.filter(beyond) })).filter(r => r.times.length);
      const times = [...new Set([at, ...without.flatMap(r => r.times)])].sort((a, b) => a - b);
      if (times.length < 2) continue;
      const waits = times.slice(1).map((to, i) => ({ minutes: Math.round(to - times[i]), from: times[i], to })), [longest] = waits.sort((a, b) => b.minutes - a.minutes);
      out.push({ route, edge, at, ...(until != null ? { until } : {}), others: without.map(r => r.name), departures: times.length - 1, longest: isNightBreak(longest.from, longest.to) ? null : longest.minutes });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
