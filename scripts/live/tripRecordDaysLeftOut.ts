/**
 * CIV-8092: the days an agency's trip record leaves out, because the service it ran is in no timetable it published. One day that
 * doesn't match stops the agency's whole window (live-gtfs-for-window.ts), so without this its good days wait too.
 *
 * A day is listed only once its timetable has been looked for and not found. Any other day that doesn't match still fails, and a
 * listed day that does match (the agency published it late) is saved as usual.
 */
import type { WindowDayMatch } from './live-gtfs-for-window';

export interface DayLeftOut { agency: string; date: string; reason: string }

export const TRIP_RECORD_DAYS_LEFT_OUT: readonly DayLeftOut[] = [
  { agency: 'brampton', date: '2026-12-31', reason: "New Year's Eve service that isn't in the published timetable: 9 of 787 trips matched (CIV-8092)" },
];

/** Why this day is left out, or null when it isn't listed. */
export function dayLeftOut(agency: string, date: string, list: readonly DayLeftOut[] = TRIP_RECORD_DAYS_LEFT_OUT): string | null {
  return list.find(d => d.agency === agency && d.date === date)?.reason ?? null;
}

/** The window's days with each listed one that doesn't match marked as left out, in place of its problem. */
export function leaveDaysOut(agency: string, rows: readonly WindowDayMatch[], list: readonly DayLeftOut[] = TRIP_RECORD_DAYS_LEFT_OUT): WindowDayMatch[] {
  return rows.map(r => {
    const leftOut = r.problem ? dayLeftOut(agency, r.date, list) : null;
    return leftOut ? { ...r, problem: null, leftOut } : r;
  });
}
