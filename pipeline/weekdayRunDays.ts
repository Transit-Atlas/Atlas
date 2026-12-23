/**
 * CIV-6368: the weekdays a part-week route direction runs on, for the "Thu–Fri only" label (#710) on cards, agency pages
 * and the MCP. Read from the feed's calendar over WEEKDAY_LABEL_WEEKS weeks from the reference date, not from the one
 * week the figures read, so a holiday or a semester's last week never reads as a part-week route:
 *  - a weekday counts when any trip of the direction runs that date (CCTA 344's one Wednesday trip is a Wednesday; the
 *    two-departure floor of weekdayServiceDaysByRouteDir is for tiers, not for naming days);
 *  - the label is the set of weekdays most weeks share, and only where more than half the weeks share it (TTC 400,
 *    running only Dec 21-Jan 3, and Cata 33, Mon-Tue only in the fall semester's last week, get none);
 *  - only a set of one to four weekdays is published;
 *  - none where the last week read adds a weekday, so a gap in the feed is no part-week route: Westmoreland's has no Friday trips
 *    from January 1 to February 4, and 12 of its routes read "Mon–Thu only". A holiday week's moved day changes nothing (CIV-6757);
 *  - beside it, the Saturday and Sunday the route (either direction) runs on in more than half of the same weeks, so RTC 907
 *    reads "Fri–Sat only", never "Fri only" (CIV-6757).
 * A synthesized direction is a guess from shapes, so such routes are read as a whole (as weekdayServiceDaysByRouteDir).
 */
import type { GtfsData } from '../types/gtfs.js';
import { WEEKDAYS, type DayName } from '../types/gtfs.js';
import { CALENDAR_DAY_FIELDS_SUNDAY_FIRST } from '../shared/rules/days.js';
import { dateToYmd } from '../shared/ymdDates.js';

/** How many weeks from the reference date the weekday label reads. */
export const WEEKDAY_LABEL_WEEKS = 8;

/** The days a part-week route direction runs: its weekdays, and the weekend days its route runs on (none: left out). */
export interface PartWeekRunDays { weekdayDays: DayName[]; weekendDays?: DayName[] }

const WEEKEND: DayName[] = ['Saturday', 'Sunday'];

export function weekdayRunDaysByRouteDir(
  gtfs: Pick<GtfsData, 'trips' | 'calendar' | 'calendarDates' | 'synthesizedDirectionRouteIds'>,
  referenceDate: string,
  weeks: number = WEEKDAY_LABEL_WEEKS,
): Map<string, PartWeekRunDays> {
  const start = new Date(Number(referenceDate.slice(0, 4)), Number(referenceDate.slice(4, 6)) - 1, Number(referenceDate.slice(6, 8)));
  // Back to that week's Monday, so each week read is Monday to Sunday.
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const added = new Map<string, Set<string>>();
  const removed = new Set<string>();
  for (const cd of gtfs.calendarDates ?? []) {
    if (cd.exception_type === '1') { const s = added.get(cd.date) ?? new Set<string>(); s.add(cd.service_id); added.set(cd.date, s); }
    else if (cd.exception_type === '2') removed.add(`${cd.service_id}|${cd.date}`);
  }
  const activeOn = (date: Date): Set<string> => {
    const ymd = dateToYmd(date);
    const field = CALENDAR_DAY_FIELDS_SUNDAY_FIRST[date.getDay()];
    const out = new Set<string>(added.get(ymd) ?? []);
    for (const cal of gtfs.calendar ?? []) {
      if (cal[field] === '1' && cal.start_date <= ymd && cal.end_date >= ymd && !removed.has(`${cal.service_id}|${ymd}`)) out.add(cal.service_id);
    }
    return out;
  };
  const synthesized = gtfs.synthesizedDirectionRouteIds;
  const keyOf = (trip: { route_id: string; direction_id?: string }) => `${trip.route_id}::${trip.direction_id?.trim() || '0'}`;
  const servicesByKey = new Map<string, Set<string>>();
  for (const trip of gtfs.trips ?? []) {
    const key = keyOf(trip);
    const s = servicesByKey.get(key) ?? new Set<string>(); s.add(trip.service_id); servicesByKey.set(key, s);
  }
  // A synthesized route's directions share the route's services.
  if (synthesized && synthesized.size > 0) {
    const byRoute = new Map<string, Set<string>>();
    for (const [key, services] of servicesByKey) {
      const routeId = key.slice(0, key.lastIndexOf('::'));
      if (!synthesized.has(routeId)) continue;
      const s = byRoute.get(routeId) ?? new Set<string>(); for (const id of services) s.add(id); byRoute.set(routeId, s);
    }
    for (const key of servicesByKey.keys()) {
      const all = byRoute.get(key.slice(0, key.lastIndexOf('::')));
      if (all) servicesByKey.set(key, all);
    }
  }
  const servicesByRoute = new Map<string, Set<string>>();
  for (const trip of gtfs.trips ?? []) {
    const s = servicesByRoute.get(trip.route_id) ?? new Set<string>(); s.add(trip.service_id); servicesByRoute.set(trip.route_id, s);
  }
  // Each week's weekday set per direction, as a key like "Thu,Fri", and the weeks each weekend day runs per route.
  const weekSets = new Map<string, Map<string, number>>();
  const lastWeek = new Map<string, DayName[]>();
  const weekendWeeks = new Map<string, number>();
  for (let w = 0; w < weeks; w++) {
    const active = [...WEEKDAYS, ...WEEKEND].map((_, i) => { const d = new Date(start); d.setDate(start.getDate() + w * 7 + i); return activeOn(d); });
    for (const [routeId, services] of servicesByRoute) WEEKEND.forEach((day, i) => {
      const on = active[WEEKDAYS.length + i];
      if ([...services].some(id => on.has(id))) weekendWeeks.set(`${routeId}::${day}`, (weekendWeeks.get(`${routeId}::${day}`) ?? 0) + 1);
    });
    for (const [key, services] of servicesByKey) {
      const days = WEEKDAYS.filter((_, i) => [...services].some(id => active[i].has(id)));
      const tally = weekSets.get(key) ?? new Map<string, number>();
      const setKey = days.join(',');
      tally.set(setKey, (tally.get(setKey) ?? 0) + 1);
      weekSets.set(key, tally);
      if (w === weeks - 1) lastWeek.set(key, days);
    }
  }
  const out = new Map<string, PartWeekRunDays>();
  for (const [key, tally] of weekSets) {
    const [setKey, count] = [...tally].sort((a, b) => b[1] - a[1])[0];
    if (count * 2 <= weeks || setKey === '') continue;
    const days = setKey.split(',') as DayName[];
    if (days.length < 1 || days.length >= WEEKDAYS.length) continue;
    if (lastWeek.get(key)?.some(day => !days.includes(day))) continue;
    const routeId = key.slice(0, key.lastIndexOf('::'));
    const weekendDays = WEEKEND.filter(day => (weekendWeeks.get(`${routeId}::${day}`) ?? 0) * 2 > weeks);
    out.set(key, { weekdayDays: days, ...(weekendDays.length > 0 ? { weekendDays } : {}) });
  }
  return out;
}
