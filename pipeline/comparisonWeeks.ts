/**
 * CIV-7510: which two weeks a Studio schedule comparison sets side by side, so the pair follows the map by itself. Strategy's rule
 * (2027-01-01): the latest ordinary week of the map's file, up to the week the map shows, against the most recent earlier ordinary
 * week in which at least a tenth of the city's routes ran different start times. Weeks, not files: a file often holds two schedules,
 * and a new one often changes only its end date. Each week is read from the newest saved file that covers it.
 */
import type { GtfsData } from '../types/gtfs.js';
import { countedOnDifferentDays, isOneWeekOnly } from '../shared/comparedWeekday.js';
import { gtfsTimeToMinutes } from '../shared/connections.js';
import { ymdOf, dayNumber } from '../shared/dayNumbers.js';
import { ALL_DAYS, WEEKDAYS, type DayName } from '../shared/rules/days.js';
import { pairChanges } from '../shared/scheduleChangePairing.js';
import { studioSeason } from '../shared/studioBeforeAfter.js';
import { countOnComparedWeekday, type CountedWeekday } from './comparedWeekday.js';
import { readStopTimes } from './stopTimesView.js';
import { mondayOf } from './ordinaryService.js';
import { pickRiderWeek } from './service-days/riderWeek.js';

/** The share of a city's routes that must run different start times for a week to count as another schedule (CIV-7510). */
export const OTHER_SCHEDULE_SHARE = 0.1;
/** The weekday a comparison counts trips on, where a route runs then (pipeline/comparedWeekday.ts). */
const COUNTED: DayName = 'Wednesday';
const WEEK = { counted: COUNTED, leftOut: [] as DayName[] };
const WEEKEND = ALL_DAYS.filter(day => !WEEKDAYS.includes(day));

interface RouteStarts extends CountedWeekday { starts: Partial<Record<DayName, string>> }
export interface SavedWeek {
  /** YYYYMMDD. */
  monday: string;
  file: string;
  /** Each route's start times on each day, or null for a holiday or break week. */
  routes: ReadonlyMap<string, { longName: string | null; week: RouteStarts }> | null;
  /** The weekend days the file itself covers: a file that ends on a Friday says nothing about Saturday's service. */
  weekend: readonly DayName[];
}

/** The Wednesday a side of the comparison is read on. */
export const comparedDate = (monday: string): string => ymdOf(dayNumber(monday) + WEEKDAYS.indexOf(COUNTED));
const weeksApart = (monday: string, weeks: number): string => ymdOf(dayNumber(monday) + 7 * weeks);

/** Every Monday-to-Friday week a file covers, from its first up to `last` (a Monday), the ordinary ones with their routes' start times. */
export function savedWeeks(gtfs: GtfsData, file: string, { region, last }: { region?: string | null; last: string }): SavedWeek[] {
  const calendar = gtfs.calendarSynthesized ? [] : gtfs.calendar;
  const starts = [...gtfs.calendar.map(c => c.start_date), ...gtfs.calendarDates.filter(c => String(c.exception_type) === '1').map(c => c.date)].filter(d => /^\d{8}$/.test(d));
  if (!starts.length) return [];
  const ends = [...gtfs.calendar.map(c => c.end_date), ...gtfs.calendarDates.filter(c => String(c.exception_type) === '1').map(c => c.date)].filter(d => /^\d{8}$/.test(d));
  const lastDay = ends.reduce((a, b) => (b > a ? b : a));
  const first = new Map<string, { seq: number; at: number }>();
  for (const st of readStopTimes(gtfs)) {
    const seq = Number(st.stop_sequence), at = gtfsTimeToMinutes(st.departure_time) ?? gtfsTimeToMinutes(st.arrival_time);
    if (at == null || !Number.isFinite(seq) || seq >= (first.get(st.trip_id)?.seq ?? Infinity)) continue;
    first.set(st.trip_id, { seq, at: Math.floor(at) });
  }
  const repeats = new Map<string, string>();
  for (const f of gtfs.frequencies ?? []) repeats.set(f.trip_id, `${repeats.get(f.trip_id) ?? ''} every ${f.headway_secs} from ${f.start_time} to ${f.end_time}`);
  const route = new Map(gtfs.routes.map(r => [r.route_id, { label: String(r.route_short_name || r.route_long_name || r.route_id), longName: r.route_long_name || null }]));
  const byService = new Map<string, Array<{ route: string; start: string }>>();
  for (const t of gtfs.trips) {
    const list = byService.get(t.service_id) ?? byService.set(t.service_id, []).get(t.service_id)!;
    list.push({ route: t.route_id, start: `${String(first.get(t.trip_id)?.at ?? '?').padStart(4, '0')}${repeats.get(t.trip_id) ?? ''}` });
  }
  const input = { calendar, calendarDates: gtfs.calendarDates, trips: gtfs.trips, routes: gtfs.routes };
  const out: SavedWeek[] = [];
  for (let monday = mondayOf(starts.reduce((a, b) => (b < a ? b : a))); monday <= last; monday = weeksApart(monday, 1)) {
    const { week, unusual } = pickRiderWeek({ ...input, anchor: monday, runningWeek: true, region });
    // Another week was read, or a weekday stands in from one: the file doesn't cover this week.
    if (week.weekStart !== monday || WEEKDAYS.some(day => week.substituted.includes(day))) continue;
    if (unusual) { out.push({ monday, file, routes: null, weekend: [] }); continue; }
    if (WEEKDAYS.some(day => !week.services[day].length)) continue;
    const routes = new Map<string, { longName: string | null; week: RouteStarts }>();
    const weekend = WEEKEND.filter(day => !week.substituted.includes(day) && ymdOf(dayNumber(monday) + ALL_DAYS.indexOf(day)) <= lastDay);
    for (const day of [...WEEKDAYS, ...weekend]) {
      const times = new Map<string, string[]>();
      for (const id of week.services[day]) for (const t of byService.get(id) ?? []) {
        const { label, longName } = route.get(t.route) ?? { label: t.route, longName: null };
        if (!routes.has(label)) routes.set(label, { longName, week: { trips: 0, tripsByWeekday: {}, starts: {} } });
        (times.get(label) ?? times.set(label, []).get(label)!).push(t.start);
      }
      for (const [label, list] of times) {
        const own = routes.get(label)!.week;
        if (WEEKDAYS.includes(day)) own.tripsByWeekday![day] = list.length;
        own.starts[day] = list.sort().join(' ');
        if (day === COUNTED) own.trips = list.length;
      }
    }
    out.push({ monday, file, routes, weekend });
  }
  return out;
}

/** How many of the two weeks' routes ran different start times on the days the comparison itself reads: one weekday, Saturday and Sunday. A renamed route is one. */
export function routesThatDiffer(before: SavedWeek, after: SavedWeek): { changed: number; of: number } {
  const b = before.routes!, a = after.routes!;
  const all = [...new Set([...b.keys(), ...a.keys()])].map(route => ({ route, name: a.get(route)?.longName ?? b.get(route)?.longName ?? null, before: b.get(route)?.week ?? null, after: a.get(route)?.week ?? null }));
  const paired = pairChanges<RouteStarts, (typeof all)[number]>(all);
  const weekend = before.weekend.filter(day => after.weekend.includes(day));
  const changed = paired.filter(r => {
    if (weekend.some(day => r.before?.starts[day] !== r.after?.starts[day])) return true;
    const on = countOnComparedWeekday(r.before, r.after, { before: WEEK, after: WEEK });
    // As on the page: a part-week route in one week alone, or with no weekday in common, says nothing about a change.
    if (isOneWeekOnly(on) || countedOnDifferentDays(on.before, on.after)) return false;
    const day = on.after?.countedOn ?? on.before?.countedOn ?? COUNTED;
    return on.before?.starts[day] !== on.after?.starts[day];
  }).length;
  return { changed, of: paired.length };
}

const otherSchedule = (x: SavedWeek, y: SavedWeek): boolean => {
  const { changed, of } = routesThatDiffer(x, y);
  return of > 0 && changed >= of * OTHER_SCHEDULE_SHARE;
};

export interface ComparisonPair { before: SavedWeek; after: SavedWeek; changed: number; of: number; /** Whether `before` is another schedule, or only the oldest week there is. */ otherSchedule: boolean }

/**
 * The pair, from each week's newest file. Null when the map's file has no ordinary week yet, or no earlier one was saved: the last
 * comparison then stays. A week no ordinary week beside it agrees with is never the older side: it is one odd week, not a schedule.
 */
export function pickComparison(weeks: readonly SavedWeek[], mapFile: string, mapMonday: string): ComparisonPair | null {
  const ordinary = weeks.filter(w => w.routes && w.monday <= mapMonday).sort((x, y) => y.monday.localeCompare(x.monday));
  const at = ordinary.findIndex(w => w.file === mapFile);
  if (at < 0) return null;
  const after = ordinary[at];
  const earlier = ordinary.slice(at + 1).filter((w, i, all) => [i === 0 ? after : all[i - 1], all[i + 1]].some(beside => beside && !otherSchedule(w, beside)));
  const before = earlier.find(w => otherSchedule(w, after)) ?? earlier.at(-1);
  return before ? { before, after, ...routesThatDiffer(before, after), otherSchedule: otherSchedule(before, after) } : null;
}

export interface SavedFile {
  name: string;
  /** The last date it can cover, where its name says (archiveKeyEndDate). */
  end: string | null;
}

/**
 * Saved files, newest first. An old timetable added to the archive later (archiveSelection.ts, rule 1) was saved after it had ended, so
 * it counts as no newer than its last date: it never outranks the files that followed it, nor the map's own.
 */
export function savedNewestFirst<T extends SavedFile & { at: number }>(files: readonly T[]): T[] {
  const age = (f: T): number => Math.min(f.at, f.end === null ? Infinity : Date.UTC(Number(f.end.slice(0, 4)), Number(f.end.slice(4, 6)) - 1, Number(f.end.slice(6, 8)) + 1));
  return [...files].sort((a, b) => age(b) - age(a) || b.at - a.at);
}

/** A saved file that couldn't be fetched. It may hold the right week, so nothing is picked without it. */
export class NotFetchedError extends Error {}

/**
 * Reads a city's saved files, newest first, until no unread one could change the answer. A file with a fault of its own is left out;
 * one that couldn't be fetched stops the city, whose last comparison then stays.
 */
export async function findComparison(files: readonly SavedFile[], { mapFile, mapMonday, read, say = () => {} }: {
  mapFile: string;
  mapMonday: string;
  read: (file: SavedFile) => Promise<SavedWeek[]>;
  say?: (line: string) => void;
}): Promise<{ pair: ComparisonPair | null; weeks: SavedWeek[]; unread: SavedFile[] }> {
  const at = files.findIndex(f => f.name === mapFile);
  if (at < 0) throw new Error(`the map's file ${mapFile} isn't in the archive`);
  const weeks = new Map<string, SavedWeek>();
  // A file saved after the map's own isn't on the map yet.
  const unread = files.slice(at);
  let pair: ComparisonPair | null = null;
  while (unread.length) {
    const file = unread.shift()!;
    try {
      for (const week of await read(file)) if (!weeks.has(week.monday)) weeks.set(week.monday, week);
    } catch (e) {
      if (e instanceof NotFetchedError) throw e;
      say(`${file.name} left out: ${e instanceof Error ? e.message : e}`);
    }
    pair = pickComparison([...weeks.values()], mapFile, mapMonday);
    if (!pair && file.name === mapFile && ![...weeks.values()].some(w => w.routes)) break;
    if (!pair?.otherSchedule) continue;
    // The week before the older side is read too: it may be what shows that side isn't one odd week.
    let gap = weeksApart(pair.before.monday, -1);
    while (weeks.has(gap)) gap = weeksApart(gap, 1);
    if (gap >= pair.after.monday || !unread.some(f => f.end === null || f.end >= gap)) break;
  }
  return { pair, weeks: [...weeks.values()], unread };
}

/** Whether dates from `start` to `end` hold a week of this date's season, before its own week. */
export function holdsSeasonBefore(start: string, end: string, date: string): boolean {
  const season = studioSeason(date), last = [end, ymdOf(dayNumber(mondayOf(date)) - 1)].sort()[0];
  for (let day = start; day <= last; day = ymdOf(dayNumber(day) + 7)) if (studioSeason(day) === season) return true;
  return start <= last && studioSeason(last) === season;
}
