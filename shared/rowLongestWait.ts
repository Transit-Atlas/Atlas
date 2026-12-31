import type { ShapeProperties, TimePeriod } from './cardTypes';
import { PERIOD_KEYS, type PeriodKey } from './config';
import { namedEarlyWait, wholeGap } from './headwayText';
import { rowOwnStop } from './measuringStop';
import type { RouteCardRowValue } from './routeCardRowValue';
import { splitPathsHaveMore } from './splitPaths';

/**
 * CIV-6869: a route card row's longest scheduled wait between two buses in a part of the day, in whole minutes rounded up (CIV-7643), read from the same
 * buses as the figure the row shows. The card reads a row at its map stop (readCardAtMapStop), where the gap spread pools every
 * branch on the stretch; a row that shows its own buses' wait instead (ownBusesSwap) takes its own spread. TTC 123 to Kipling via
 * East Mall, weekday 6-9 AM, read "every 14 min" with a longest wait of 8, the pooled stretch's; its own buses' longest is 15.
 *
 * Never shorter than the figure shown: a longest a minute or less under it is that figure rounded (MBTA 238, Sunday evening: 88 beside every 89), so
 * the figure is given; one further under gives none (null).
 *
 * CIV-6884: a row that reads plain "Irregular" gives the longest wait between two of its own trips, or none where it has fewer than
 * two, never its stretch's (TTC 25A weekday midday read 10 min, the 25B's buses, and has no trip of its own then). A row that was
 * never read at a stretch (no stretchRowPeriods) already holds its own spread. Many rows publish no spread for two trips; where every
 * bus of the stretch is the row's (ownsWholeStretch), the stretch's gaps are its own.
 *
 * CIV-7318 (Strategy, 2026-12-25): a row has two counts, one at its last stop and one at the stretch's stop, and either can miss some of its buses
 * (Waukesha 9 to Downtown, weekday 3-7 PM: 3 of 7 end at its last stop, longest 41, while all 7 leave the stop the line is read at, longest 61).
 * The wait is read from a count that holds all of them, as many as at the stop most of them leave, and no other branch's. A count one bus short can
 * still be used, by where the bus is (Strategy, 2026-12-25; oneBusShort); with neither, there is none.
 *
 * As many buses isn't the same buses: Eugene 11, weekday 3-7 PM, counts 16 at its last stop with waits up to 17, and its 6:18 to 6:48 PM wait falls past
 * 7 PM there. So where every bus at the stop the figure is read at is the row's own, the longer of the two counts is given, and never one shorter than
 * a wait the row's own words name (Strategy, 2026-12-25).
 *
 * Where all that gives a shorter wait than the row gave before (waitBefore7318), the row keeps the longer one: 8 of 15 such rows read against timetables
 * were too short (Strategy's rule, 2026-12-25; RTD 31 from 106th & Melody, Sunday 6-9 AM: 33 beside a real 57).
 *
 * CIV-7254: a row whose figure isn't the stretch's (its period isn't in stretchRowPeriods) never takes a stretch's wait it shares:
 * MTD Champaign 1 to Lot E-14, weekday midday, is every 15 min and gave 90, the gaps of the 4 Champaign Walmart buses at its stop.
 *
 * `label`, the line's name on the card: a line named by where it starts ("from Railroad Ave") gives only a wait it had before CIV-7318 (Strategy, 2026-12-27),
 * since its count can hold buses from another start: SEAT 4, weekday 6-9 AM, 60 beside a real 120, and NJ Transit 27 from Franklin St, Sunday 3-7 PM,
 * which counts 15 buses from three starts where no start has more than 6.
 */
export function rowLongestWait(d: ShapeProperties, period: TimePeriod, value: Partial<RouteCardRowValue>, label = ''): number | null {
  if (period === 'all') return null;
  const key = period as PeriodKey;
  // CIV-6520: with buses to the same place on another path, a gap between this path's own is no wait there.
  if (value.rowNoRegular && value.edgeText == null && value.headwayLabel == null && splitPathsHaveMore(d, period, d.ownPeriodGapSpread?.[key]?.buses ?? d.periodGapSpread?.[key]?.buses ?? 0)) return null;
  const longest = longestCounted(d, key, value), before = waitBefore7318(d, key, value);
  if (before == null && /(?:^|· )from /i.test(label)) return null;
  return longest == null ? null : Math.max(longest, before ?? 0);
}

/**
 * Whether that wait was read at the line's own last stop, where the stop its figure is read at doesn't give it (Strategy, 2026-12-27: Ride On 5 to
 * Twinbrook, Sunday 3-7 PM, 82 min at its last stop and 40 where the card reads it). Said on the line, so nobody takes it for the other stop's.
 * The other stop's own longest can still be as long, where another line's buses fill the gap there (Brampton 30 to Airport Road North, Saturday 3-7 PM: 30 at both).
 */
export function longestWaitAtLastStop(longest: number, d: ShapeProperties, period: TimePeriod, value: Partial<RouteCardRowValue>): boolean {
  if (period === 'all' || !d.stretchRowPeriods || waitsNamed(value).includes(longest)) return false;
  const at = (spread: typeof d.periodGapSpread) => wholeGap(spread?.[period as PeriodKey]?.high ?? 0);
  return longest > Math.round(value.shownHeadway ?? 0) && at(d.ownPeriodGapSpread) === longest && at(d.periodGapSpread) !== longest;
}

function longestCounted(d: ShapeProperties, key: PeriodKey, value: Partial<RouteCardRowValue>): number | null {
  const pooled = d.periodGapSpread?.[key];
  const shown = value.rowNoRegular ? 0 : Math.round(value.shownHeadway ?? 0);
  const own = d.stretchRowPeriods ? d.ownPeriodGapSpread?.[key] : pooled;
  const all = d.stretchRowPeriods ? Math.max(0, ...Object.values(d.stopOwnDepartures ?? {}).map(stop => stop?.[key] ?? 0)) : 0;
  const atStretch = d.stretchRowPeriods && ownsWholeStretch(d, key) && pooled!.buses >= all ? pooled : undefined;
  const read = atStretch ?? (own && own.buses >= all ? own : undefined);
  const counted = read?.high ?? (d.stretchRowPeriods ? oneBusShort(d, key, all) : null);
  if (counted == null) return null;
  const longest = wholeGap(Math.max(counted, d.stretchRowPeriods && ownsWholeStretch(d, key) ? pooled!.high : 0));
  return longest > 0 && longest >= shown - 1 ? Math.max(longest, shown, ...waitsNamed(value)) : null;
}

/** The longest wait as it was read before CIV-7318: the stretch's, or the row's own where that falls short of the figure shown. */
function waitBefore7318(d: ShapeProperties, key: PeriodKey, value: Partial<RouteCardRowValue>): number | null {
  const pooled = wholeGap(d.periodGapSpread?.[key]?.high ?? 0), own = wholeGap(d.ownPeriodGapSpread?.[key]?.high ?? 0);
  const plainIrregular = value.rowNoRegular && value.edgeText == null && value.headwayLabel == null;
  if (plainIrregular && d.stretchRowPeriods) return own > 0 ? own : pooled > 0 && ownsWholeStretch(d, key) ? pooled : null;
  if (pooled <= 0) return null;
  const shown = value.rowNoRegular ? 0 : Math.round(value.shownHeadway ?? 0);
  return (value.ownBuses ? [own] : [pooled, own]).find(v => v > 0 && v >= shown) ?? null;
}

/** The waits a row's own words name: "with one 30 min gap", "with gaps of 48 and 60 min", "then every 60 min", "every 38 min, then every 20", "every 25–30 min", and the early bus's in "At 3:08 PM, then every 20 min from 5:48 PM" (NJ Transit 129). */
function waitsNamed(value: Partial<RouteCardRowValue>): number[] {
  // A row that shows its trips ("3 trips from 7–10 PM") shows no wait: the range kept behind them can run to the edge of the hours (Commerce 200, Saturday 7-11 PM: 108 beside a real 60).
  if (value.tripCount != null) return [];
  const said = [value.edgeText, value.headwayLabel].filter((w): w is string => !!w), words = said.join(' '), early = Math.max(0, ...said.map(namedEarlyWait));
  return [...(early ? [early] : []), ...[...words.matchAll(/(\d+) min gap|gaps of ([\d, and]+) min|then every (?:\d+\u2013)?(\d+)|\u2013(\d+) min|every (\d+) min, then/g)].flatMap(m => (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5]).match(/\d+/g) ?? []).map(Number)];
}

/**
 * CIV-7318 (Strategy, 2026-12-25): the longest wait where the fuller count is one bus short of the stop most of the row's trips leave. Where the row's
 * two counts agree, that wait. Where the bus left just before or after these hours at the count's stop (Halifax 8 to Sackville, weekday 6-9 AM: 5:58 AM),
 * the longer of the counts that are no more than that bus short. Null where the bus is missing from the middle, or the row doesn't say.
 */
function oneBusShort(d: ShapeProperties, key: PeriodKey, all: number): number | null {
  const stretch = ownsWholeStretch(d, key) ? d.periodGapSpread![key]! : null, own = d.ownPeriodGapSpread?.[key];
  if (all < 3 || Math.max(stretch?.buses ?? 0, own?.buses ?? 0) !== all - 1) return null;
  if (stretch && own && wholeGap(stretch.high) === wholeGap(own.high)) return own.high;
  const fullest = Object.values(d.stopOwnDepartures ?? {}).filter(stop => stop?.[key] === all), at = PERIOD_KEYS.indexOf(key), n = PERIOD_KEYS.length;
  const beside = [PERIOD_KEYS[(at + n - 1) % n], PERIOD_KEYS[(at + 1) % n]];
  /** One more bus in the part of the day before or after than at the fullest stop: the one missing here. */
  const crossed = (counted: (k: PeriodKey) => number | null | undefined) => fullest.some(stop => beside.some(k => counted(k) === (stop?.[k] ?? 0) + 1));
  const readStop = d.stopOwnDepartures?.[rowOwnStop(d) ?? ''];
  const usable = [
    ...(stretch?.buses === all - 1 && crossed(k => readStop?.[k]) ? [stretch.high] : []),
    ...(own?.buses === all - 1 && crossed(k => d.ownPeriodGapSpread?.[k]?.buses) ? [own.high] : []),
  ];
  // One count's bus found at the edge says the line's own waits hold the rest, so the other count one short is no worse a reading.
  return !usable.length ? null : Math.max(...[stretch, own].flatMap(c => (c?.buses === all - 1 ? [c.high] : [])));
}

/** Every departure the stretch's spread counts, two or more, is one of the row's own trips at the stretch's measuring stop. */
function ownsWholeStretch(d: ShapeProperties, key: PeriodKey): boolean {
  const buses = d.periodGapSpread?.[key]?.buses ?? 0;
  return buses >= 2 && ownAtStretch(d, key) === buses;
}

/** How many of the row's own trips leave the stretch's measuring stop in the period; null where the release doesn't say. */
function ownAtStretch(d: ShapeProperties, key: PeriodKey): number | null {
  const stop = rowOwnStop(d);
  return stop == null ? null : d.stopOwnDepartures?.[stop]?.[key] ?? null;
}
