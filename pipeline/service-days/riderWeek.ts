// pickRiderWeek: the week the map reads, moved back to the last full listed week when a listing ends. Split out of serviceDays.ts (CIV-4132).
import type { GtfsCalendar } from '../../types/gtfs.js';
import { WEEKDAYS, type DayName } from '../../shared/rules/days.js';
import { DAY_NAMES, dayNumber, ymdOf } from './days.js';
import { type ServiceDayTableInput } from './types.js';
import { buildServiceDayTable } from './table.js';
import { pickServiceWeek, type ServiceWeek } from './serviceWeek.js';
import { runningWeekOf } from './runningWeek.js';
import { weekHasHoliday } from './publicHolidays.js';
import { anchorWeekOf, routesInWeek, routesLeftOutOfPick, skipAnchorWeekHolidays } from './anchorWeek.js';
import { findListingEnd, type ListingEnd, type ListingRoutes } from './listingEnd.js';

export interface RiderWeek {
  week: ServiceWeek;
  /** The anchor the week was picked at: the run's, or the last full listed week's (listingEnd). */
  anchor: string;
  listingEnd: ListingEnd | null;
  /**
   * The picked week as calendar.txt rows (each service flagged on the days it runs that week, over
   * a range around `referenceDate`, with no calendar_dates), so every reader of the calendar
   * (getActiveServiceIds, phase 1, corridors, converging origins) reads exactly this week.
   */
  calendar: GtfsCalendar[];
  referenceDate: string;
  /**
   * CIV-6050: why the running week is no ordinary one, or null: it holds a public holiday, or it is a break, short of the usual
   * (voted) week by a route or by BREAK_TRIP_SHARE of its weekday trips. History saves nothing from such a week.
   */
  unusual: 'holiday' | 'break' | null;
  /** CIV-5563: routes with trips in the anchor week that the voted week had none of; the anchor week was read instead (agency flag only). */
  anchorWeekRead?: string[];
  /** CIV-5563: routes with trips in the anchor week that the week read has none of (empty when the anchor week was read). The release gate never passes these lines as plain. */
  anchorWeekLeftOut: string[];
}

/** A running week with less than this share of the usual week's weekday trips is a break. */
const BREAK_TRIP_SHARE = 0.9;

/** Days either side of the picked week's reference date that its calendar rows cover. */
const RIDER_WEEK_RANGE_DAYS = 14;

/**
 * The week the map reads (stage 4): pickServiceWeek at the anchor, or, when most routes stopped
 * being listed (findListingEnd), in the last full listed week before that end. Input: the feed's
 * own calendar.txt (none for a calendar_dates-only feed, never parseGtfs' synthesized rows) and
 * calendar_dates, after the agency's filters.
 *
 * `anchorWeekWhenRoutesDrop` (agency opt-in, CIV-5563: WSF lists its central routes only about two
 * weeks ahead, so the voted week of a later month has none of them): when the picked week has no trips
 * for a route that has trips in the anchor's own week, that week is read instead. Off: unchanged.
 *
 * `runningWeek` (CIV-6050, the live map): the anchor's own week as it runs (runningWeekOf), with the public holidays of
 * `region` left out of the weekday, instead of the voted week. Off for History, which compares years and keeps the usual week.
 */
export function pickRiderWeek(input: Pick<ServiceDayTableInput, 'calendar' | 'calendarDates' | 'trips' | 'anchor'> & { routes?: ListingRoutes; fileDate?: string | null; anchorWeekWhenRoutesDrop?: boolean; runningWeek?: boolean; region?: string | null }): RiderWeek {
  const listingEnd = findListingEnd(input);
  const anchor = listingEnd ? ymdOf(dayNumber(listingEnd.date) - 6) : input.anchor;
  const table = buildServiceDayTable({ calendar: input.calendar, calendarDates: input.calendarDates, trips: input.trips, anchor });
  const running = input.runningWeek ? runningWeekOf(table, input.region) : null;
  const usual = pickServiceWeek(table);
  let week = running ?? usual;
  // The anchor's own week, read as it is: the routes it has that the voted week lacks (the gate reads them from the artifact).
  const anchorTable = anchor === input.anchor ? table : buildServiceDayTable({ calendar: input.calendar, calendarDates: input.calendarDates, trips: input.trips, anchor: input.anchor });
  const anchorWeek = anchorWeekOf(anchorTable);
  let anchorWeekLeftOut: string[] = [];
  // The running week is the anchor's own: a day it doesn't read as it stands is a holiday, outside the file or another timetable's.
  if (anchorWeek && !running) {
    const routesOfService = new Map<string, Set<string>>();
    for (const t of input.trips) routesOfService.set(t.service_id, (routesOfService.get(t.service_id) ?? new Set<string>()).add(t.route_id));
    anchorWeekLeftOut = routesLeftOutOfPick(routesInWeek(week, routesOfService), routesInWeek(anchorWeek, routesOfService));
  }
  let anchorWeekRead: string[] | undefined;
  if (!running && input.anchorWeekWhenRoutesDrop && anchorWeek && anchorWeekLeftOut.length > 0) {
    // CIV-5981: a holiday weekday of the anchor week reads the nearest regular date of that weekday.
    week = skipAnchorWeekHolidays(anchorWeek, anchorTable);
    anchorWeekRead = anchorWeekLeftOut;
    anchorWeekLeftOut = [];
  }
  const unusual = !running ? null : weekHasHoliday(running.weekStart!, input.region) ? 'holiday' : isBreak(running, usual, input.trips) ? 'break' : null;
  const dated = DAY_NAMES.map(day => week.dates[day]).filter((d): d is string => d != null);
  const referenceDate = week.dates.Wednesday ?? dated[Math.floor(dated.length / 2)] ?? anchor;
  const ids = [...new Set(DAY_NAMES.flatMap(day => week.services[day]))].sort();
  const flag = (id: string, day: DayName) => (week.services[day].includes(id) ? '1' : '0');
  const ref = dayNumber(referenceDate);
  const calendar: GtfsCalendar[] = ids.map(id => ({
    service_id: id,
    monday: flag(id, 'Monday'), tuesday: flag(id, 'Tuesday'), wednesday: flag(id, 'Wednesday'), thursday: flag(id, 'Thursday'),
    friday: flag(id, 'Friday'), saturday: flag(id, 'Saturday'), sunday: flag(id, 'Sunday'),
    start_date: ymdOf(ref - RIDER_WEEK_RANGE_DAYS),
    end_date: ymdOf(ref + RIDER_WEEK_RANGE_DAYS),
  }));
  return { week, anchor: anchorWeekRead ? input.anchor : anchor, listingEnd, calendar, referenceDate, unusual, anchorWeekLeftOut, ...(anchorWeekRead ? { anchorWeekRead } : {}) };
}

/** Whether the running week is short of the usual one: a weekday route of it is out, or its busiest weekday has under BREAK_TRIP_SHARE of the trips. */
function isBreak(running: ServiceWeek, usual: ServiceWeek, trips: ServiceDayTableInput['trips']): boolean {
  const perService = new Map<string, Map<string, number>>();
  for (const t of trips) {
    const routes = perService.get(t.service_id) ?? perService.set(t.service_id, new Map<string, number>()).get(t.service_id)!;
    routes.set(t.route_id, (routes.get(t.route_id) ?? 0) + 1);
  }
  const weekday = (week: ServiceWeek) => {
    const routes = new Set<string>();
    let most = 0;
    for (const day of WEEKDAYS) {
      let sum = 0;
      for (const id of week.services[day]) for (const [route, n] of perService.get(id) ?? []) { routes.add(route); sum += n; }
      most = Math.max(most, sum);
    }
    return { routes, most };
  };
  const now = weekday(running), then = weekday(usual);
  return now.most < then.most * BREAK_TRIP_SHARE || [...then.routes].some(r => !now.routes.has(r));
}
