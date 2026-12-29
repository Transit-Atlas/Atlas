/**
 * CIV-7307: a route's buses and waits by day, hours, direction and stop, listed from the agency's timetable with this
 * check's own reader (gtfs.ts). No app code here.
 */
import { DAY_TYPES } from '../../../shared/rules/days';
import { MINUTES_PER_DAY, PERIOD_MINUTES, type PeriodKey } from '../../../shared/rules/periods';
import { readCheckFeed, type Departure } from './gtfs';
import { clock, feedRouteIds, middleWait, timetables } from './judge';

export interface Asked {
  /** The route's number or id. */
  route: string;
  day: string;
  /** The service date to read from (YYYYMMDD). */
  date: string;
  /** A part of the day, or "6-9" in hours (up to 30). Left out: the whole day. */
  hours?: string;
  direction?: string;
  /** A stop id, or words from its name. Left out: each trip, first stop to last. */
  stop?: string;
}

function windowOf(hours: string | undefined): { start: number; end: number } {
  if (!hours) return { start: 0, end: Infinity };
  if (hours in PERIOD_MINUTES) return PERIOD_MINUTES[hours as PeriodKey];
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(hours);
  if (!m || +m[2] <= +m[1]) throw new Error(`Hours are one of ${Object.keys(PERIOD_MINUTES).join(', ')}, or "6-9".`);
  return { start: +m[1] * 60, end: +m[2] * 60 };
}

/** A departure's minute inside the window, after midnight counted either way it is written; null outside it. */
function inside(min: number, { start, end }: { start: number; end: number }): number | null {
  if (min >= start && min < end) return min;
  return end !== Infinity && min + MINUTES_PER_DAY >= start && min + MINUTES_PER_DAY < end ? min + MINUTES_PER_DAY : null;
}

function waits(minutes: number[]): string {
  const times = [...new Set(minutes.map(Math.round))].sort((a, b) => a - b);
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  return gaps.length ? `waits ${gaps.join(' ')}; typical ${middleWait(gaps)}, longest ${Math.max(...gaps)} min` : 'no wait to measure';
}

export async function listBuses(zip: Buffer | Uint8Array, asked: Asked): Promise<string> {
  if (!(DAY_TYPES as readonly string[]).includes(asked.day)) throw new Error(`The day is one of ${DAY_TYPES.join(', ')}.`);
  const window = windowOf(asked.hours);
  let feed = await readCheckFeed(zip, new Set());
  const stops = !asked.stop ? [] : feed.stopIds.has(asked.stop) ? [asked.stop]
    : [...feed.stopNames].filter(([, name]) => name.toLowerCase().includes(asked.stop!.toLowerCase())).map(([id]) => id);
  if (asked.stop && !stops.length) throw new Error(`No stop "${asked.stop}" in the timetable.`);
  if (stops.length) feed = await readCheckFeed(zip, new Set(stops));
  const route = feed.routes.find(r => r.id === asked.route) ?? feed.routes.find(r => r.shortName === asked.route);
  if (!route) throw new Error(`No route "${asked.route}" in the timetable.`);
  const ids = feedRouteIds({ feed, releaseDate: asked.date, publishedRouteIds: new Set([route.id]) }, { routeId: route.id, route: route.shortName });
  const starts = [...ids].flatMap(id => feed.starts.get(id) ?? []);
  const sets = timetables(feed, new Set(starts.map(s => s.serviceId)), asked.day, asked.date);
  const heading = `Route ${route.shortName || route.id}, ${asked.day}, ${asked.hours ?? 'all day'}, the timetable most ${asked.day} dates from ${asked.date} run`;
  if (!sets.length) return `${heading}\nNo ${asked.day} service.\n`;
  const out = [heading + (sets.length > 1 ? ` (${sets.length - 1} other timetables run on some dates)` : '')];
  const wanted = (d: { dir: string; serviceId: string }) => sets[0].has(d.serviceId) && (asked.direction == null || d.dir === asked.direction);
  const directions = [...new Set(starts.filter(wanted).map(s => s.dir))].sort();
  for (const dir of directions) {
    const way = `Direction ${dir || '(not given)'}`;
    if ([...ids].some(id => feed.twoWay.has(`${id}|${dir}`))) out.push(`${way} holds both ways: read each bus's destination.`);
    if (!stops.length) {
      const trips = starts.filter(s => wanted(s) && s.dir === dir).map(s => ({ min: inside(s.min, window), end: s.end - s.min })).filter(s => s.min != null).sort((a, b) => a.min! - b.min!);
      out.push(`\n${way}, trips by the time they start`, ...trips.map(s => `  ${clock(s.min!)}-${clock(s.min! + s.end)}`), `  ${trips.length} trips; ${waits(trips.map(s => s.min!))}`);
      continue;
    }
    for (const stop of stops) {
      const marked = (map: Map<string, Departure[]>, note: string) => (map.get(stop) ?? []).filter(d => ids.has(d.routeId) && d.dir === dir && wanted(d))
        .map(d => ({ min: inside(d.min, window), note, d })).filter(b => b.min != null);
      const boards = marked(feed.departures, '');
      const rows = [...boards, ...marked(feed.again, ' (a second pass by the same trip)'), ...marked(feed.arrivals, ' (arrives only)')].sort((a, b) => a.min! - b.min!);
      if (!rows.length) continue;
      out.push(`\n${way}, stop ${feed.stopNames.get(stop)} (${stop})`,
        ...rows.map(b => `  ${clock(b.min!)}${b.d.estimated ? '~' : ''}  ${b.d.headsign || '(no sign)'}, ends at ${b.d.lastStopName}${b.note}`),
        `  ${boards.length} buses to board; ${waits(boards.map(b => b.min!))}`);
    }
  }
  if (out.length === 1) out.push('No bus in these hours.');
  return `${out.join('\n')}\n`;
}
