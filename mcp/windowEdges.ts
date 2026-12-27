/**
 * CIV-7335 (Transit-Atlas/Atlas-Internal#2307): the first and last trip of a combined_frequency reading, and "from" or "until" on its wait where
 * service starts or stops partway through the hours asked about: CTA's X9 read "every 12 min" for 6 PM to midnight, with its last bus at 8:14 PM.
 * Whether it starts or stops there is the card's own test (periodEdge), read from each end apart so that a route can do both.
 */
import { MINUTES_PER_DAY, asNextNight } from '../shared/rules/periods';
import { PERIOD_KEYS, PERIOD_MINUTES } from '../shared/config';
import { clockTime } from '../shared/timeText';
import { periodEdge } from '../pipeline/periodEdges';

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

export interface RunHours { first: string; last: string; from?: string; until?: string }

/**
 * `shown` is the trips of the window, `all` the route's trips all day, so service that runs on at the same spacing past the window's end isn't
 * taken for an end. Null with no trip in the window.
 */
export function runHours(shown: readonly number[], all: readonly number[], start: number, end: number): RunHours | null {
  const trips = onWindowClock(shown, start, end).filter(t => t >= start && t < end);
  if (!trips.length) return null;
  const first = trips[0], last = trips[trips.length - 1], clock = (t: number) => clockTime(t % MINUTES_PER_DAY);
  const every = [...new Set([...onWindowClock(all, start, end), ...trips])].sort((a, b) => a - b);
  // periodEdge also gives where a wait changes partway, with buses still running: only an edge at the first or last trip itself is service starting or stopping.
  const late = periodEdge(every, start, last + JUST_AFTER, Math.ceil(first - start))?.from === first;
  const stop = periodEdge(every, first, end, Math.ceil(end - last)), early = stop?.until === last && stop.then == null;
  return { first: clock(first), last: clock(last), ...(late ? { from: clock(first) } : {}), ...(early ? { until: clock(last) } : {}) };
}

/** A reading with its first and last trip, and its wait given only for the hours it holds. */
export function withRunHours<R extends { every: string }>(reading: R, hours: RunHours | null): R & { first?: string; last?: string } {
  if (!hours) return reading;
  const { first, last, from, until } = hours;
  // In headwayPeriodShape's words and order; "to" would read as the hours asked about, not as service stopping.
  const edge = [from && `from ${from}`, until && `until ${until}`].filter(Boolean).join(' ');
  return { ...reading, every: edge ? `${reading.every}${reading.every.startsWith('every') ? ' ' : ', '}${edge}` : reading.every, first, last };
}
