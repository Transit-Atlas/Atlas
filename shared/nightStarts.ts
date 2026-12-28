import { dayFirstAfterNightTail } from './timetable.js';
import { MINUTES_PER_DAY, PERIOD_MINUTES, PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN, STRETCH_NIGHT_START_MIN } from './rules/periods.js';

/**
 * CIV-7752 (Strategy, 2026-12-28): the next day's early starts (0:xx) that end this day's service, a day later. Going on from the day's last trip, any
 * that leaves between midnight and 2 AM is this night's; after 2 AM only one no more than PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN after the one before it, and the
 * first longer gap ends the night (CTA 12 on Saturday: Sunday's file runs to 1:18 AM, then from 3:48). One direction's starts at a time.
 * Null where that can't be told: no such gap before the morning, or a day with no trip after noon (a night route, written as 0:xx).
 */
export function nightStartsAfter(day: readonly number[], next: readonly number[]): number[] | null {
  if (!day.length) return [];
  const night: number[] = [];
  let last = Math.max(...day);
  if (last < MINUTES_PER_DAY / 2) return null;
  for (const start of next.map(s => s + MINUTES_PER_DAY).sort((a, b) => a - b)) {
    if (start >= STRETCH_NIGHT_START_MIN && start - last > PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN) return night;
    if (start >= MINUTES_PER_DAY + PERIOD_MINUTES.amPeak.start) return null;
    night.push(start);
    last = Math.max(last, start);
  }
  return night;
}

/**
 * CIV-7752: one direction's starts in a day's file as that day's own: without the early ones that end the night before (NJ Transit 139 on Sunday: 2:07 AM), and
 * with this night's, which the next day's file holds (Metro-North Hudson on Sunday: 3:08 AM). This night's are written past midnight (24:15) up to 2 AM, and after
 * that by the clock, among the other trips from 2 to 6 AM. Where the day before can't tell, a quiet that ends by `first`, the day's first trip as given, does;
 * where that can't either, all stay as the file has them, so no night is counted twice (NJ Transit 139 on Saturday: 2:08 AM, and then this night's 2:07).
 */
export function ownDayStarts(day: readonly number[], before: readonly number[], next: readonly number[], first: number | null = null): number[] {
  const last = nightStartsAfter(before, day), cut = last ? null : dayFirstAfterNightTail(day);
  const morning = cut != null && cut < MINUTES_PER_DAY / 2 && first != null && !day.some(t => t >= Math.floor(first) && t < cut) ? cut : 0;
  if (!last && !morning) return [...day].sort((a, b) => a - b);
  const own = day.filter(t => (last ? !last.includes(t + MINUTES_PER_DAY) : t >= morning)), night = nightStartsAfter(own, next) ?? [];
  return [...own, ...night.map(t => (t >= STRETCH_NIGHT_START_MIN ? t - MINUTES_PER_DAY : t))].sort((a, b) => a - b);
}
