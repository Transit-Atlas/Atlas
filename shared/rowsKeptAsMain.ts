import type { ShapeProperties, TimePeriod } from './cardTypes';
import { lineItself } from './rowsAsBefore';

/**
 * CIV-6775 (Strategy, 2026-12-25): the card rows, by name, that keep the words they had before the trip counts, because the new words hide
 * their longest wait when read against the timetable (NJ Transit 70 to Short Hills, Sunday midday, keeps "every 60–120 min" and doesn't say
 * "every 90 min from 11:36 AM"). agency::route id::direction|destination|day|part of the day. Each is also in scripts/audit/codeExceptions.ts.
 */
export const ROWS_KEPT_AS_MAIN: ReadonlySet<string> = new Set([
  'nyct-bus-si::S74::1|BRICKTOWN MALL via AR KILL RD|Weekday|pmPeak',
  'cttransit::16399::0|Boxwood Ct @ Austin Rd|Weekday|pmPeak', 'ecat::7457::0|Casino Beach Boardwalk @ Casino Beach|Saturday|midday',
  'ecat::7457::0|Casino Beach Boardwalk @ Casino Beach|Sunday|midday', 'marintransit::61::0|Sausalito|Saturday|midday', 'marintransit::61::0|Sausalito|Sunday|midday',
  'metra::MD-W::0|Big Timber|Weekday|amPeak', 'mtd-champaign::BLUE::1|Round Barn Road|Weekday|amPeak', 'nfta::15::1|Cazenovia Park|Weekday|amPeak',
  'njt::181::1|SHORT HILLS HILTON HOTEL VIA VAUXHALL|Sunday|midday', 'ottumwa::7925::0|YMCA|Weekday|amPeak', 'sam::415::0|Sandy|Saturday|midday',
  'sam::415::0|Sandy|Sunday|midday', 'sam::415::0|Sandy|Weekday|midday', 'via::96::1|Vance Jackson / Downtown|Sunday|evening',
  'victoria::39-VIC::1|Interurban via Royal Oak|Weekday|evening',
]);

const rowName = (d: ShapeProperties, period: TimePeriod): string => `${d.agencySlug}::${d.routeId}::${d.directionId}|${d.headsign}|${d.day}|${period}`;
const isNamed = (d: ShapeProperties, period: TimePeriod): boolean => ROWS_KEPT_AS_MAIN.has(rowName(d, period));

/** A direction's rows with each named one as it was before the trip counts (`before` builds them); every other row and the Shared stretch line stay. */
export function keepNamedRows<R extends { feature: ShapeProperties }, G extends { rows: R[] }>(group: G, period: TimePeriod, before: (group: G) => G): G {
  if (!group.rows.some(row => isNamed(row.feature, period))) return group;
  const earlier = before(group).rows;
  return { ...group, rows: group.rows.map(row => (isNamed(row.feature, period) ? earlier.find(r => lineItself(r.feature) === lineItself(row.feature)) ?? row : row)) };
}

/**
 * Of those, the ones main reads with no Shared stretch line above them (Staten Island S74, weekday 3-7 PM: under a line its own few buses give
 * "every 1–34 min", CIV-7580). Only the row's earlier words are read this way; the card keeps its line.
 */
export const READ_WITHOUT_LINE: ReadonlySet<string> = new Set(['nyct-bus-si::S74::1|BRICKTOWN MALL via AR KILL RD|Weekday|pmPeak']);
export const rowReadsWithoutLine = (rows: readonly ShapeProperties[], period: TimePeriod): boolean => rows.some(d => READ_WITHOUT_LINE.has(rowName(d, period)));
