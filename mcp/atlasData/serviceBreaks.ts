import { startsMayBeNightTail } from '../../shared/timetable';
import { PERIOD_KEYS } from '../../shared/config';
import { isHourInPeriod, MINUTES_PER_DAY } from '../../shared/rules/periods';
import { MIN_CARD_ROW_DEPARTURES, MIN_SCHEDULE_DEPARTURES } from '../../shared/rules/frequency';
import { median } from '../../shared/segmentStats';
import { MIN_UNSUSTAINED_EXCESS_MINUTES, MIN_UNSUSTAINED_RATIO } from '../../shared/unevenGap';
import { serviceClock, serviceClockMinutes } from './serviceSpan';

/** From the last trip to start before a break to the next one, in minutes. */
type Break = readonly [number, number];

const waits = (gaps: readonly Break[]): number[] => gaps.map(([a, b]) => b - a);

/** The usual (median) wait, from the waits other than the break itself; null where fewer than `trips` trips would give them. */
const usualOf = (others: readonly Break[], trips: number): number | null => (others.length >= trips - 1 ? median(waits(others)) : null);

/** The usual wait in the part of the day a time falls in, null with too few trips there (the card's four). */
function usualWaitIn(others: readonly Break[], time: number): number | null {
  const period = PERIOD_KEYS.find(k => isHourInPeriod(Math.floor(time / 60), k));
  return usualOf(others.filter(([a]) => period != null && isHourInPeriod(Math.floor(a / 60), period)), MIN_CARD_ROW_DEPARTURES);
}

/**
 * The usual wait a break is held to: the longer of the parts of the day on either side, else the whole day's. The day needs only the three
 * trips a schedule does, so a direction with a bus at 10, 12, 2 and 4 has no break (Mountain Lynx Galax Blue Loop); null with fewer.
 */
function usualWaitAround(gaps: readonly Break[], own: Break): number | null {
  const others = gaps.filter(g => g !== own);
  const sides = own.map(t => usualWaitIn(others, t)).filter((w): w is number => w != null);
  return sides.length ? Math.max(...sides) : usualOf(others, MIN_SCHEDULE_DEPARTURES);
}

const isLongWait = ([a, b]: Break, usual: number | null): boolean =>
  usual == null || (b - a - usual >= MIN_UNSUSTAINED_EXCESS_MINUTES && b - a >= usual * MIN_UNSUSTAINED_RATIO);

/** A whole clock hour or more with no start: the test the rows' breaks use. */
const emptyHour = ([a, b]: Break): boolean => Math.floor(b / 60) - Math.floor(a / 60) >= 2;

const gapsOf = (starts: readonly number[]): Break[] => {
  const t = [...new Set(starts)].sort((a, b) => a - b);
  return t.slice(1).map((b, i) => [t[i], b] as const);
};

/**
 * One direction's breaks, each with the usual wait it was held to. CIV-7012: a wait is a break only where it is also much longer than
 * the usual wait around it (the uneven-gap limits): AC Transit 19 comes every 65 min, so 5:55 to 7 PM is its usual wait. A part of the day with few trips has no usual wait of its own (RTL 161's midday is two waits of three hours,
 * each a break), so the whole day's is used. Where the day has too few as well, it stays a break.
 */
function directionBreaks(starts: readonly number[]): Array<{ at: Break; usual: number | null }> {
  const gaps = gapsOf(starts);
  return gaps.filter(emptyHour).map(at => ({ at, usual: usualWaitAround(gaps, at) })).filter(({ at, usual }) => isLongWait(at, usual));
}

/** CIV-7404: when these trips start again after the one at `at`, where the wait between is a break by the same rule (CIV-7012); null where it is only their usual wait. */
export const breakAfter = (starts: readonly number[], at: number): number | null => directionBreaks(starts).find(b => b.at[0] === at)?.at[1] ?? null;

/** CIV-7811: the breaks round the clock in one day's starts, by the same rule: the last is from the day's last bus to the next morning's first, a day later. None with fewer than two starts. */
export function breaksRoundTheDay(starts: readonly number[]): Break[] {
  return new Set(starts).size < 2 ? [] : directionBreaks([...starts, Math.min(...starts) + MINUTES_PER_DAY]).map(b => b.at);
}

/**
 * Atlas-Internal#1890: the breaks in the timetable's own trip starts, so they are on the same clock as first and last: a direction's
 * from its starts, and the whole route's (CIV-7012) from every direction's starts together. The rows' breaks are read at a stop along
 * the line, and an end can even be an arrival (Roam 8X westbound read "5:22 PM–7:32 PM", where buses leave Banff High School at 4:30,
 * 6:50 and 9:40 PM; SunLine 5 read "11 AM–2:47 PM", where none leaves either way from 10:10 AM to 2:10 PM). Every start counts, a
 * short trip's too. With several directions a break is given only where each has its own then (CIV-4985: the West Coast Express runs
 * west in the morning and east in the afternoon, so its middle of the day is no break), held to the longest of their usual waits.
 * Null where the rows' breaks stay: a direction with no starts, or starts that may hold the night before's last trips, where `first`
 * isn't one of them to count from.
 */
export function timetableBreaks(directions: ReadonlyArray<readonly number[]>, first: number | null): string[] | null {
  if (!directions.length || directions.some(starts => !starts.length)) return null;
  const all = directions.flat(), tail = startsMayBeNightTail(all);
  if (tail && (first == null || !all.includes(first))) return null;
  const own = directions.map(starts => (tail ? starts.filter(t => t >= first!) : starts));
  const each = own.map(directionBreaks);
  return gapsOf(own.flat()).filter(emptyHour).filter(gap => {
    const then = each.map(breaks => breaks.filter(({ at }) => at[0] < gap[1] && at[1] > gap[0]));
    const usual = then.flat().map(b => b.usual).filter((w): w is number => w != null);
    return then.every(breaks => breaks.length > 0) && isLongWait(gap, usual.length ? Math.max(...usual) : null);
  }).map(([a, b]) => `${serviceClock(a)}–${serviceClock(b)}`);
}

/**
 * The route's breaks each direction has one of its own in (CIV-4985), read from the directions' breaks as the answer gives them. Metro-North
 * Hudson's 1:50 to 3:08 AM lies between one night's last train and the next morning's first, so neither direction lists it (CIV-7012).
 */
export function breaksInEveryDirection(breaks: readonly string[], directions: ReadonlyArray<{ breaks: readonly string[] }>): string[] {
  const minutes = (text: string) => { const [from, to] = text.split('–').map(serviceClockMinutes); return from != null && to != null ? ([from, to] as const) : null; };
  return breaks.filter(text => {
    const at = minutes(text);
    return at == null || directions.every(d => d.breaks.some(own => { const b = minutes(own); return b == null || (b[0] < at[1] && b[1] > at[0]); }));
  });
}
