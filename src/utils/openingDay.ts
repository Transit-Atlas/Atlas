import { DAY_TYPES, type DayType } from '../../shared/dayTypes';
import { localDow, localHour } from '../../shared/liveAgencyConfig';
import { serviceDayOf } from '../../shared/serviceDay';

/** The viewer's saved day, shared by the map and History (CIV-1433). */
export const DAY_PREF_KEY = 'atlas_pref_day';

/**
 * The day a screen opens on: the link's day, else the viewer's saved day, else today's service day.
 * The map and History both call this (CIV-1433: "the same exact logic as the main map").
 * #2168: today's service day is read as Live and the MCP read it (serviceDayOf, #1690): before 6 AM is the previous
 * day's service, so 1 AM Saturday opens on Weekday, beside the Late period the map opens on then. The clock is the
 * viewer's own, as the opening period's is when no agency is known yet.
 */
export function openingDay(fromLink: DayType | null | undefined, nowMs: number = Date.now()): DayType {
  if (fromLink != null) return fromLink;
  try {
    const saved = localStorage.getItem(DAY_PREF_KEY);
    if (saved && (DAY_TYPES as readonly string[]).includes(saved)) return saved as DayType;
  } catch {}
  return serviceDayOf(localDow(nowMs, undefined), localHour(nowMs, undefined)).day;
}

/** Save a day the viewer picked as their day (History's picker; the map saves through usePersistedFilterPref). */
export function saveDayPref(day: DayType): void {
  try { localStorage.setItem(DAY_PREF_KEY, day); } catch {}
}
