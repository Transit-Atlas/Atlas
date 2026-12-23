import type { PeriodKey } from './config';
import type { ShapeProperties } from './cardTypes';

/**
 * A stop's usual wait where it shows a range in the period on any of these rows (one direction's: they share its buses there), so
 * its published value is the longest wait (#1667): the range's low end, the slowest where rows differ. Null where it shows none.
 */
export function stopRangeLow(rows: readonly ShapeProperties[], stopId: string, period: PeriodKey): number | null {
  const lows = rows.map(row => row.stopPeriodRangeLows?.[stopId]?.[period]).filter(low => low != null);
  return lows.length ? Math.max(...lows) : null;
}
