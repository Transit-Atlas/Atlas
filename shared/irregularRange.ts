import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { PERIOD_COVERAGE_MAX_HEADWAY } from './periodEligibility';
import { FREQUENT_MINUTES, MIN_CARD_ROW_DEPARTURES } from './rules/frequency';

/**
 * CIV-4731 (Ryan, 2026-12-09, "1"; DECISIONS 2026-12-10): "A card row that would read "Irregular" shows "every A–B min"
 * (shortest to longest wait in that part of the day) when its typical wait is 15 min or less, no wait is over an hour, and at
 * least 4 buses run." Ryan, on TransLink 321: "It's not irregular lol"; "I think irregular is less relevant the more frequent a
 * route is". The row's gap spread (periodGapSpread, read at the map stop where the card reads the period there) supplies A, B,
 * the typical wait and the bus count; every limit is the shared one: FREQUENT_MINUTES, PERIOD_COVERAGE_MAX_HEADWAY and
 * MIN_CARD_ROW_DEPARTURES. Card wording only: the map colour and the filter don't change.
 */
export const IRREGULAR_RANGE_RULE = 'CIV-4731: a frequent row reads shortest to longest wait in place of Irregular';

export function irregularRange(d: ShapeProperties, period: TimePeriod): { low: number; high: number } | null {
  if (period === 'all' || period === 'overnight') return null;
  const s = d.periodGapSpread?.[period as PeriodKey];
  if (s == null) return null;
  if (s.typical > FREQUENT_MINUTES || s.high > PERIOD_COVERAGE_MAX_HEADWAY || s.buses < MIN_CARD_ROW_DEPARTURES) return null;
  return { low: s.low, high: s.high };
}
