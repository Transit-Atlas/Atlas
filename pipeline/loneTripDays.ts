/**
 * CIV-7059 (Atlas-Internal#2206): the one-off trips a stop lists for a Weekday row are one day's trips. A one-off trip repeats on each
 * weekday it runs, so a trip timed 9:10 on two dates and 9:12 on the rest was listed as two (RTC 382 at Chauveau read 3 trips from
 * 9 AM to 3 PM where 2 leave). The day is the one the row's other figures read (its direction's representative weekday). A part of the day
 * the row has no trip in at the stop on that day keeps the trips of the one other weekday with the most, so no line goes missing.
 * At a stop off the row's own list nothing else says its usual trips there, so where they leave in that part of the day they stand in for
 * the other days' one-off trip (BC Ferries' 12:10 to Long Harbour at Swartz Bay leaves every weekday, one-off on one of them).
 */
import { PERIOD_KEYS, isHourInPeriod } from '../shared/rules/periods.js';

/** One departure of a lone trip at a stop: whether its trip runs on the row's own weekday, and every weekday (0-4) it runs. */
export interface LoneDeparture { mins: number; onRowDay: boolean; weekdays: ReadonlySet<number> }

const periodOf = (mins: number): string => PERIOD_KEYS.find(key => isHourInPeriod(Math.floor(mins / 60), key)) ?? '';

/** The departures of one day at one stop, in each part of the day. `usual`: the row's other trips there on its own weekday; `offList`: no row of its destination lists the stop. */
export function oneDayDepartures(departures: readonly LoneDeparture[], usual: readonly number[], offList = false): number[] {
  const byPeriod = new Map<string, LoneDeparture[]>();
  for (const d of departures) byPeriod.set(periodOf(d.mins), [...(byPeriod.get(periodOf(d.mins)) ?? []), d]);
  const usualPeriods = new Set(usual.map(periodOf));
  const kept = [...byPeriod].flatMap(([period, all]) => {
    const own = all.filter(d => d.onRowDay);
    if (own.length > 0) return own;
    if (usualPeriods.has(period)) return offList ? usual.filter(mins => periodOf(mins) === period).map(mins => ({ mins })) : [];
    const onDay = [0, 1, 2, 3, 4].map(day => all.filter(d => d.weekdays.has(day)));
    return onDay.reduce((best, day) => (day.length > best.length ? day : best));
  });
  return [...new Set(kept.map(d => d.mins))].sort((a, b) => a - b);
}
