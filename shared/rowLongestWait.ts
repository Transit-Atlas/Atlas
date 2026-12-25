import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { rowStretch } from './measuringStop';
import type { RouteCardRowValue } from './routeCardRowValue';

/**
 * CIV-6869: a route card row's longest scheduled wait between two buses in a part of the day, in whole minutes, read from the same
 * buses as the figure the row shows. The card reads a row at its map stop (readCardAtMapStop), where the gap spread pools every
 * branch on the stretch; a row that shows its own buses' wait instead (ownBusesSwap) takes its own spread. TTC 123 to Kipling via
 * East Mall, weekday 6-9 AM, read "every 14 min" with a longest wait of 8, the pooled stretch's; its own buses' longest is 15.
 *
 * Never shorter than the figure shown: a pooled spread that falls short gives way to the row's own, and where neither reaches it
 * there is no longest wait to give (null).
 *
 * CIV-6884: a row that reads plain "Irregular" gives the longest wait between two of its own trips, or none where it has fewer than
 * two, never its stretch's (TTC 25A weekday midday read 10 min, the 25B's buses, and has no trip of its own then). A row that was
 * never read at a stretch (no stretchRowPeriods) already holds its own spread. Many rows publish no spread for two trips; where every
 * bus of the stretch is the row's (ownsWholeStretch), the stretch's gaps are its own.
 *
 * CIV-7318: a row's own spread is counted at its last stop, which can miss some of its buses (Waukesha 9 to Downtown, weekday
 * 3-7 PM: 3 of 7 end there, longest 41, while all 7 leave the stop the line is read at, longest 61). Where every bus of the stretch
 * is the row's, the stretch's longest wait counts too. Where they aren't all the row's, other branches' buses can only
 * shorten the pooled wait, so the longer of the two is given.
 */
export function rowLongestWait(d: ShapeProperties, period: TimePeriod, value: Pick<RouteCardRowValue, 'shownHeadway' | 'ownBuses' | 'rowNoRegular'> & Partial<Pick<RouteCardRowValue, 'edgeText' | 'headwayLabel'>>): number | null {
  if (period === 'all') return null;
  const key = period as PeriodKey;
  const pooled = Math.round(d.periodGapSpread?.[key]?.high ?? 0);
  const own = Math.round(d.ownPeriodGapSpread?.[key]?.high ?? 0);
  const plainIrregular = value.rowNoRegular && value.edgeText == null && value.headwayLabel == null;
  const whole = ownsWholeStretch(d, key);
  if (plainIrregular && d.stretchRowPeriods) return Math.max(own, whole ? pooled : 0) || null;
  if (pooled <= 0) return null;
  const shown = value.rowNoRegular ? 0 : Math.round(value.shownHeadway ?? 0);
  const longest = value.ownBuses ? own : whole ? pooled : Math.max(pooled, own);
  return [longest, own].find(v => v > 0 && v >= shown) ?? null;
}

/** Every departure the stretch's spread counts, two or more, is one of the row's own trips at the stretch's measuring stop. */
function ownsWholeStretch(d: ShapeProperties, key: PeriodKey): boolean {
  const stop = rowStretch(d)?.refStop, buses = d.periodGapSpread?.[key]?.buses ?? 0;
  return stop != null && buses >= 2 && d.stopOwnDepartures?.[stop]?.[key] === buses;
}
