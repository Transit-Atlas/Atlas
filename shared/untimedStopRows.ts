import type { ShapeProperties } from './cardTypes';
import type { PeriodKey } from './config';

/**
 * Some agencies publish trips with no time at a stop they serve, and Atlas's counts leave those trips out (CIV-6775; Strategy, 2026-12-25).
 * Rows read against their timetables whose count is too low for that reason, or can't be told: they read as they did before trip counts,
 * "Irregular". agency::route id::direction|day|part of the day. Each is also in scripts/audit/codeExceptions.ts. They go when the pipeline
 * marks the stops it has no time for.
 */
export const MISSES_UNTIMED_BUSES: ReadonlySet<string> = new Set([
  'bangor::6123::0|Weekday|amPeak', 'brownsville::TL-62::0|Saturday|amPeak', 'chemung-county::RTE_03::0|Weekday|amPeak',
  'frederick::6164::1|Weekday|amPeak', 'frederick::6164::1|Weekday|midday', 'frederick::6164::1|Weekday|pmPeak',
  'huntsville::4_University Drive_MidCity, Walmart, Target, Cummins Research Park, Bridge Street Town Center_FF378423::0|Saturday|amPeak',
  'pvpta::745::0|Weekday|amPeak',
  'summit-stage::15697::0|Weekday|late', 'summit-stage::15697::0|Saturday|late', 'summit-stage::15697::0|Sunday|late',
  'winter-park::TL-9::0|Weekday|evening', 'winter-park::TL-9::0|Saturday|evening', 'winter-park::TL-9::0|Sunday|evening',
]);

/**
 * The agencies with untimed stops that also have rows with no stop recorded in the data. Such a row's count can't be checked against any
 * stop, so at these agencies it says no trip count (Strategy, 2026-12-25).
 */
const UNTIMED_STOP_AGENCIES: ReadonlySet<string> = new Set([
  'bowling-green', 'broome', 'bustang-outrider', 'coast-rta', 'el-dorado', 'essex-county', 'fond-du-lac', 'four-county', 'frederick',
  'glendalebeeline', 'gptc', 'juneau', 'kern-transit', 'lewiston-asotin', 'lynx', 'mason-transit', 'nctd', 'pvpta', 'roseville', 'scat',
  'smart-telluride', 'yakima', 'yarts', 'yuba-sutter',
]);

/** Whether this row's count in the period may leave out a bus with no time at its stop. */
export function mayMissUntimedBus(d: ShapeProperties, period: PeriodKey): boolean {
  if (!d.stopOrder && !d.stopOwnDepartures && UNTIMED_STOP_AGENCIES.has(d.agencySlug ?? '')) return true;
  return MISSES_UNTIMED_BUSES.has(`${d.agencySlug}::${d.routeId}::${d.directionId}|${d.day}|${period}`);
}
