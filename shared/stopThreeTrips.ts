import type { TimePeriod } from './cardTypes';
import { tripsInHours } from './keptRowWords';
import { PERIOD_COVERAGE_MAX_HEADWAY } from './periodEligibility';
import { MIN_CARD_ROW_DEPARTURES, MIN_SCHEDULE_DEPARTURES } from './rules/frequency';
import { stopRowHeadway, stopRowRangeLow, type StopBranch } from './stopRowFigures';
import { dropNumberThatDoesntFit } from './stopRowStages';

/** A row's own buses at the stop in the period, with the wait they give (null for one or two) and their first and last times where known. */
export type OwnRead = { buses: number; figure: number | null; edge?: readonly [number, number, number]; /** First and last hour of exactly 3 buses, where the stop has no such times (stopThreeHours.ts). */ hours?: readonly [number, number]; /** Two patterns gave the same reading. */ repeated?: true };

/** A bus passes two stops of one card within this many minutes. */
const SAME_BUS_MINUTES = 5;
const sameTimes = (a: OwnRead, b: OwnRead): boolean => a.edge != null && b.edge != null && [0, 1].every(i => Math.abs(a.edge![i] - b.edge![i]) <= SAME_BUS_MINUTES);

/**
 * Two patterns' readings as the row's one. Patterns to one destination often each hold the destination's whole count (GO 12 to Niagara Falls,
 * Saturday late: three patterns, each with the same 3 buses), so the same count at the same wait is taken as the same buses where the row shows
 * that wait (two sets of buses would come more often), unless their first or last buses leave at other times (CIV-7566). Any other adds up.
 */
export function joinOwnReads(a: OwnRead | undefined, b: OwnRead | undefined): OwnRead | undefined {
  if (!a?.buses || !b?.buses) return a?.buses ? a : b ?? a;
  if (a.buses === b.buses && a.figure === b.figure && (!a.edge || !b.edge || sameTimes(a, b))) return { ...a, repeated: true };
  return { buses: a.buses + b.buses, figure: null };
}

/** The line's own buses at each of the card's stops. */
export type StopReads = ReadonlyMap<string, OwnRead>;

/** One more of the line's patterns added to them, each stop joined as the row's own reading is. */
export function joinStopReads(reads: StopReads | undefined, stops: Iterable<string>, at: (stop: string) => OwnRead | undefined): StopReads {
  const all = new Map(reads);
  for (const stop of stops) { const both = joinOwnReads(all.get(stop), at(stop)); if (both) all.set(stop, both); }
  return all;
}

/**
 * CIV-7566: whether the card's stops can hold more of the line's buses than `trips`, which are read at one of them (Miami-Dade 77 to Downtown Miami near 6505,
 * Sunday evening: 2 buses at 130 and 4 others at 149). They can't where each stop its buses leave has just that many, the first and the last of them at the same
 * times: one set of buses, passing each. Otherwise, or where a stop's times aren't known, a line never turns from a wait into trips: it keeps today's words.
 */
export function stopsMayHoldMore(reads: StopReads | undefined, trips: number): boolean {
  const there = [...(reads?.values() ?? [])].filter(read => read.buses > 0);
  return there.some(read => read.buses > trips) || (there.length > 1 && there.some(read => read.buses !== trips || !sameTimes(read, there[0])));
}

/**
 * The buses' count and the one span they run in at this stop, as on the route card (CIV-6775): first to last bus's hour. Null where the
 * stop has neither times of its own for exactly these buses (stopPeriodEdges in pipeline/stopDeparturesToward.ts leaves them out where they read
 * as the measuring stop's) nor the hours of its 3 (stopThreeHours.ts), so no hour is named without a bus: the row's own hours are its last stop's (TriMet 17's
 * 10:20 PM bus from 2684 gets there at 11:10, past the evening).
 */
function ownHoursWords(own: OwnRead, period: Exclude<TimePeriod, 'all'>): string | null {
  const [first, last, count] = own.edge ?? [], hours = first != null && last != null && count === own.buses ? [Math.floor(first / 60), Math.floor(last / 60)] : own.hours;
  return hours ? tripsInHours({ [hours[0]]: 1, [hours[1]]: 1 }, period, own.buses) : null;
}

/**
 * CIV-6924 (Ryan, 2026-12-26, picked 1): a stop card row with a wait over an hour from fewer than MIN_CARD_ROW_DEPARTURES of its
 * own buses at the stop says its trips instead: "3 trips from 3–7 PM" (TARTA 10 at Superior & Elm, Saturday PM peak), whichever count of the
 * destination gave the wait. A row keeps its number where it has words (a start or end time, part-period words), where its trips count
 * more buses than these, and where the hours of these buses at the stop aren't known (ownHoursWords).
 * `mayMiss`: whether the stop may have more of its buses than these (fileHasMoreBuses): it then reads exactly as before, so no other test changes it.
 */
export function stopRowsSayThreeTrips<R extends StopBranch & { ownRead?: OwnRead; stopReads?: StopReads; keepsWait?: true }>(rows: readonly R[], period: TimePeriod, mayMiss?: (row: R) => boolean): void {
  if (period === 'all' || period === 'overnight') return;
  for (const row of rows) {
    const own = row.ownRead;
    if (!own || row.periodText || own.buses < MIN_SCHEDULE_DEPARTURES || own.buses >= MIN_CARD_ROW_DEPARTURES) continue;
    const figure = stopRowHeadway(row, period);
    // The wait the row would show, in whole minutes; a range's is its usual wait, the low end.
    if (figure == null || Math.round(stopRowRangeLow(row, period) ?? figure) <= PERIOD_COVERAGE_MAX_HEADWAY) continue;
    if (own.repeated && figure !== own.figure) continue;
    // Words that count fewer missed some of its buses (CTtransit 95 at 1983, Saturday PM peak: "1 trip" for 3); more are one-off trips.
    const said = Number(row.tripsText?.match(/^(\d+) trips? from /)?.[1] ?? 0);
    if (!said || said > own.buses) continue;
    if (stopsMayHoldMore(row.stopReads, own.buses)) continue;
    const words = ownHoursWords(own, period);
    if (!words) continue;
    if (mayMiss?.(row)) { row.keepsWait = true; continue; }
    // A number its own waits don't fit is left out, as without these words, so no live gap is judged against it (NJ Transit's trains to Dover at
    // stop 37, weekday evening: 7:00, 7:57 and 10:37 PM read 109, a wait nobody has).
    const leftOut = dropNumberThatDoesntFit(row, period);
    row.tripsText = words;
    if (leftOut) continue;
    row.numberAsTrips = figure;
    row.rowHeadway = null;
  }
}
