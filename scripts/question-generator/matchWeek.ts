/**
 * CIV-6875: which week of the feed Atlas read, and whether the zip is the timetable behind the live release (Strategy's rules 1
 * and 2). The live release's own trip list (its timetable index) is only compared by trip counts per route: the week that agrees
 * best is the one asked about, and an agency whose best week agrees on too few routes is skipped, since its feed has changed.
 */
import type { TimetableIndex } from '../../shared/timetable';
import { DAY_BIT } from '../../shared/timetable';
import type { DayType } from '../../shared/rules/days';
import { addDays, tripCountOn, weekday, type Feed } from './feed';

/** Routes that must have the same trip count in the feed and the live release. The rest are saved as disagreements. */
export const MIN_AGREEMENT = 0.8;
export const WEEKS_AHEAD = 12;
/** A weekday with less than this share of its usual trips is a holiday, never what "on weekdays" asks about (CIV-6971). */
export const HOLIDAY_SHARE = 0.8;

/**
 * CIV-7295: days around Christmas and New Year's are never what "on weekdays" or "on Saturdays" asks about, however much runs, the day
 * Atlas read included: they are read on the nearest ordinary week, or left out where the feed has none.
 */
const HOLIDAYS = new Set(['1224', '1225', '1226', '1231', '0101']);
export const isHoliday = (ymd: string) => HOLIDAYS.has(ymd.slice(4));

const monday = (ymd: string) => addDays(ymd, -((weekday(ymd) + 6) % 7));
const DAY_NUMBER: Record<string, number> = { Monday: 0, Tuesday: 1, Wednesday: 2, Thursday: 3, Friday: 4, Saturday: 5, Sunday: 6 };

/** Each route's trips by day type in the live release: "504|Weekday" to its count. */
export function atlasTrips(index: Pick<TimetableIndex, 'routes' | 'trips'>): Map<string, number> {
  const atlas = new Map<string, number>();
  for (const [route, , mask] of index.trips) for (const day of Object.keys(DAY_BIT) as DayType[]) if (mask & DAY_BIT[day]) {
    const k = `${index.routes[route][1]}|${day}`;
    atlas.set(k, (atlas.get(k) ?? 0) + 1);
  }
  return atlas;
}

export interface WeekMatch { monday: string; agreement: number; dates: Record<DayType, string[]>; disagree: Array<{ route: string; day: DayType; feed: number; atlas: number }> }

/** A temporary timetable lasts at most this many weeks (CIV-8180: Brampton's week of December 21, Blacksburg's four Sundays to January 10; a winter break can be five). */
export const TEMPORARY_WEEKS = 5;
/** Trip totals this close are one timetable. */
const SAME_TOTAL = 0.01;
/** CIV-8180: whether a date falls in a few weeks with fewer trips than the same weekday both before and after them. */
export function isReduced(ymd: string, tripsOn: (ymd: string) => number): boolean {
  const own = tripsOn(ymd), edge = (way: 1 | -1) => {
    for (let w = 1; w <= TEMPORARY_WEEKS; w++) {
      const d = addDays(ymd, 7 * w * way), n = tripsOn(d);
      if (!isHoliday(d) && Math.abs(n - own) > SAME_TOTAL * own) return { more: n > own, weeks: w };
    }
    return null;
  };
  if (!own) return false;
  const before = edge(-1), after = edge(1);
  return before != null && after != null && before.more && after.more && before.weeks + after.weeks - 1 <= TEMPORARY_WEEKS;
}

/**
 * CIV-6971: Monday to Friday of the week, with a holiday read on the nearest week's usual day of that name instead. BC Transit's
 * Fraser Valley matched the week of December 21, and Christmas Day's one trip was the answer for Fridays. The day Atlas read
 * (`keep`) stays as it is, but for the days around Christmas and New Year's and a temporary timetable.
 */
export function usualDays(start: string, days: readonly number[], keep: number, tripsOn: (ymd: string) => number): string[] {
  return days.flatMap(i => {
    const weeks = Array.from({ length: WEEKS_AHEAD + 2 }, (_, k) => addDays(start, 7 * (k - 1) + i)), counts = new Map(weeks.map(d => [d, tripsOn(d)]));
    const running = [...counts.values()].filter(n => n > 0).sort((a, b) => a - b), least = HOLIDAY_SHARE * (running[running.length >> 1] ?? 0), date = addDays(start, i);
    if (!isHoliday(date) && !isReduced(date, tripsOn) && (i === keep || counts.get(date)! >= least)) return [date];
    const away = (d: string) => Math.abs(weeks.indexOf(d) - 1);
    const usual = weeks.filter(d => !isHoliday(d) && !isReduced(d, tripsOn) && counts.get(d)! > 0 && counts.get(d)! >= least).sort((a, b) => away(a) - away(b))[0];
    return usual ? [usual] : isHoliday(date) ? [] : [date];
  });
}

export function matchWeek(feed: Feed, index: Pick<TimetableIndex, 'routes' | 'trips' | 'days'>, today: string): WeekMatch | null {
  const atlas = atlasTrips(index), names = new Set(index.routes.map(r => r[1])), routes = feed.routes.filter(r => names.has(r.name));
  const days = (Object.keys(DAY_BIT) as DayType[]).filter(d => index.days[d] != null);
  if (!routes.length || !days.length) return null;
  const everyTrip = routes.flatMap(r => r.trips);
  let best: WeekMatch | null = null, bestScore = -1;
  for (let w = -1; w <= WEEKS_AHEAD; w++) {
    const start = addDays(monday(today), 7 * w), disagree: WeekMatch['disagree'] = [];
    let same = 0, total = 0;
    for (const day of days) {
      const date = addDays(start, DAY_NUMBER[index.days[day]!] ?? 0);
      for (const r of routes) {
        const inFeed = tripCountOn(feed, r.trips, date), inAtlas = atlas.get(`${r.name}|${day}`) ?? 0;
        if (!inFeed && !inAtlas) continue;
        total++;
        if (inFeed === inAtlas) same++; else disagree.push({ route: r.name, day, feed: inFeed, atlas: inAtlas });
      }
    }
    const agreement = total ? same / total : 0;
    // Of weeks that agree as well, one with no holiday among its weekdays, whose thin service would pass as a right answer (GO
    // 12's one Christmas Day trip); then the nearest to now.
    const totals = [0, 1, 2, 3, 4].map(i => tripCountOn(feed, everyTrip, addDays(start, i)));
    const evenness = Math.max(...totals) ? Math.round((Math.min(...totals) / Math.max(...totals)) * 10) : 0;
    const score = Math.round(agreement * 100) * 100 + evenness;
    if (!best || score > bestScore) {
      bestScore = score;
      const tripsOn = (d: string) => tripCountOn(feed, everyTrip, d);
      const read = (d: DayType, list?: readonly number[]) => { const keep = DAY_NUMBER[index.days[d] ?? ''] ?? 0; return index.days[d] == null ? [] : usualDays(start, list ?? [keep], keep, tripsOn); };
      best = { monday: start, agreement, disagree, dates: { Weekday: read('Weekday', [0, 1, 2, 3, 4]), Saturday: read('Saturday'), Sunday: read('Sunday') } };
    }
  }
  return best;
}
