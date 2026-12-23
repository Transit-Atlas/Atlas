import type { PeriodKey } from './config';
import type { ShapeProperties } from './cardTypes';

/** Whether a stop shows a range in the period on any of these rows (one direction's: they share its buses there), so its published value is the longest wait (#1667). */
export function stopShowsRange(rows: readonly ShapeProperties[], stopId: string, period: PeriodKey): boolean {
  return rows.some(row => row.stopPeriodRangeLows?.[stopId]?.[period] != null);
}
