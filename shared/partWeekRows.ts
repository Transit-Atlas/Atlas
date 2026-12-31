/**
 * CIV-6756, CIV-6761 (Atlas-Internal#2020, #2021): a row that runs on fewer than 3 weekdays often has no figure and no trips by
 * hour, only the pipeline's flag for the periods it runs in. Every reader that would say "no trips" asks here first.
 */
import type { PeriodKey } from './config';
import type { ShapeProperties } from './cardTypes';

/** The part-week rows that run in the period. */
export const partWeekRowsInPeriod = <T extends Pick<ShapeProperties, 'partialWeekdayServiceByPeriod'>>(rows: readonly T[], period: PeriodKey): T[] =>
  rows.filter(d => d.partialWeekdayServiceByPeriod?.[period] === true);

/**
 * Whether a part-week row makes a list read "Irregular" in the period. Never overnight: a list says so there only for a route that
 * runs through the night (#1322), and the flag is also set by a first trip at 5:30 AM. The route card does read it overnight: that trip
 * runs between 2 and 6 AM, so the card's "no trips from 2–6 AM" would be false.
 */
export const partWeekListIrregular = (rows: readonly Pick<ShapeProperties, 'partialWeekdayServiceByPeriod'>[], period: PeriodKey): boolean =>
  period !== 'overnight' && partWeekRowsInPeriod(rows, period).length > 0;

/**
 * The rows that run in the period or, by the data, have a trip still leaving stops then (CIV-6822): what the route card shows as
 * "Irregular", and so do the lists (RouteListDisplay.tripsOnly). The map reads the flag alone.
 */
export const partWeekRowsLeavingIn = <T extends Pick<ShapeProperties, 'partialWeekdayServiceByPeriod' | 'partialWeekdayLeavesInPeriods'>>(rows: readonly T[], period: PeriodKey): T[] =>
  rows.filter(d => d.partialWeekdayServiceByPeriod?.[period] === true || d.partialWeekdayLeavesInPeriods?.includes(period));
