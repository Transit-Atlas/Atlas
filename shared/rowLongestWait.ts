import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import type { RouteCardRowValue } from './routeCardRowValue';

/**
 * CIV-6869: a route card row's longest scheduled wait between two buses in a part of the day, in whole minutes, read from the same
 * buses as the figure the row shows. The card reads a row at its map stop (readCardAtMapStop), where the gap spread pools every
 * branch on the stretch; a row that shows its own buses' wait instead (ownBusesSwap) takes its own spread. TTC 123 to Kipling via
 * East Mall, weekday 6-9 AM, read "every 14 min" with a longest wait of 8, the pooled stretch's; its own buses' longest is 15.
 *
 * Never shorter than the figure shown: a pooled spread that falls short gives way to the row's own, and where neither reaches it
 * there is no longest wait to give (null). An Irregular row shows no figure and keeps the spread its range is worded from.
 */
export function rowLongestWait(d: ShapeProperties, period: TimePeriod, value: Pick<RouteCardRowValue, 'shownHeadway' | 'ownBuses' | 'rowNoRegular'>): number | null {
  if (period === 'all') return null;
  const key = period as PeriodKey;
  const pooled = Math.round(d.periodGapSpread?.[key]?.high ?? 0);
  const own = Math.round(d.ownPeriodGapSpread?.[key]?.high ?? 0);
  if (pooled <= 0) return null;
  const shown = value.rowNoRegular ? 0 : Math.round(value.shownHeadway ?? 0);
  return (value.ownBuses ? [own] : [pooled, own]).find(v => v > 0 && v >= shown) ?? null;
}
