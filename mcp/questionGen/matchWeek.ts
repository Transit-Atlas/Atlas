/**
 * CIV-6875: which week of the feed Atlas read, and whether the zip is the timetable behind the live release (Strategy's rules 1
 * and 2). The live release's own trip list (its timetable index) is only compared by trip counts per route: the week that agrees
 * best is the one asked about, and an agency whose best week agrees on too few routes is skipped, since its feed has changed.
 */
import type { TimetableIndex } from '../../shared/timetable';
import { DAY_BIT } from '../../shared/timetable';
import type { DayType } from '../../shared/rules/days';
import { addDays, weekday, type Feed } from './feed';

/** Routes that must have the same trip count in the feed and the live release. The rest are saved as disagreements. */
export const MIN_AGREEMENT = 0.8;
export const WEEKS_AHEAD = 12;

const monday = (ymd: string) => addDays(ymd, -((weekday(ymd) + 6) % 7));
const DAY_NUMBER: Record<string, number> = { Monday: 0, Tuesday: 1, Wednesday: 2, Thursday: 3, Friday: 4, Saturday: 5, Sunday: 6 };

export interface WeekMatch { monday: string; agreement: number; dates: Record<DayType, string[]>; disagree: Array<{ route: string; day: DayType; feed: number; atlas: number }> }

export function matchWeek(feed: Feed, index: Pick<TimetableIndex, 'routes' | 'trips' | 'days'>, today: string): WeekMatch | null {
  const atlas = new Map<string, number>();
  for (const [route, , mask] of index.trips) for (const day of Object.keys(DAY_BIT) as DayType[]) if (mask & DAY_BIT[day]) {
    const k = `${index.routes[route][1]}|${day}`;
    atlas.set(k, (atlas.get(k) ?? 0) + 1);
  }
  const names = new Set(index.routes.map(r => r[1])), routes = feed.routes.filter(r => names.has(r.name));
  const days = (Object.keys(DAY_BIT) as DayType[]).filter(d => index.days[d] != null);
  if (!routes.length || !days.length) return null;
  let best: WeekMatch | null = null, bestScore = -1;
  for (let w = -1; w <= WEEKS_AHEAD; w++) {
    const start = addDays(monday(today), 7 * w), disagree: WeekMatch['disagree'] = [];
    let same = 0, total = 0;
    for (const day of days) {
      const on = feed.servicesOn(addDays(start, DAY_NUMBER[index.days[day]!] ?? 0));
      for (const r of routes) {
        const inFeed = r.trips.reduce((n, t) => n + (on.has(t.service) ? t.shifts.length : 0), 0), inAtlas = atlas.get(`${r.name}|${day}`) ?? 0;
        if (!inFeed && !inAtlas) continue;
        total++;
        if (inFeed === inAtlas) same++; else disagree.push({ route: r.name, day, feed: inFeed, atlas: inAtlas });
      }
    }
    const agreement = total ? same / total : 0;
    // Of weeks that agree as well, one with no holiday among its weekdays, whose thin service would pass as a right answer (GO
    // 12's one Christmas Day trip); then the nearest to now.
    const totals = [0, 1, 2, 3, 4].map(i => { const on = feed.servicesOn(addDays(start, i)); return routes.reduce((n, r) => n + r.trips.reduce((k, t) => k + (on.has(t.service) ? t.shifts.length : 0), 0), 0); });
    const evenness = Math.max(...totals) ? Math.round((Math.min(...totals) / Math.max(...totals)) * 10) : 0;
    const score = Math.round(agreement * 100) * 100 + evenness;
    if (!best || score > bestScore) {
      bestScore = score;
      const at = (d: DayType) => (index.days[d] == null ? [] : [addDays(start, DAY_NUMBER[index.days[d]!] ?? 0)]);
      best = { monday: start, agreement, disagree, dates: { Weekday: index.days.Weekday == null ? [] : [0, 1, 2, 3, 4].map(i => addDays(start, i)), Saturday: at('Saturday'), Sunday: at('Sunday') } };
    }
  }
  return best;
}
