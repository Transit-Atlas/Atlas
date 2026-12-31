/**
 * CIV-7517: a route two agencies' files both hold is shown once. The agency whose copy is hidden names the other in its config
 * (`shownUnder`: route number -> agency, the same number in both files). Every refresh checks each pair again on the two files the
 * release is built from, and `excludeRouteShortNames` on either agency is the outcome:
 * both current and the trips match: under the named agency; one file ended: under the other; trips differ or both ended: both, by name.
 */
import { publishedRouteNumber } from '../shared/publishedRouteNumber.js';
import JSZip from 'jszip';
import { readRows } from './connectionTimetables.js';
import { peekFeedDates } from './feedDates.js';
import { feedServiceEnd, isFeedExpired } from './refreshMeta.js';
import { SAME_PLACE_METRES } from './vehiclePatterns.js';
import { metresBetween, type LatLon } from '../shared/geoDistance.js';
import { CALENDAR_DAY_FIELDS_SUNDAY_FIRST } from '../shared/rules/days.js';
import { addDaysYmd, ymdToDate } from '../shared/ymdDates.js';

export interface ShownOnceAgency {
  slug: string;
  /** Route number -> the agency it is normally shown under instead. */
  shownUnder?: Record<string, string>;
  excludeRouteShortNames?: string[];
}
export interface ShownOncePair { route: string; usual: string; other: string }
export type ShownOnceSide = 'usual' | 'other' | 'both';
export interface ShownOnceVerdict { show: ShownOnceSide; why: string }

type Row = Record<string, string>;
type Place = LatLon | null;
interface RouteTrip { service: string; start: string; from: Place; to: Place }
export interface RouteCopy {
  ended: boolean;
  /** The first and last date (YYYYMMDD) the file covers; null where it gives none. */
  first: string | null;
  last: string | null;
  trips: RouteTrip[];
  calendar: Row[];
  calendarDates: Row[];
  /** Trips given as "every N minutes", which can't be matched one by one. */
  byFrequency: boolean;
}

/** How far ahead two files with far-off end dates are compared. */
const DAYS_AHEAD = 400;

export function shownOncePairs(agencies: readonly ShownOnceAgency[]): ShownOncePair[] {
  return agencies.flatMap(a => Object.entries(a.shownUnder ?? {}).map(([route, usual]) => ({ route, usual, other: a.slug })));
}

/** One agency's copy of a route, read from its GTFS zip. */
export async function readRouteCopy(buf: Buffer, route: string, todayYmd: string): Promise<RouteCopy> {
  const zip = await JSZip.loadAsync(buf);
  const rows = (name: string) => readRows(zip, name);
  const ids = new Set((await rows('routes.txt')).filter(r => publishedRouteNumber(r) === route).map(r => r.route_id));
  const trips = (await rows('trips.txt')).filter(t => ids.has(t.route_id));
  const ends = new Map<string, { first: Row; last: Row }>(trips.map(t => [t.trip_id, null as never]));
  for (const s of trips.length ? await rows('stop_times.txt') : []) {
    if (!ends.has(s.trip_id)) continue;
    const seen = ends.get(s.trip_id);
    const at = Number(s.stop_sequence);
    ends.set(s.trip_id, {
      first: !seen || at < Number(seen.first.stop_sequence) ? s : seen.first,
      last: !seen || at > Number(seen.last.stop_sequence) ? s : seen.last,
    });
  }
  const places = new Map<string, Place>((await rows('stops.txt')).map(s => [s.stop_id, s.stop_lat?.trim() && s.stop_lon?.trim() ? { lat: Number(s.stop_lat), lon: Number(s.stop_lon) } : null]));
  const dates = await peekFeedDates(buf);
  const end = feedServiceEnd({ feedInfoEnd: dates.feedInfoEnd, feedExpiry: dates.feedExpiry, calendarOnlyEnd: dates.calendarOnlyEnd }, todayYmd);
  return {
    ended: isFeedExpired(end, todayYmd),
    first: dates.feedStart,
    last: end,
    trips: trips.flatMap(t => {
      const e = ends.get(t.trip_id);
      return e ? [{ service: t.service_id, start: (e.first.departure_time || e.first.arrival_time || '').trim().padStart(8, '0'), from: places.get(e.first.stop_id) ?? null, to: places.get(e.last.stop_id) ?? null }] : [];
    }),
    calendar: await rows('calendar.txt'),
    calendarDates: await rows('calendar_dates.txt'),
    byFrequency: (await rows('frequencies.txt')).some(f => ends.has(f.trip_id)),
  };
}

/** The trips of a route on one date, by the file's own calendar. */
function tripsOn(copy: RouteCopy, date: string): RouteTrip[] {
  const day = CALENDAR_DAY_FIELDS_SUNDAY_FIRST[ymdToDate(date).getDay()];
  const on = new Set(copy.calendar.filter(c => c[day] === '1' && c.start_date <= date && date <= c.end_date).map(c => c.service_id));
  for (const d of copy.calendarDates) if (d.date === date) { if (d.exception_type === '1') on.add(d.service_id); else on.delete(d.service_id); }
  return copy.trips.filter(t => on.has(t.service));
}

const samePlace = (a: Place, b: Place) => !!a && !!b && metresBetween(a, b) <= SAME_PLACE_METRES;
const sameBus = (a: RouteTrip, b: RouteTrip) => a.start === b.start && samePlace(a.from, b.from) && samePlace(a.to, b.to);

/** Where a route shows, from the two copies in the files being published. */
export function shownOnceVerdict(usual: RouteCopy, other: RouteCopy, todayYmd: string): ShownOnceVerdict {
  if (usual.ended && other.ended) return { show: 'both', why: 'both files have ended' };
  if (other.ended) return usual.trips.length ? { show: 'usual', why: 'the other file has ended' } : { show: 'both', why: 'the current file has no trips on it and the other has ended' };
  if (usual.ended) return other.trips.length ? { show: 'other', why: 'the usual file has ended' } : { show: 'both', why: 'the current file has no trips on it and the usual one has ended' };
  if (usual.byFrequency || other.byFrequency) return { show: 'both', why: 'a file gives it as "every N minutes", so its trips can\'t be matched' };
  const start = [usual.first, other.first].filter((d): d is string => !!d).sort().at(-1) ?? todayYmd;
  const end = [addDaysYmd(todayYmd, DAYS_AHEAD), usual.last, other.last].filter((d): d is string => !!d).sort()[0];
  // The days left; where they hold no trip (a weekend at the end of a file), the days both files covered before.
  return matchTrips(usual, other, [start, todayYmd].sort()[1], end)
    ?? matchTrips(usual, other, start, end)
    ?? { show: 'both', why: 'the two files have no day in common to match' };
}

/** Whether every trip of the other copy is in the usual one on each date; null where neither date nor trip is there to match. */
function matchTrips(usual: RouteCopy, other: RouteCopy, from: string, to: string): ShownOnceVerdict | null {
  let compared = 0;
  for (let date = from; date <= to; date = addDaysYmd(date, 1)) {
    const left = tripsOn(usual, date);
    for (const trip of tripsOn(other, date)) {
      const at = left.findIndex(t => sameBus(t, trip));
      if (at < 0) return { show: 'both', why: `the ${trip.start.slice(0, 5)} trip on ${date} isn't in the usual agency's file` };
      left.splice(at, 1);
      compared++;
    }
  }
  return compared ? { show: 'usual', why: `all ${compared} trips from ${from} to ${to} are in both files` } : null;
}

export const hidesRoute = (agency: ShownOnceAgency, route: string): boolean => !!agency.excludeRouteShortNames?.includes(route);

/** The routes this agency leaves out because the agency they are paired with shows them now: route number -> that agency. */
export function shownElsewhere(slug: string, agencies: readonly ShownOnceAgency[]): Record<string, string> {
  const bySlug = new Map(agencies.map(a => [a.slug, a]));
  const agency = bySlug.get(slug);
  return Object.fromEntries(shownOncePairs(agencies).flatMap(({ route, usual, other }) => {
    const partner = bySlug.get(slug === usual ? other : slug === other ? usual : '');
    return agency && partner && hidesRoute(agency, route) && !hidesRoute(partner, route) ? [[route, partner.slug]] : [];
  }));
}

/** Of the routes left out for another agency (shownElsewhere), those that agency's files in this release have: the configs say who should show one, the files who does. */
export function shownInRelease(elsewhere: Record<string, string>, linesOf: (slug: string) => ReadonlySet<string> | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(elsewhere).filter(([route, slug]) => linesOf(slug)?.has(route)));
}

/** Sets whether an agency leaves the route out, with the reason docs/data/AGENCY_EXCEPTIONS.md needs. */
export function setHidden(agency: ShownOnceAgency & { exceptionNotes?: Record<string, unknown> }, pair: ShownOncePair, hide: boolean, date: string): void {
  const rest = (agency.excludeRouteShortNames ?? []).filter(r => r !== pair.route);
  const next = hide ? [...rest, pair.route] : rest;
  if (next.length) agency.excludeRouteShortNames = next; else delete agency.excludeRouteShortNames;
  const notes = { ...agency.exceptionNotes };
  if (!next.length) delete notes.excludeRouteShortNames;
  else notes.excludeRouteShortNames ??= { reason: `Shown once, under ${agency.slug === pair.other ? pair.usual : pair.other}: both agencies' files hold it.`, issue: 'CIV-7517', date };
  if (Object.keys(notes).length) agency.exceptionNotes = notes; else delete agency.exceptionNotes;
}
