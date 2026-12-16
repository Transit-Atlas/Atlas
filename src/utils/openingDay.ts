import { DAY_TYPES, type DayType } from '../../shared/dayTypes';
import { localDow, localHour } from '../../shared/liveAgencyConfig';
import { serviceDayOf } from '../../shared/serviceDay';

/**
 * The day the viewer picked, shared by the map and History (CIV-1433). CIV-6204: the older `atlas_pref_day` is never read,
 * since the map also wrote there the day it happened to open on: someone whose first visit was a Saturday opened on Saturday
 * service from then on. A day picked before this is picked once more.
 */
export const DAY_PREF_KEY = 'atlas_pref_day_picked';

/** The viewer's saved day from an earlier visit, when there is one. */
function savedDay(): DayType | undefined {
  try {
    const saved = localStorage.getItem(DAY_PREF_KEY);
    if (saved && (DAY_TYPES as readonly string[]).includes(saved)) return saved as DayType;
  } catch {}
  return undefined;
}

/** Where an opening day came from: a link, the saved day, or the free clock fallback (no pick anywhere). */
export function openingDaySource(fromLink: DayType | null | undefined): 'link' | 'saved' | 'clock' {
  if (fromLink != null) return 'link';
  return savedDay() ? 'saved' : 'clock';
}

/**
 * The day a screen opens on: the link's day, else the viewer's saved day, else today's service day.
 * The map and History both call this (CIV-1433: "the same exact logic as the main map").
 * #2168: today's service day is read as Live and the MCP read it (serviceDayOf, #1690): before 6 AM is the previous
 * day's service, so 1 AM Saturday opens on Weekday, beside the Late period the map opens on then. The clock is the
 * viewer's own, as the opening period's is when no agency is known yet.
 * A saved day is the day the viewer picked in an earlier visit (CIV-1433), so it stays, even beside a Now period.
 * Only the free fallback follows the shared Now clock once an agency zone is known (useNowDay in App and Interval),
 * because no pick anywhere has claimed the day.
 */
export function openingDay(fromLink: DayType | null | undefined, nowMs: number = Date.now()): DayType {
  if (fromLink != null) return fromLink;
  return savedDay() ?? serviceDayOf(localDow(nowMs, undefined), localHour(nowMs, undefined)).day;
}

/** Save a day the viewer picked as their day (History's picker; the map saves through usePersistedFilterPref). */
export function saveDayPref(day: DayType): void {
  try { localStorage.setItem(DAY_PREF_KEY, day); } catch {}
}
