import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { frequencyText } from './frequencyDisplay';
import { headwayEvery, headwayPeriodShape, withOneGap } from './headwayText';
import { clockTime } from './timeText';
import { routeListCellText, type RouteListDisplay } from './effectiveHeadway';

/**
 * CIV-6520 (Strategy, 2026-12-25): the route list lines, by name, that keep what they said before a route split over two paths was read at one
 * stop on each, because the new number hides a two-hour wait at many of its stops (COLTS 41, weekday midday: "every 61–120 min", not "every 62 min").
 * Only the lists; the route cards keep the new words. agency::route id|day|part of the day. Each is also in scripts/audit/codeExceptions.ts.
 * `ownWait`: a range from the card's lowest number to the longest wait of a row's own buses. `irregular`: no number.
 * `says`: words with a change of pace or a gap, which the new file no longer holds, written out as main gave them. They stand only while the line would
 * otherwise say `insteadOf`, so a new timetable that changes that line drops them.
 */
export type KeptList = 'ownWait' | 'irregular' | { says: RouteListDisplay & { edgeText: string }; insteadOf: string };
export const LISTS_KEPT_AS_MAIN: ReadonlyMap<string, KeptList> = new Map<string, KeptList>([
  ['colts::41|Weekday|amPeak', 'ownWait'], ['colts::41|Weekday|midday', 'ownWait'], ['camtran::7|Weekday|midday', 'irregular'],
  ['pace-bus::223|Saturday|midday', 'ownWait'], ['mata::36|Sunday|midday', 'ownWait'],
  ['t3-transit::76424|Saturday|midday', 'ownWait'], ['t3-transit::76424|Saturday|pmPeak', 'irregular'],
  ['mta-flint::9|Weekday|pmPeak', { says: { headway: 60, limited: false, sharedHeadway: 30, edgeText: withOneGap(frequencyText(30, 60), 60) }, insteadOf: headwayPeriodShape({ every: 30, until: clockTime(18 * 60 + 13), then: 60 }) }],
  ['trimet::6|Weekday|evening', { says: { headway: 16, limited: false, colorHeadway: 33, edgeText: headwayPeriodShape({ every: 16, until: clockTime(21 * 60), then: 33 }) }, insteadOf: headwayEvery(33) }],
  ['trimet::35|Weekday|evening', { says: { headway: 60, limited: false, sharedHeadway: 30, edgeText: headwayPeriodShape({ every: 30, until: clockTime(22 * 60), then: 60 }) }, insteadOf: headwayEvery(60) }],
  ['pace-bus::223|Weekday|pmPeak', { says: { headway: 42, limited: false, sharedHeadway: 11, edgeText: `${headwayPeriodShape({ every: 11, until: clockTime(16 * 60 + 45) })}, then ${frequencyText(12, 42)}` }, insteadOf: headwayEvery(53) }],
]);

/** Words without the marks that only hold a line together on screen. */
const plainWords = (words: string | null | undefined): string => (words ?? '').replace(/\u2060/g, '').replace(/\u00a0/g, ' ');

/** The list line a named route-day gives; any other line as it is. `cardLow` reads the card's lowest number. */
export function keepNamedList(features: readonly ShapeProperties[], period: TimePeriod, display: RouteListDisplay, cardLow: () => number | undefined): RouteListDisplay {
  const kept = features.map(d => LISTS_KEPT_AS_MAIN.get(`${d.agencySlug}::${d.routeId}|${d.day}|${period}`)).find(k => k != null);
  if (!kept) return display;
  if (kept === 'irregular') return { headway: null, limited: false, noRegular: true };
  if (typeof kept === 'object') return plainWords(routeListCellText(display)) === kept.insteadOf ? { ...kept.says } : display;
  const longest = Math.max(...features.map(d => d.headwayByPeriod?.[period as PeriodKey] ?? 0)), low = cardLow();
  return low == null || longest <= low ? display : { headway: longest, limited: display.limited, sharedHeadway: low };
}

const NAMED_ROUTES: ReadonlySet<string> = new Set([...LISTS_KEPT_AS_MAIN.keys()].map(k => k.split('|')[0]));
/** A route file's rows don't say their agency. The app and the MCP add it to every row; the agency pages' builder adds it to a named route's rows with this. */
export const withListAgency = (row: ShapeProperties, agencySlug: string): ShapeProperties =>
  (NAMED_ROUTES.has(`${agencySlug}::${row.routeId}`) ? { ...row, agencySlug } : row);
