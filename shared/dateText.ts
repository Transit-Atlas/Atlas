/**
 * Every date the site shows, written in one place (CIV-1569).
 *
 * The rule:
 * - shortDate: "Oct 12, 2026". The month's three-letter name, the day, a comma and the year. Notices, cards, agency
 *   and area page footers, What's new, the changelog and the export image.
 * - longDate: "November 3, 2026". The month in full. A research page's method box and its "Date updated" lines.
 * - dateRange: "Oct 8–14", or "Sep 30–Oct 14" across months, with an en dash and no year; one day reads "Oct 8".
 *   Live's weeks, days and "data up to" lines.
 * - weekdayDate: "Thu, Dec 4". The weekday, month and day, no year. The MCP's "as of" readings, with clockTime after it.
 * - isoDate: "2026-10-12". A machine value, for report emails only (TEXT.md, Numbers).
 * - dateTimeText: "Nov 22, 2026, 1:20 AM". A moment in this computer's time zone (internal pages' logs).
 * Each takes an ISO date ("2026-10-12", a timestamp's date part counts) or a feed's yyyymmdd ("20261012"), and
 * shortDate / longDate give null for anything else. Never type a date by hand or build one with toLocaleDateString.
 */

import { clockTime } from './timeText.ts';

export const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Year, month (1–12) and day of an ISO or yyyymmdd date, or null when it isn't one. */
function dateParts(value: string | null | undefined): { year: number; month: number; day: number } | null {
  const m = value ? /^(\d{4})-?(\d{2})-?(\d{2})/.exec(value) : null;
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? { year, month, day } : null;
}

/** "Oct 12, 2026"; null when the value isn't a date. */
export function shortDate(value: string | null | undefined): string | null {
  const p = dateParts(value);
  return p ? `${SHORT_MONTHS[p.month - 1]} ${p.day}, ${p.year}` : null;
}

/** "November 3, 2026"; null when the value isn't a date. */
/** "Dec 1": a date's month and day, for a chart's axis (CIV-5771); null when the value isn't a date. */
export function monthDay(value: string | null | undefined): string | null {
  const p = dateParts(value);
  return p ? `${SHORT_MONTHS[p.month - 1]} ${p.day}` : null;
}

/** "January 10": the month in full and the day, for a sentence; null when the value isn't a date. */
export function longMonthDay(value: string | null | undefined): string | null {
  const p = dateParts(value);
  return p ? `${LONG_MONTHS[p.month - 1]} ${p.day}` : null;
}

export function longDate(value: string | null | undefined): string | null {
  const p = dateParts(value);
  return p ? `${LONG_MONTHS[p.month - 1]} ${p.day}, ${p.year}` : null;
}

/**
 * "September 2026" from a month ("2026-09"), an ISO date or yyyymmdd (CIV-5013: a dataset's month); null when it isn't one.
 * @public Read by the Atlas-Editorial research drafts (CIV-5082).
 */
export function monthYearText(value: string | null | undefined): string | null {
  const p = dateParts(value);
  if (p) return `${LONG_MONTHS[p.month - 1]} ${p.year}`;
  const m = /^(\d{4})-(\d{2})/.exec(value ?? '');
  const month = m ? Number(m[2]) : 0;
  return m && month >= 1 && month <= 12 ? `${LONG_MONTHS[month - 1]} ${m[1]}` : null;
}

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Thu, Dec 4"; null when the value isn't a date. */
export function weekdayDate(value: string | null | undefined): string | null {
  const p = dateParts(value);
  return p ? `${SHORT_WEEKDAYS[new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()]}, ${SHORT_MONTHS[p.month - 1]} ${p.day}` : null;
}

/** "2026-10-12" from an ISO or yyyymmdd date; null when the value isn't a date. */
export function isoDate(value: string | null | undefined): string | null {
  const p = dateParts(value);
  return p ? `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}` : null;
}

/** "Oct 8–14", "Sep 30–Oct 14" across months, "Oct 8" for one day; from two ISO dates. */
export function dateRange(first: string, last: string): string {
  const a = dateParts(first);
  const b = dateParts(last);
  if (!a || !b) return '';
  const start = `${SHORT_MONTHS[a.month - 1]} ${a.day}`;
  if (first === last) return start;
  return a.month === b.month ? `${start}–${b.day}` : `${start}–${SHORT_MONTHS[b.month - 1]} ${b.day}`;
}

/** "Nov 22, 2026": a timestamp's day in this computer's time zone; null when it isn't one (CIV-4346: a date-only column). */
export function localDayText(value: string | null | undefined): string | null {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return shortDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
}

/** "Nov 22, 2026, 1:20 AM": a timestamp in this computer's time zone, from localDayText and clockTime; null when it isn't one. */
export function dateTimeText(value: string | null | undefined): string | null {
  const day = localDayText(value);
  if (!day) return null;
  const d = new Date(value!);
  return `${day}, ${clockTime(d.getHours() * 60 + d.getMinutes())}`;
}

/**
 * "Dec 7, 6:03 AM": a timestamp in this computer's time zone, with no year when it falls in this year's; an earlier year
 * reads as dateTimeText does. A compact column (CIV-4616).
 */
export function recentDateTimeText(value: string | null | undefined, now: Date = new Date()): string | null {
  const day = localDayText(value);
  if (!day) return null;
  const d = new Date(value!);
  if (d.getFullYear() !== now.getFullYear()) return dateTimeText(value);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${dateRange(iso, iso)}, ${clockTime(d.getHours() * 60 + d.getMinutes())}`;
}

/**
 * CIV-6102: the one line for when an internal page's figures were read, the same words on Analytics, Build stats and
 * the MCP pages, in the words Ryan saw and moved ("Figures as of Dec 15, 2026, 7:41 PM."), shown under the "On this page"
 * menu's sections. A missing moment says so plainly instead of showing no line.
 */
export function figuresUpdatedLine(when: string | null | undefined): string {
  return when ? `Figures as of ${when}.` : 'Figures as of: time not recorded.';
}
