/**
 * CIV-5219: the schedule period a GTFS zip's figures are read from: the calendar rows in force on the
 * reference date the pipeline picks (detectReferenceDate), from their first start to their last end.
 * The release gate compares the live zip's period with the new zip's: a different period that has
 * started is the agency's new schedule (Ryan, 2026-12-12: "But 1"), so its headway-shift goes
 * through as yellow; the same period re-read still holds for him.
 */
import { readFeedTables } from './archiveSelection.js';
import { calendarWithTrips } from './feedFreshness.js';
import { synthesizeCalendarFromDates } from './parseGtfs.js';
import { detectReferenceDate } from './transit-calendar.js';
import type { GtfsCalendar, GtfsCalendarDate } from '../types/gtfs.js';

/** A schedule period, YYYYMMDD to YYYYMMDD. */
export interface SchedulePeriod {
  start: string;
  end: string;
}

/** The period in force on the reference date picked as of `now`; null when no trip's service runs that day. */
export function schedulePeriodAt(
  calendar: GtfsCalendar[],
  calendarDates: GtfsCalendarDate[],
  trips: Array<{ service_id: string; route_id?: string }>,
  now: Date,
): SchedulePeriod | null {
  const withTrips = calendarWithTrips(calendar, calendarDates, trips.map(t => t.service_id));
  const rows = withTrips.calendar.length ? withTrips.calendar : synthesizeCalendarFromDates(withTrips.calendarDates);
  if (!rows.length) return null;
  const ref = detectReferenceDate(rows, withTrips.calendarDates, trips, now);
  const running = rows.filter(row => row.start_date <= ref && row.end_date >= ref);
  if (!running.length) return null;
  return {
    start: running.map(row => row.start_date).sort()[0],
    end: running.map(row => row.end_date).sort().at(-1)!,
  };
}

/** schedulePeriodAt for a zip, with the agency's excluded routes left out (#1140); null when unreadable. */
export async function zipSchedulePeriod(buf: Buffer, now: Date, excludeRouteShortNames?: readonly string[]): Promise<SchedulePeriod | null> {
  try {
    const { calendar, calendarDates, trips } = await readFeedTables(buf, excludeRouteShortNames);
    return schedulePeriodAt(
      calendar as unknown as GtfsCalendar[],
      calendarDates as unknown as GtfsCalendarDate[],
      trips as unknown as Array<{ service_id: string; route_id?: string }>,
      now,
    );
  } catch {
    return null;
  }
}

/** Ryan's rule (CIV-5219): the new period differs from the live one and has started by the run date. */
export function isNewStartedPeriod(live: SchedulePeriod | null, next: SchedulePeriod | null, todayYmd: string): boolean {
  if (!live || !next) return false;
  const differs = live.start !== next.start || live.end !== next.end;
  return differs && next.start <= todayYmd;
}

/** Display form for logs and the gate message. */
export function formatPeriod(period: SchedulePeriod): string {
  return `${period.start}-${period.end}`;
}
