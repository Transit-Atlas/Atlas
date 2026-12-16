import { periodKeyForHour } from './rules/periods';
import { serviceDayOf } from './serviceDay';
import type { TimePeriod } from './cardTypes';
import type { DayType } from './rules/days';

/**
 * CIV-4422 (Ryan, 2026-12-07: "default opens on now ... then in the url it says now as a property ... then if u change it
 * then the url shared link reflects that"): a Time picker's "Now" choice. A page opens on Now, which follows the clock; the
 * link says p=now; picking a period writes that period, so a shared link opens on what was chosen. The one helper every
 * Time picker reads, so no page works out "now" on its own.
 */
export const NOW_PERIOD = 'now' as const;

/** What a Time picker holds: a period, or Now (the period it is, by the clock). */
export type PeriodSetting = TimePeriod | typeof NOW_PERIOD;

/** How often a Now picker looks at the clock; periods change on the hour, so the map moves within half a minute of it. */
export const NOW_PERIOD_CHECK_MS = 30_000;

/**
 * The period it is now at an agency (its IANA timezone; the viewer's clock without one). After midnight and before 6 AM
 * is the previous service day's Late or Overnight, as the shared period rules read hours (periodKeyForHour).
 */
export function getNowPeriodForTimezone(timezone?: string | null, now: Date = new Date()): TimePeriod {
  if (!timezone) return periodKeyForHour(now.getHours()) ?? 'all';
  try {
    const hourStr = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: timezone }).format(now);
    // "24" at midnight in some locales/environments -- normalize to 0.
    const hour = parseInt(hourStr, 10) % 24;
    return periodKeyForHour(hour) ?? 'all';
  } catch {
    // Invalid/unrecognized IANA name (bad upstream agency_timezone value) -- don't crash the app over it.
    return periodKeyForHour(now.getHours()) ?? 'all';
  }
}

const DOW_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * The service day it is now in that zone (the viewer's clock without one), from the same clock read as
 * getNowPeriodForTimezone, so a Now day and its Now period always name a day/period pair that occurs there.
 * Before 6 AM is the previous service day, as serviceDayOf reads it.
 */
export function getNowDayForTimezone(timezone?: string | null, now: Date = new Date()): DayType {
  if (!timezone) return serviceDayOf(now.getDay(), now.getHours()).day;
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { weekday: 'short', hour: 'numeric', hour12: false, timeZone: timezone }).formatToParts(now).map(p => [p.type, p.value]));
    return serviceDayOf(DOW_SHORT.indexOf(parts.weekday), Number(parts.hour) % 24).day;
  } catch {
    // Invalid/unrecognized IANA name, as in getNowPeriodForTimezone: never crash over it.
    return serviceDayOf(now.getDay(), now.getHours()).day;
  }
}

/** The period a setting reads: itself, or for Now the period it is at that moment. */
export function resolvePeriodSetting(setting: PeriodSetting, timezone?: string | null, now: Date = new Date()): TimePeriod {
  return setting === NOW_PERIOD ? getNowPeriodForTimezone(timezone, now) : setting;
}

/** The period, or `fallback` where a picker's list lacks it (Live's bands stop at Evening; Fleet lists periods with figures). */
export function periodWithin<K extends string>(period: TimePeriod, keys: readonly K[], fallback: K): K {
  return (keys as readonly string[]).includes(period) ? period as K : fallback;
}

/** A Time picker's Now choice, for pickers that offer it: whether it is picked, and the call that picks it. */
export interface NowPeriodChoice {
  active: boolean;
  pick: () => void;
  /** Greyed out: no agency's clock to read (no agency open, at the centre, or in view), so Now cannot be picked. */
  disabled?: boolean;
}
