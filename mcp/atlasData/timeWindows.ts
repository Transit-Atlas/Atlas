import { PERIOD_KEYS, PERIOD_MINUTES, type PeriodKey, periodWithHours } from '../../shared/config';
import { MINUTES_PER_DAY, TIME_PERIODS } from '../../shared/rules/periods';

// ---- Hours, trip times and combined frequency (CIV-1650 follow-up) ----

/** A clock time ("10:00", "10 AM", "6:30 pm", "18") as minutes after midnight; null when unreadable. */
export function parseClock(text: unknown): number | null {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*$/i.exec(String(text ?? ''));
  if (!m) return null;
  let h = +m[1];
  const min = m[2] ? +m[2] : 0;
  const ap = m[3]?.[0].toLowerCase();
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  return h > 30 || min > 59 ? null : h * 60 + min;
}

/**
 * #1629: a cut-off after midnight and before the service day's first part (6 AM) is that night's, as the server
 * instructions define the service day: ends_before "01:00" is 1 AM after the evening (25:00), never 1 AM before any
 * trip runs (which gave MiWay and Calgary 0 routes, and SEPTA's "02:00" 0 of 174). Null stays null.
 */
export function serviceNightClock(minutes: number | null): number | null {
  return minutes != null && minutes < TIME_PERIODS[0].startHour * 60 ? minutes + MINUTES_PER_DAY : minutes;
}

/** Whether a window starts before the first part of the day and ends by midnight (2 AM to 6 AM), so it is read both ways (startsInWindow). */
const earlyWindow = (w: { start: number; end: number }) => w.start < PERIOD_MINUTES[PERIOD_KEYS[0]].start && w.end <= MINUTES_PER_DAY;

/**
 * A time window for the service day. A clock window that starts before the first part of the day (12 AM–3 AM) can mean
 * the hours after midnight that belong to the day's late night (24:00–27:00), where the schedule writes them, or the
 * hours at its start (5 AM). Both are read: the starts that fall in the window shifted a day, folded into it.
 */
export function startsInWindow(starts: readonly number[], w: { start: number; end: number }): number[] {
  return starts.filter(t => windowHas(t, w)).map(t => (t >= w.end ? t - MINUTES_PER_DAY : t));
}

/**
 * CIV-5925: whether a departure falls in a window read only as the day's own start (4 AM is 4:00, never the day's 28:00
 * night tail), for the new day's first trips beside the previous day's late ones before 6 AM.
 */
export const dayStartHas = (t: number, w: { start: number; end: number }): boolean => t >= w.start && t < w.end;

/** Whether a departure (minutes in the service day) falls in a window, reading an early-morning window both ways (see startsInWindow). */
export function windowHas(t: number, w: { start: number; end: number }): boolean {
  if (t >= w.start && t < w.end) return true;
  return earlyWindow(w) && t >= w.start + MINUTES_PER_DAY && t < w.end + MINUTES_PER_DAY;
}

/** The Atlas periods a time window overlaps, with their own hours; an early-morning window also reads the night's hours (#1868: 2–6 AM is Overnight). */
export function periodsIn(start: number, end: number): string[] {
  const overlaps = (k: PeriodKey, s: number, e: number) => PERIOD_MINUTES[k].start < e && PERIOD_MINUTES[k].end > s;
  const shifted = earlyWindow({ start, end });
  return PERIOD_KEYS.filter(k => overlaps(k, start, end) || (shifted && overlaps(k, start + MINUTES_PER_DAY, end + MINUTES_PER_DAY)))
    .map(k => periodWithHours(k));
}
