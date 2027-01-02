/**
 * CIV-8180: a key is read twice before its question is asked. The templates work an answer out by route and direction; here every
 * departure at the stop is listed by itself, whatever direction or pattern the feed files it under, and the two must agree. Nothing is
 * shared with the first reading but the parsed timetable, so a trip left out of one shows. A key that differs is dropped, never asked.
 */
import { MINUTES_PER_DAY } from '../../shared/rules/periods';
import type { Feed, Trip, Visit, Wait } from './feed';

/** What one figure of a key was read from, for one date: enough to list it again. */
export interface Reading {
  date: string;
  /**
   * leaves: departures from the stops. starts: trips by their first stop. last: the latest departure from the stops. firstLast: the first
   * and last trips by their first stop, of those that reach the place named.
   */
  what: 'leaves' | 'starts' | 'last' | 'firstLast';
  /** The public route names read; null for every route. */
  routes: string[] | null;
  stops: string[];
  /** The stops that each place named after "toward" stands for. */
  toward: string[][];
  /** Every place named has to be reached by one of the departures (SLORTA 9S: no bus from there went on to one of the two). */
  each: boolean;
  start: number;
  end: number;
  /** Minutes after midnight of the date; null where only `count` was kept. */
  times: number[] | null;
  count?: number;
  wait?: Pick<Wait, 'trips' | 'typical' | 'longest' | 'longestFrom' | 'times'>;
}

/** "purple" and "purple A" (YRT's Viva Purple), or "5" and "5A": a question about one may be answered with the other's buses. */
export const namesOneService = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map(s => s.trim().toLowerCase()).sort((p, q) => p.length - q.length);
  return x === y || (x.length > 0 && y.startsWith(x) && /^[\s-]*[a-z]$/.test(y.slice(x.length)));
};

const minutes = (list: readonly number[]) => [...list].sort((a, b) => a - b).join(',');

/** Whether a visit is at one of these places: the stop itself, its station, or a stop of the same name. */
function atPlace(feed: Feed, ids: readonly string[]): (v: Visit) => boolean {
  const own = new Set(ids), known = ids.flatMap(id => feed.stops.get(id) ?? []), stations = new Set(known.map(s => s.station)), names = new Set(known.map(s => s.name).filter(Boolean));
  return v => { const s = feed.stops.get(v.stop); return own.has(v.stop) || (s != null && (stations.has(s.station) || names.has(s.name))); };
}

/** Every departure the reading names, listed trip by trip with no directions or patterns, and which places named are reached. */
export function listAgain(feed: Feed, r: Reading): { times: number[]; reached: boolean[] } {
  const stops = new Set(r.stops), places = r.toward.map(ids => atPlace(feed, ids)), times: number[] = [], reached = places.map(() => false);
  const trips: Trip[] = feed.routes.filter(x => r.routes == null || r.routes.some(n => namesOneService(n, x.name))).flatMap(x => x.trips);
  const byStart = r.what === 'starts' || r.what === 'firstLast';
  for (const before of [-1, 0, 1]) {
    const running = feed.servicesOn(feed.addDays(r.date, before));
    for (const t of trips) {
      if (!running.has(t.service)) continue;
      const end = t.visits.length - 1;
      for (let k = 0; k < (byStart ? 1 : end); k++) {
        const v = t.visits[k];
        if (!byStart && (!stops.has(v.stop) || !v.board || t.visits[k + 1].stop === v.stop)) continue;
        // A trip counted by its start is toward where it ends; any other, toward what it goes on to.
        const on = r.what === 'starts' ? [t.visits[end]] : t.visits.filter((x, m) => m > k && (x.alight || m === end));
        const there = places.map(at => on.some(at));
        if (places.length && !there.includes(true)) continue;
        for (const shift of t.shifts) {
          const at = v.depart + shift + before * MINUTES_PER_DAY;
          if (at < r.start || at >= r.end) continue;
          times.push(at);
          there.forEach((yes, i) => { if (yes) reached[i] = true; });
        }
      }
    }
  }
  return { times: times.sort((a, b) => a - b), reached };
}

/** The wait's figures worked out again from its own times. */
function sameFigures(w: NonNullable<Reading['wait']>): boolean {
  const t = [...new Set(w.times)].sort((a, b) => a - b), gaps: number[] = [];
  for (let i = 1; i < t.length; i++) gaps.push(t[i] - t[i - 1]);
  if (w.trips !== w.times.length) return false;
  if (!gaps.length) return w.typical == null && w.longest == null;
  const longest = Math.max(...gaps), least = (n: number) => gaps.filter(g => g <= n + 1e-6).length * 2 >= gaps.length, most = (n: number) => gaps.filter(g => g >= n - 1e-6).length * 2 >= gaps.length;
  return w.longest === longest && w.longestFrom === t[gaps.indexOf(longest)] && w.typical != null && least(w.typical) && most(w.typical) && middle(gaps) === w.typical;
}
function middle(gaps: readonly number[]): number {
  const s = [...gaps].sort((a, b) => a - b);
  while (s.length > 2) { s.shift(); s.pop(); }
  return s.reduce((a, b) => a + b, 0) / s.length;
}

/** Why a key can't be trusted, or null where both readings agree. */
export function checkKey(feed: Feed, reads: readonly Reading[]): string | null {
  for (const r of reads) {
    if (r.wait && !sameFigures(r.wait)) return 'its figures don\'t follow from its own times';
    if (r.wait && r.times && minutes(r.wait.times) !== minutes(r.times)) return 'its figures don\'t follow from its own times';
    const again = listAgain(feed, r);
    const own = r.what === 'last' ? again.times.slice(-1) : r.what === 'firstLast' ? [again.times[0], again.times[again.times.length - 1]].filter(t => t != null) : again.times;
    if (r.times ? minutes(own) !== minutes(r.times) : own.length !== r.count) return 'the two readings of the timetable differ';
    if (r.each && again.reached.includes(false)) return 'no bus from that stop goes on to a place it names';
  }
  return null;
}
