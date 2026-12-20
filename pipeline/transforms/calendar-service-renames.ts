import type { GtfsData } from '../../types/gtfs.js';

/**
 * CIV-6175: an agency's hand-checked calendar row renames. Tangipahoa's trips all run on service "mtwtf", whose only
 * calendar.txt row is listed as "WD" (Monday to Friday, the feed's whole date range) and serves no trips, so the feed
 * reads as having no service at all. The entry gives the calendar row the service_id the trips use, so they run on its
 * days, with the feed's own calendar_dates exceptions for that service (its holidays) still applied.
 * The row is renamed only while the feed still shows exactly this: a calendar row `from` that no trip uses, trips on
 * `to`, and no calendar row for `to`. A feed that fixes it is left as published and the entry shows up as stale.
 * No general rule: every entry is listed and checked by hand.
 */
export interface CalendarServiceRename {
  /** The calendar.txt row's service_id, exactly. */
  from: string;
  /** The service_id the trips use. */
  to: string;
}

export interface CalendarServiceRenameResult {
  gtfs: GtfsData;
  renamed: number;
  /** Entries the feed no longer matches. */
  stale: CalendarServiceRename[];
}

export function renameCalendarServices(gtfs: GtfsData, renames: readonly CalendarServiceRename[]): CalendarServiceRenameResult {
  const calendarIds = new Set((gtfs.calendar ?? []).map(c => c.service_id));
  const tripServices = new Set((gtfs.trips ?? []).map(t => t.service_id));
  const live = renames.filter(r => calendarIds.has(r.from) && !tripServices.has(r.from) && tripServices.has(r.to) && !calendarIds.has(r.to));
  const byFrom = new Map(live.map(r => [r.from, r.to]));
  const calendar = byFrom.size ? (gtfs.calendar ?? []).map(c => (byFrom.has(c.service_id) ? { ...c, service_id: byFrom.get(c.service_id)! } : c)) : gtfs.calendar;
  return { gtfs: byFrom.size ? { ...gtfs, calendar } : gtfs, renamed: live.length, stale: renames.filter(r => !live.includes(r)) };
}
