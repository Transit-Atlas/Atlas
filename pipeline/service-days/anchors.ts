// Anchors: firstFullWeekAnchor (archived zips) and monthAnchor (--anchor-month), with the week-in-force constants. Split out of serviceDays.ts (CIV-4132).
import { dayNumber, ymdOf, dayIndex } from './days.js';
import { isYmd } from '../../shared/feedAvailability.js';
import { type ServiceDayTableInput } from './types.js';
import { buildServiceDayTable } from './table.js';

/** A service with fewer than this share of a feed's trips is a token service to firstFullWeekAnchor (CIV-1641). */
const TOKEN_SERVICE_SHARE = 0.01;

/**
 * CIV-1101 Part B: the anchor for an archived zip (a History backfill), the Monday of its first
 * full Monday-Sunday week in force: the first Monday on or after the first date any service with
 * trips can run. The picker then reads the period in force from there, so a holiday is a day that
 * loses the vote, with no holiday list. null when the calendar holds no service.
 *
 * CIV-1641: a token service (under 1% of the feed's trips) doesn't start the period. CTA's 2021-23
 * zips keep one- and two-trip Blue Line shuttles in force months before the timetable, which put
 * the anchor on a week where only a shuttle runs. When no service is above the bar, they all count.
 */
export function firstFullWeekAnchor(input: Pick<ServiceDayTableInput, 'calendar' | 'calendarDates' | 'trips'>): string | null {
  const tripsPerService = new Map<string, number>();
  for (const t of input.trips) tripsPerService.set(t.service_id, (tripsPerService.get(t.service_id) ?? 0) + 1);
  const trips = input.trips.filter(t => tripsPerService.get(t.service_id)! >= input.trips.length * TOKEN_SERVICE_SHARE);
  const rows = { ...input, trips: trips.length ? trips : input.trips };
  const { span } = buildServiceDayTable({ ...rows, anchor: '20000103', weeksAfter: 1 });
  if (!span) return null;
  const start = dayNumber(span.start);
  const first = start + ((7 - dayIndex(start)) % 7);
  // CIV-1485: the week must be in force, with service on most of its days. KCM's Oct 2013 zip lists
  // holiday dates from Jan 1 2013 (Sunday service added on 8 single days), which put the anchor on a
  // January week where only those holidays run, and the period came out blank. Single added days
  // never make a week; with no such week the first Monday stands, as before.
  // CIV-1885: the days must also carry the feed's real service, not a sliver of it. WeGo's Oct 2018 zip keeps one
  // 50-trip weekday service in force from April, months before the 2,335-trip timetable starts in August; that April week
  // had 5 days in force and won, so the period showed 8 express routes. A day counts toward MIN_DAYS_IN_FORCE only when
  // it carries MIN_WEEK_TRIP_SHARE of the feed's busiest day (over the weeks searched). With no such week the old rule
  // (any trips) stands.
  const end = dayNumber(span.end);
  const weeks: Array<{ monday: number; dayTrips: number[] }> = [];
  for (let monday = first, n = 0; monday <= end && n < MAX_ANCHOR_WEEKS; monday += 7, n++) weeks.push({ monday, dayTrips: weekDayTrips(rows, monday) });
  const floor = Math.max(0, ...weeks.flatMap(w => w.dayTrips)) * MIN_WEEK_TRIP_SHARE;
  const inForce = (min: number) => weeks.find(w => w.dayTrips.filter(n => n >= min).length >= MIN_DAYS_IN_FORCE);
  return ymdOf((inForce(floor) ?? inForce(1))?.monday ?? first);
}
/** The trips of each day with service in the seven days from day number `monday` (days with no trips left out). */
function weekDayTrips(input: Pick<ServiceDayTableInput, 'calendar' | 'calendarDates' | 'trips'>, monday: number): number[] {
  const { days } = buildServiceDayTable({ ...input, anchor: ymdOf(monday), daysBefore: 0, weeksAfter: 1 });
  return days.filter(d => { const x = dayNumber(d.date); return x >= monday && x < monday + 7 && d.signature !== ''; }).map(d => signatureTrips(d.signature));
}
/**
 * CIV-4374: one zip's reading of the week from `weekStart` (YYYYMMDD), as firstFullWeekAnchor reads a week: the trips it
 * runs that week, and whether the week is in force (MIN_DAYS_IN_FORCE days with service). A History rebuild votes with it
 * between several archived zips of one period (history-v2-fetch-pinned.ts pickPeriodZipByVote).
 */
export function weekInForce(input: Pick<ServiceDayTableInput, 'calendar' | 'calendarDates' | 'trips'>, weekStart: string): { trips: number; days: number; inForce: boolean } {
  const dayTrips = weekDayTrips(input, dayNumber(weekStart));
  return { trips: dayTrips.reduce((a, b) => a + b, 0), days: dayTrips.length, inForce: dayTrips.length >= MIN_DAYS_IN_FORCE };
}
/** A day's trips: the sum of its trips-per-route signature (`route:n,...`). */
function signatureTrips(signature: string): number {
  let n = 0;
  for (const part of signature.split(',')) n += Number(part.slice(part.lastIndexOf(':') + 1)) || 0;
  return n;
}
/** firstFullWeekAnchor: a day under this share of the feed's busiest day doesn't count toward a week in force (CIV-1885). */
export const MIN_WEEK_TRIP_SHARE = 0.25;
/** firstFullWeekAnchor: days of a Monday-Sunday week with service for the week to count as in force (CIV-1485). */
const MIN_DAYS_IN_FORCE = 4;
/** firstFullWeekAnchor: weeks searched for one in force before falling back to the first Monday. */
const MAX_ANCHOR_WEEKS = 60;
/**
 * CIV-536: the Monday of the first full week of a month (the first Monday on or after the 1st), when the whole week
 * lies inside the feed's service dates; else null. backfill-history-v2 --anchor-month reads that week, so every
 * period of an agency compares the same season (existing History is mostly Sep-Dec).
 */
export function monthAnchor(year: number, month: number, feedStart: string | null | undefined, feedEnd: string | null | undefined): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null;
  const first = dayNumber(`${year}${String(month).padStart(2, '0')}01`);
  const monday = first + ((7 - dayIndex(first)) % 7);
  if (!isYmd(feedStart) || !isYmd(feedEnd)) return null;
  if (monday < dayNumber(feedStart) || monday + 6 > dayNumber(feedEnd)) return null;
  return ymdOf(monday);
}
