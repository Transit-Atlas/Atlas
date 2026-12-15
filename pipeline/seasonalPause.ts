/**
 * CIV-1076: a seasonal pause. The map reads one week (pickRiderWeek); a route with trips in the file but
 * none that week may simply be between seasons (Telluride's Goose Oct 20 - Nov 22). For every such route,
 * the first later date it runs, within RESUME_LOOKAHEAD_DAYS. The release diff gate reads this to tell a
 * pause from a broken or partial feed: a dropped route that resumes later in the same file is a pause; one
 * that never runs again (Miami's partial zip) is not.
 */
import type { GtfsCalendar, GtfsCalendarDate } from '../types/gtfs.js';
import { CALENDAR_DAY_FIELDS } from '../shared/rules/days.js';
import { addDaysYmd, servicesRunningOn } from './serviceDates.js';
import { isPublicHoliday } from './serviceDays.js';

/** How far past the read week a route's next service counts as a resumption (as the listing-end lookahead). */
export const RESUME_LOOKAHEAD_DAYS = 400;

export function laterServiceByRoute(input: {
  calendar: readonly GtfsCalendar[];
  calendarDates: readonly GtfsCalendarDate[];
  trips: ReadonlyArray<{ route_id: string; service_id: string }>;
  /** The read week's dates (YYYYMMDD). */
  weekDates: readonly string[];
  horizonDays?: number;
}): Record<string, string> {
  if (input.weekDates.length === 0) return {};
  const weekServices = new Set<string>();
  for (const d of input.weekDates) for (const s of servicesRunningOn(input.calendar, input.calendarDates, d)) weekServices.add(s);
  const servicesByRoute = new Map<string, Set<string>>();
  for (const t of input.trips) {
    const set = servicesByRoute.get(t.route_id) ?? new Set<string>();
    set.add(t.service_id);
    servicesByRoute.set(t.route_id, set);
  }
  const waiting = new Map([...servicesByRoute].filter(([, services]) => ![...services].some(s => weekServices.has(s))));
  const out: Record<string, string> = {};
  if (waiting.size === 0) return out;
  // Only the waiting routes' services matter; a big feed's calendar_dates would otherwise be scanned every day.
  const waitingServices = new Set([...waiting.values()].flatMap(services => [...services]));
  const calendar = input.calendar.filter(c => waitingServices.has(c.service_id));
  const calendarDates = input.calendarDates.filter(cd => waitingServices.has(cd.service_id));
  const last = [...input.weekDates].sort().at(-1)!;
  for (let i = 1; i <= (input.horizonDays ?? RESUME_LOOKAHEAD_DAYS) && waiting.size > 0; i++) {
    const day = addDaysYmd(last, i);
    const running = servicesRunningOn(calendar, calendarDates, day);
    if (running.size === 0) continue;
    for (const [routeId, services] of waiting) {
      if ([...services].some(s => running.has(s))) { out[routeId] = day; waiting.delete(routeId); }
    }
  }
  return out;
}

/** CIV-3974: a route that left the map with no later service in the feed: the calendar that served it last, and its end. */
export interface EndedRoute {
  end: string;
  service: string;
  /** CIV-3979: the calendar's own name, where the feed gives one (calendar.txt service_name, Trillium feeds). */
  name?: string;
}

/**
 * CIV-3974: routes with trips in the file but none in the read week and none later (not in `resuming`): for each, the
 * service (calendar) whose last date is latest, and that date. The gate lists these lost lines with the date, so a
 * reviewer sees a calendar that ended with nothing replacing it (Advance Transit's "Nov - May" ending Dec 1, #2074).
 */
export function endedServiceByRoute(input: {
  calendar: readonly GtfsCalendar[];
  calendarDates: readonly GtfsCalendarDate[];
  trips: ReadonlyArray<{ route_id: string; service_id: string }>;
  weekDates: readonly string[];
  resuming: Readonly<Record<string, string>>;
}): Record<string, EndedRoute> {
  if (input.weekDates.length === 0) return {};
  const weekServices = new Set<string>();
  for (const d of input.weekDates) for (const s of servicesRunningOn(input.calendar, input.calendarDates, d)) weekServices.add(s);
  const servicesByRoute = new Map<string, Set<string>>();
  for (const t of input.trips) (servicesByRoute.get(t.route_id) ?? servicesByRoute.set(t.route_id, new Set()).get(t.route_id)!).add(t.service_id);
  // A service's last date: its calendar's end, or a later added date.
  const lastDate = new Map<string, string>();
  const later = (s: string, d: string | undefined) => { if (d && /^\d{8}$/.test(d) && d > (lastDate.get(s) ?? '')) lastDate.set(s, d); };
  const names = new Map<string, string>();
  for (const c of input.calendar) {
    later(c.service_id, c.end_date);
    const name = (c as { service_name?: string }).service_name?.trim();
    if (name) names.set(c.service_id, name);
  }
  for (const cd of input.calendarDates) if (String(cd.exception_type) === '1') later(cd.service_id, cd.date);
  // CIV-5439: the service whose last day it actually runs is latest (lastRunOfService), so a calendar that runs on no day
  // (MBTA's "canonical", 0000000 to 20270403) never names a line's end. Where none of a route's services runs at all,
  // its listed last dates decide as before: no date is made up.
  const runsLast = lastRunOfService(input.calendar, input.calendarDates);
  const out: Record<string, EndedRoute> = {};
  for (const [routeId, services] of servicesByRoute) {
    if (routeId in input.resuming || [...services].some(s => weekServices.has(s))) continue;
    const running = [...services].map(s => ({ s, d: runsLast(s) })).filter((x): x is { s: string; d: string } => x.d != null);
    const best = running.sort((a, b) => b.d.localeCompare(a.d) || a.s.localeCompare(b.s))[0];
    if (best) { out[routeId] = { end: best.d, service: best.s, ...(names.has(best.s) ? { name: names.get(best.s)! } : {}) }; continue; }
    const listed = [...services].filter(s => lastDate.has(s)).sort((a, b) => lastDate.get(b)!.localeCompare(lastDate.get(a)!) || a.localeCompare(b))[0];
    if (listed) out[routeId] = { end: lastDate.get(listed)!, service: listed, ...(names.has(listed) ? { name: names.get(listed)! } : {}) };
  }
  return out;
}

/** CIV-4398: how far back from a service's last listed date to look for a day it actually runs (calendar_dates may remove the tail). */
const LAST_RUN_LOOKBACK_DAYS = 400;

/**
 * CIV-4398: every route's last service date in the feed (YYYYMMDD): the latest day any of its services runs, after
 * calendar_dates removals and additions. The release gate reads the live artifact's dates: a line missing from a new feed
 * whose own service ended before its live feed did is seasonal, not lost (UTA 667, a summer shuttle).
 */
/**
 * CIV-4398: each service's last day it actually runs (YYYYMMDD, after calendar_dates removals and additions), walking back
 * from its last listed date up to LAST_RUN_LOOKBACK_DAYS; null where it runs on none of them (MBTA's all-zero
 * "canonical" calendar). The one walk: lastServiceByRoute and endedServiceByRoute (CIV-5439) both read it.
 */
export function lastRunOfService(calendar: readonly GtfsCalendar[], calendarDates: readonly GtfsCalendarDate[]): (service: string) => string | null {
  const listedLast = new Map<string, string>();
  const later = (s: string, d: string | undefined) => { if (d && /^\d{8}$/.test(d) && d > (listedLast.get(s) ?? '')) listedLast.set(s, d); };
  for (const c of calendar) later(c.service_id, c.end_date);
  for (const cd of calendarDates) if (String(cd.exception_type) === '1') later(cd.service_id, cd.date);
  const calendarBy = new Map<string, GtfsCalendar[]>();
  for (const c of calendar) (calendarBy.get(c.service_id) ?? calendarBy.set(c.service_id, []).get(c.service_id)!).push(c);
  const datesBy = new Map<string, GtfsCalendarDate[]>();
  for (const cd of calendarDates) (datesBy.get(cd.service_id) ?? datesBy.set(cd.service_id, []).get(cd.service_id)!).push(cd);
  const lastRun = new Map<string, string | null>();
  return (s: string): string | null => {
    if (lastRun.has(s)) return lastRun.get(s)!;
    const listed = listedLast.get(s);
    let found: string | null = null;
    if (listed) {
      const cal = calendarBy.get(s) ?? [], dates = datesBy.get(s) ?? [];
      for (let i = 0; i <= LAST_RUN_LOOKBACK_DAYS && !found; i++) {
        const day = addDaysYmd(listed, -i);
        if (servicesRunningOn(cal, dates, day).has(s)) found = day;
      }
    }
    lastRun.set(s, found);
    return found;
  };
}

/**
 * CIV-4398: every route's last service date in the feed (YYYYMMDD): the latest day any of its services runs, after
 * calendar_dates removals and additions. The release gate reads the live artifact's dates: a line missing from a new feed
 * whose own service ended before its live feed did is seasonal, not lost (UTA 667, a summer shuttle).
 */
export function lastServiceByRoute(input: {
  calendar: readonly GtfsCalendar[];
  calendarDates: readonly GtfsCalendarDate[];
  trips: ReadonlyArray<{ route_id: string; service_id: string }>;
}): Record<string, string> {
  const runsLast = lastRunOfService(input.calendar, input.calendarDates);
  const out: Record<string, string> = {};
  for (const t of input.trips) {
    const d = runsLast(t.service_id);
    if (d && d > (out[t.route_id] ?? '')) out[t.route_id] = d;
  }
  return out;
}

/**
 * CIV-5852: the feed gate's standing pause-vs-loss tree, from CIV-5844/5845/5846 (Blacksburg, Butler County, CATA).
 * A line the new output lacks is a pause only where every service serving it has no calendar start date, end date
 * or weekday running, its service comes only from calendar_dates additions, and the feed shows a restart date
 * later in the feed. It is a loss only where there is no restart and no service in any later feed period.
 * Anything else escalates. Guard: with no restart date anywhere a line is never a pause.
 */
export type PauseVsLoss = 'pause' | 'loss' | 'escalate';

export interface PauseLossService {
  serviceId: string;
  /** calendar.txt start_date, or null when the service has no usable calendar row dates. */
  startDate: string | null;
  endDate: string | null;
  /** True when a calendar row runs the service on any weekday. */
  runsWeekdays: boolean;
  /** calendar_dates additions (exception_type 1), YYYYMMDD, sorted. */
  addedDates: readonly string[];
}

export interface PauseVsLossResult {
  kind: PauseVsLoss;
  /** The validated restart date (YYYYMMDD) where the feed has one, else null. */
  restartDate: string | null;
  /** For a pause, the gate output note ("pause until <date>", the restart in the feed); else null. */
  note: string | null;
}

/** The serving services' shapes from raw calendar rows, for classifyPauseVsLoss (synthetic fixtures included). */
export function pauseLossServices(input: {
  calendar: readonly GtfsCalendar[];
  calendarDates: readonly GtfsCalendarDate[];
  serviceIds: readonly string[];
}): PauseLossService[] {
  const calendar = new Map(input.calendar.map(c => [c.service_id, c]));
  const added = new Map<string, string[]>();
  for (const d of input.calendarDates) if (String(d.exception_type) === '1') (added.get(d.service_id) ?? added.set(d.service_id, []).get(d.service_id)!).push(d.date);
  return [...new Set(input.serviceIds)].sort().map(serviceId => {
    const cal = calendar.get(serviceId);
    return {
      serviceId,
      startDate: cal?.start_date || null,
      endDate: cal?.end_date || null,
      runsWeekdays: cal ? CALENDAR_DAY_FIELDS.some(d => cal[d] === '1') : false,
      addedDates: (added.get(serviceId) ?? []).sort(),
    };
  });
}

export function classifyPauseVsLoss(input: {
  services: readonly PauseLossService[];
  /** First later service date for the line in this feed (YYYYMMDD), or null when no restart exists anywhere. */
  restartDate: string | null;
  /** Any service for the line in any later feed period. */
  hasLaterService: boolean;
}): PauseVsLossResult {
  const restartDate = input.restartDate && /^\d{8}$/.test(input.restartDate) ? input.restartDate : null;
  const datesOnly = input.services.length > 0
    && input.services.every(s => !s.startDate && !s.endDate && !s.runsWeekdays && s.addedDates.length > 0);
  if (datesOnly && restartDate && input.hasLaterService) return { kind: 'pause', restartDate, note: `pause until ${restartDate}` };
  if (!restartDate && !input.hasLaterService) return { kind: 'loss', restartDate: null, note: null };
  return { kind: 'escalate', restartDate, note: null };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_WORD = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const MONTH_RANGE = new RegExp(`\\b${MONTH_WORD}\\b\\s*(?:-|–|to|thru|through)\\s*\\b${MONTH_WORD}\\b`, 'i');

/**
 * CIV-3974: a calendar named for a month range ("Nov - May") that ends in another month, before the named one: the name
 * says it runs past its own end date. Returns the named last month ("May"), or null when the name holds no range or the
 * end falls in (or just after) the named month.
 */
export function calendarNameOutlivesEnd(service: string, endYmd: string): string | null {
  const m = MONTH_RANGE.exec(service);
  if (!m || !/^\d{8}$/.test(endYmd)) return null;
  const named = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
  const ended = Number(endYmd.slice(4, 6)) - 1;
  if (named < 0 || ended === named || ended === (named + 1) % 12) return null;
  return m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase();
}

/** Monday (YYYYMMDD) of the week holding a date. */
const mondayOf = (ymd: string): string => {
  const day = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8))).getUTCDay();
  return addDaysYmd(ymd, -((day + 6) % 7));
};
const weekOf = (monday: string): string[] => Array.from({ length: 7 }, (_, i) => addDaysYmd(monday, i));

/** How many weeks to look each way for one with no public holiday. */
const ORDINARY_WEEK_LOOK = 6;

/**
 * CIV-6064 (Atlas-Internal#1874): where the week of the run date holds a public holiday, the routes the read week lacks
 * that run in the nearest ordinary week (no public holiday) before it and in the nearest one after it. Such a route is out
 * for the holidays only, so the release gate holds it (MiWay 126 and 135, December 21); the anchor-week check (CIV-5563) reads the
 * holiday week itself and finds nothing. A route in a longer break, a term or a season, misses one of the two and stays a
 * pause. A feed that starts after the ordinary week before it can't show that week, so the week after decides alone.
 * Empty when the run date's own week is ordinary: the anchor-week check covers it. Pure.
 */
export function holidayGapRoutes(input: {
  calendar: readonly GtfsCalendar[];
  calendarDates: readonly GtfsCalendarDate[];
  trips: ReadonlyArray<{ route_id: string; service_id: string }>;
  /** The read week's dates (YYYYMMDD). */
  weekDates: readonly string[];
  runDate: string;
}): string[] {
  const monday = mondayOf(input.runDate);
  const ordinary = (m: string) => !weekOf(m).some(d => isPublicHoliday(d)); // either country's, as the week picker asks
  if (input.weekDates.length === 0 || ordinary(monday)) return [];
  const look = (step: 7 | -7) => Array.from({ length: ORDINARY_WEEK_LOOK }, (_, i) => addDaysYmd(monday, step * (i + 1))).find(ordinary);
  const services = (dates: readonly string[]) => new Set(dates.flatMap(d => [...servicesRunningOn(input.calendar, input.calendarDates, d)]));
  const routes = (running: ReadonlySet<string>) => new Set(input.trips.filter(t => running.has(t.service_id)).map(t => t.route_id));
  const before = look(-7), after = look(7);
  if (!after) return [];
  const read = routes(services(input.weekDates));
  const ranAfter = routes(services(weekOf(after)));
  const ranBefore = before ? routes(services(weekOf(before))) : new Set<string>();
  return [...ranAfter].filter(r => !read.has(r) && (ranBefore.size === 0 || ranBefore.has(r))).sort();
}
