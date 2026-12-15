// The anchor week read as it is, and the routes a picked week leaves out of it (CIV-5563, WSF).
import { DAY_NAMES, HOLIDAY_WEEK_TRIP_SHARE, HOLIDAY_WEEK_WINDOW, dayNumber, ymdOf, dayIndex } from './days.js';
import { type ServiceDay, type ServiceDayTable } from './types.js';
import { median } from '../../shared/segmentStats.js';
import { type ServiceWeek } from './serviceWeek.js';

/**
 * The real Monday-Sunday week holding the table's anchor, each day read as it is (no vote), or null
 * when no date of that week runs any service. Days outside the table's dates stay empty.
 */
export function anchorWeekOf(table: ServiceDayTable): ServiceWeek | null {
  const anchor = dayNumber(table.anchor);
  const monday = anchor - dayIndex(anchor);
  const byDate = new Map(table.days.map(d => [d.date, d]));
  const cells = DAY_NAMES.map((_, i) => byDate.get(ymdOf(monday + i)) ?? null);
  if (!cells.some(c => c && c.signature !== '')) return null;
  const entries = <T>(f: (c: (typeof cells)[number]) => T) => Object.fromEntries(DAY_NAMES.map((day, i) => [day, f(cells[i])])) as Record<(typeof DAY_NAMES)[number], T>;
  const dated = cells.filter((c): c is NonNullable<typeof c> => c != null);
  return {
    weekStart: ymdOf(monday),
    dates: entries(c => c?.date ?? null),
    services: entries(c => c?.services ?? []),
    substituted: [],
    period: { start: dated[0].date, end: dated[dated.length - 1].date },
    votes: entries(c => (c ? { signature: c.signature, weeks: 1, of: 1 } : null)),
    skipped: [],
  };
}

/** Trips on a table day, from its `route:n` signature. */
export const tripsOf = (c: ServiceDay): number => (c.signature === '' ? 0 : c.signature.split(',').reduce((n, part) => n + Number(part.slice(part.lastIndexOf(':') + 1)), 0));

/**
 * CIV-5981: a weekday of the anchor week read as it is is a holiday when its trips are under HOLIDAY_WEEK_TRIP_SHARE of
 * both the busiest same weekday within HOLIDAY_WEEK_WINDOW weeks and the median of its own week's other weekdays (PVTA's
 * Christmas Friday: 96 trips, other days 1870-2398). Both, so a break week (every day lower) and a lighter usual Friday
 * stay as they are. Such a day reads the nearest date of the same weekday in the table that is not a holiday by the same
 * test (the later on a tie), and is listed as substituted and skipped. Weekends are read as they are. Pure.
 */
export function skipAnchorWeekHolidays(week: ServiceWeek, table: ServiceDayTable): ServiceWeek {
  const all = [...(table.history ?? []), ...table.days];
  const byNumber = new Map(all.map(c => [dayNumber(c.date), c]));
  const holiday = (c: ServiceDay): boolean => {
    const n = dayNumber(c.date);
    const d = dayIndex(n);
    if (d > 4) return false;
    const trips = tripsOf(c);
    const sameDay: number[] = [];
    for (let k = -HOLIDAY_WEEK_WINDOW; k <= HOLIDAY_WEEK_WINDOW; k++) { const o = byNumber.get(n + 7 * k); if (o) sameDay.push(tripsOf(o)); }
    const busiest = Math.max(...sameDay);
    const monday = n - d;
    const others = [0, 1, 2, 3, 4].filter(i => i !== d).map(i => byNumber.get(monday + i)).filter((o): o is ServiceDay => o != null).map(tripsOf);
    const usual = median(others);
    return busiest > 0 && trips < busiest * HOLIDAY_WEEK_TRIP_SHARE && usual != null && usual > 0 && trips < usual * HOLIDAY_WEEK_TRIP_SHARE;
  };
  const dates = { ...week.dates };
  const services = { ...week.services };
  const votes = { ...week.votes };
  const substituted = [...week.substituted];
  const skipped = [...week.skipped];
  DAY_NAMES.forEach((day, d) => {
    const date = week.dates[day];
    const own = date ? byNumber.get(dayNumber(date)) : undefined;
    if (!own || !holiday(own)) return;
    const n = dayNumber(own.date);
    const options = all.filter(c => dayIndex(dayNumber(c.date)) === d && c.date !== own.date && c.signature !== '' && !holiday(c))
      .sort((a, b) => Math.abs(dayNumber(a.date) - n) - Math.abs(dayNumber(b.date) - n) || dayNumber(b.date) - dayNumber(a.date));
    const sub = options[0];
    if (!sub) return;
    dates[day] = sub.date;
    services[day] = sub.services;
    votes[day] = { signature: sub.signature, weeks: 1, of: 1 };
    substituted.push(day);
    skipped.push({ date: own.date, day, reason: 'holiday', detail: `${tripsOf(own)} trips, under ${HOLIDAY_WEEK_TRIP_SHARE * 100}% of the same weekday nearby and of its own week; read ${sub.date} instead` });
  });
  if (substituted.length === week.substituted.length) return week;
  skipped.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { ...week, dates, services, votes, substituted, skipped };
}

/** The route_ids with trips on any day of a week's service_ids. */
export function routesInWeek(week: Pick<ServiceWeek, 'services'>, routesOfService: ReadonlyMap<string, ReadonlySet<string>>): Set<string> {
  const routes = new Set<string>();
  for (const day of DAY_NAMES) for (const id of week.services[day]) for (const r of routesOfService.get(id) ?? []) routes.add(r);
  return routes;
}

/** Routes with trips in the anchor week that the picked week has none of, sorted. Pure. */
export function routesLeftOutOfPick(picked: ReadonlySet<string>, anchorWeek: ReadonlySet<string>): string[] {
  return [...anchorWeek].filter(r => !picked.has(r)).sort();
}
