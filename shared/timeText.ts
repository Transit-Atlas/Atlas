/**
 * The app's one time format (CIV-1095; Ryan, 2026-10-28; docs/style/TEXT.md "Words"): "2–5 AM", "11 AM–3 PM",
 * "6:30–9 AM". Uppercase AM/PM after a space, an en dash between times, no ":00" on the hour, and AM/PM
 * once when both times share it. Every time and time range the UI shows comes from here.
 */

import { MINUTES_PER_DAY } from './rules/periods.ts';

const HALF_DAY = 720;

/** Whole minutes (frequencies.txt spacing can leave fractional times, 7:45.5). */
const whole = (minutes: number): number => Math.round(minutes);

const clockParts = (minutes: number): { clock: string; suffix: 'AM' | 'PM' } => {
  const m = ((whole(minutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hour24 = Math.floor(m / 60);
  const mins = m % 60;
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return { clock: mins ? `${hour12}:${String(mins).padStart(2, '0')}` : String(hour12), suffix: hour24 < 12 ? 'AM' : 'PM' };
};

/** Minutes after midnight (GTFS times past 24:00 too) as a time: "9 AM", "9:37 AM", "12 PM", "2 AM" for 26:00. */
export function clockTime(minutes: number): string {
  const { clock, suffix } = clockParts(minutes);
  return `${clock} ${suffix}`;
}

/**
 * CIV-6221: matches each clock time clockTime writes ("7 AM", "7:42 AM") inside longer words, so a card can mark the times in
 * "every 29 min until 8:04 PM". The space may be the no-break one a card puts before the last word. A fresh regex each call.
 * Either end of a range timeRange or hourRange writes ("3–7 PM", "9 AM–1 PM", a part of the day's hours, not a stop time) is
 * never matched.
 */
export const clockTimeMatcher = (): RegExp => /(?<![\d:–\u2060])\b\d{1,2}(?::\d{2})?[ \u00a0](?:AM|PM)\b(?!\u2060?–)/g;

/**
 * CIV-6221: which clock times in a row's words are ones Atlas worked out: true means every one (a stop whose every time was),
 * a list of minutes after midnight names exactly those. Returns the test for one clock time as clockTimeMatcher found it, so the
 * stop card marks a time and the MCP decides on its note by the same rule.
 */
export type EstimatedClockTimes = boolean | readonly number[];
export function estimatedClockTest(which: EstimatedClockTimes | undefined): (shown: string) => boolean {
  if (which === true) return () => true;
  if (!which) return () => false;
  const named = new Set(which.map(clockTime));
  return shown => named.has(shown.replace(/\u00a0/g, ' '));
}

/** Whether any clock time in `text` is one `which` names as worked out by Atlas. */
export function hasEstimatedClockTime(text: string, which: EstimatedClockTimes | undefined): boolean {
  if (!which) return false;
  const isEstimated = estimatedClockTest(which);
  for (const m of text.matchAll(clockTimeMatcher())) if (isEstimated(m[0])) return true;
  return false;
}

/**
 * Whole minutes from one moment to another (epoch seconds) as their clock times read, each cut to its minute (CIV-5098,
 * Atlas-Internal#1571): "in N min" always equals the clock time shown minus the time asked, where rounding the seconds
 * between them put it a minute off.
 */
export function clockMinutesBetween(fromSec: number, toSec: number): number {
  return Math.floor(toSec / 60) - Math.floor(fromSec / 60);
}

/** A GTFS hour (26 = 2 AM the next morning) as a time: "6 AM", "12 PM". */
export function hourTime(hour: number): string {
  return clockTime(hour * 60);
}

/**
 * Two times as one range: "2–5 AM", "11 AM–3 PM", "6:30–9 AM", "11 PM–2 AM". AM/PM shows once only when both
 * ends are in the same half of the same day, so 5 AM to 2 AM the next night still names both.
 */
export function timeRange(startMinutes: number, endMinutes: number): string {
  const start = clockParts(startMinutes);
  const end = clockParts(endMinutes);
  const sameHalf = Math.floor(whole(startMinutes) / HALF_DAY) === Math.floor(whole(endMinutes) / HALF_DAY);
  return sameHalf ? `${start.clock}–${end.clock} ${end.suffix}` : `${start.clock} ${start.suffix}–${end.clock} ${end.suffix}`;
}

/** Two GTFS hours as one range: hourRange(6, 9) is "6–9 AM", hourRange(23, 26) "11 PM–2 AM". */
export function hourRange(startHour: number, endHour: number): string {
  return timeRange(startHour * 60, endHour * 60);
}
