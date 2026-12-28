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
