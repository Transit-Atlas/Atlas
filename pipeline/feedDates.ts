/**
 * A GTFS zip's own service dates and calendar tables (CIV-5611: split out of archiveSelection.ts, unchanged): what the
 * archive pick, refresh and the history scripts read from inside a zip.
 */
import JSZip from 'jszip';
import { parseCsv } from './parseGtfs.js';
import { calendarWithTrips, latestAdvertisedServiceDate, effectiveFeedStart, calendarBlanketYearEnd } from './feedFreshness.js';
import { isYmd } from '../shared/feedAvailability.js';
import { WEEKDAY_CALENDAR_FIELDS } from '../shared/rules/days.js';
import { ymdToDate } from '../shared/ymdDates.js';

export interface FeedDates {
  feedStart: string | null;
  /** Latest service date across feed_info, calendar.txt and calendar_dates.txt; uncapped. */
  feedExpiry: string | null;
  feedVersion: string | null;
  /** feed_info.txt feed_start_date alone; with feedStart it gives feedPeriodStart (#1359). */
  feedInfoStart?: string | null;
  /** feed_info.txt feed_end_date alone, for recordedFeedExpiry (#875). */
  feedInfoEnd: string | null;
  /** Latest service date from calendar.txt and added calendar_dates alone, for recordedFeedExpiry (#1039). */
  calendarOnlyEnd?: string | null;
  /** CIV-3979: feed_info.txt feed_contact_email (or feed_contact_url), who a held feed's email goes to. */
  feedContact?: string | null;
  /** CIV-5548: the calendar runs to a blanket year end (calendarBlanketYearEnd), for isRollingFeedEnd. */
  blanketYearEnd?: boolean;
}

/**
 * #1253: the zip's own date, the newest modification date of its .txt files (YYYYMMDD; zip times carry no
 * time zone, so the stored wall-clock date is read as is). Dates before 2000 or after `todayYmd` are
 * ignored. Null when none is usable. The listing-end safeguard reads it when Atlas never recorded when it
 * first obtained the file: Miami's April file, skipped as unchanged until September, is dated 20260421.
 */
export async function zipFileDate(buf: Buffer, todayYmd: string): Promise<string | null> {
  try {
    const zip = await JSZip.loadAsync(buf);
    const dates = Object.values(zip.files)
      .filter(entry => !entry.dir && entry.name.toLowerCase().endsWith('.txt'))
      .map(entry => entry.date.toISOString().slice(0, 10).replace(/-/g, ''))
      .filter(date => date >= '20000101' && date <= todayYmd)
      .sort();
    return dates.at(-1) ?? null;
  } catch {
    return null;
  }
}

/** The calendar tables of a GTFS zip, with an agency's excluded routes' trips and services left out (#1140). */
export interface FeedTables {
  feedInfo: Record<string, string>;
  calendar: Array<Record<string, string>>;
  calendarDates: Array<Record<string, string>>;
  trips: Array<Record<string, string>>;
}

/** Read feed_info, calendar, calendar_dates and trips from a GTFS zip (CIV-5219: shared by peekFeedDates and schedulePeriod). */
export async function readFeedTables(buf: Buffer, excludeRouteShortNames?: readonly string[]): Promise<FeedTables> {
  const zip = await JSZip.loadAsync(buf);
  const findEntry = (name: string) => zip.file(name) ?? zip.file(
    Object.keys(zip.files).find(f => f.endsWith(`/${name}`) && !zip.files[f].dir) ?? '',
  );
  const readRows = async (name: string): Promise<Array<Record<string, string>>> => {
    const entry = findEntry(name);
    if (!entry) return [];
    return parseCsv<Record<string, string>>(await entry.async('text'));
  };
  const feedInfo = (await readRows('feed_info.txt'))[0] ?? {};
  let calendar = await readRows('calendar.txt');
  let calendarDates = await readRows('calendar_dates.txt');
  let trips = await readRows('trips.txt');
  if (excludeRouteShortNames?.length) {
    const excluded = new Set(excludeRouteShortNames);
    const excludedRouteIds = new Set((await readRows('routes.txt')).filter(r => excluded.has(r.route_short_name ?? '')).map(r => r.route_id));
    if (excludedRouteIds.size > 0) {
      const keptServices = new Set(trips.filter(t => !excludedRouteIds.has(t.route_id)).map(t => t.service_id));
      calendar = calendar.filter(row => keptServices.has(row.service_id));
      calendarDates = calendarDates.filter(row => keptServices.has(row.service_id));
      trips = trips.filter(t => !excludedRouteIds.has(t.route_id));
    }
  }
  return { feedInfo, calendar, calendarDates, trips };
}

/**
 * Read the first and latest advertised service dates and feed_version from a GTFS zip.
 *
 * With `excludeRouteShortNames` (the agency's config), the calendar dates count only services
 * that a kept route's trips use, as the processed output does (#1140, CIV-829): an excluded route
 * running past the rest kept Snowmass "current" to Dec 29 while its kept route ended Nov 25.
 * feed_info's end date is feed-wide and stays as published.
 */
export async function peekFeedDates(buf: Buffer, excludeRouteShortNames?: readonly string[]): Promise<FeedDates> {
  try {
    const tables = await readFeedTables(buf, excludeRouteShortNames);
    const { feedInfo, trips } = tables;
    let { calendar, calendarDates } = tables;
    // #1768: only services some trip runs on set the archive's dates, as processing records them.
    ({ calendar, calendarDates } = calendarWithTrips(calendar, calendarDates, trips.map(t => t.service_id)));
    const calendarOnlyEnd = latestAdvertisedServiceDate({
      calendarEnds: calendar.map(row => row.end_date),
      calendarDates,
    });
    return {
      feedStart: effectiveFeedStart({
        feedInfoStart: feedInfo.feed_start_date,
        calendarStarts: calendar.map(row => row.start_date),
        calendarDates,
      }),
      feedExpiry: latestAdvertisedServiceDate({
        feedInfoEnd: feedInfo.feed_end_date,
        calendarEnds: calendar.map(row => row.end_date),
        calendarDates,
      }),
      feedVersion: feedInfo.feed_version || null,
      feedInfoStart: isYmd(feedInfo.feed_start_date) ? feedInfo.feed_start_date : null,
      feedInfoEnd: feedInfo.feed_end_date || null,
      calendarOnlyEnd,
      ...(calendarBlanketYearEnd(calendar, calendarOnlyEnd) ? { blanketYearEnd: true } : {}),
      feedContact: feedInfo.feed_contact_email?.trim() || feedInfo.feed_contact_url?.trim() || null,
    };
  } catch {
    return { feedStart: null, feedExpiry: null, feedVersion: null, feedInfoEnd: null };
  }
}

/**
 * CIV-6258: the feed's weekday services (a calendar.txt row with a weekday set, still running on or after `todayYmd`) when
 * not one trip in the whole file runs on a weekday from today on. The file says buses run on weekdays and lists none, so
 * a map built from it says the agency has no weekday service (Moose Jaw: a Monday-Friday calendar with its holidays, and
 * four Saturday trips). Empty when any trip runs on a coming weekday, or the calendar lists no weekdays at all (a
 * weekend-only agency). Excluded routes are not left out: their trips still show the file has weekdays.
 */
export function weekdayServicesWithoutTrips(tables: Pick<FeedTables, 'calendar' | 'calendarDates' | 'trips'>, todayYmd: string): string[] {
  const used = new Set(tables.trips.map(t => t.service_id));
  const weekdayRows = tables.calendar.filter(row => row.end_date >= todayYmd && row.start_date <= row.end_date && WEEKDAY_CALENDAR_FIELDS.some(day => row[day] === '1'));
  if (weekdayRows.some(row => used.has(row.service_id))) return [];
  const isWeekday = (ymd: string) => { const day = ymdToDate(ymd).getDay(); return day >= 1 && day <= 5; };
  if (tables.calendarDates.some(d => d.exception_type === '1' && isYmd(d.date) && d.date >= todayYmd && isWeekday(d.date) && used.has(d.service_id))) return [];
  return [...new Set(weekdayRows.map(row => row.service_id))];
}
