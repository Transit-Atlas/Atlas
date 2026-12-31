import type { ShapeProperties, TimePeriod } from './cardTypes';
import { keepsWordsByName } from './cutTripStops';

/**
 * CIV-7567 (Strategy, 2026-12-27): the destinations, by name, that keep main's words at a stop where the build counts none of their buses, but some leave:
 * the subway's 4 to Crown Hts-Utica Av, early Saturday. Its trains count as Friday night's, and the weekday card doesn't list them.
 * agency::stop id|day|part of the day|route id|destination. Each agency is also in scripts/audit/codeExceptions.ts, and goes with CIV-7277.
 * CIV-7626: so do the lines named in cutTripStops.ts: Niagara's, whose own buses the build leaves out, and CIV-7449's two on weekday nights.
 */
export const STOP_ROWS_KEPT_AS_MAIN: ReadonlySet<string> = new Set([
  ...['401', '402', '405', '406', '407', '408', '409', '410', '411', '412', '413', '414', '415', '416', '621', '626', '629', '631', '635']
    .flatMap(stop => [stop, `${stop}N`, `${stop}S`]).map(stop => `nyct-subway::${stop}|Saturday|overnight|4|Crown Hts-Utica Av`),
  // Strategy, 2026-12-31: SEPTA's 63 before Monday morning. Its own count is the 2:00 AM bus alone, and three more leave that night, about 35 minutes apart, on Monday's list.
  ...['24468', '24469', '24470', '24471', '24472', '24473', '24474', '24475'].map(stop => `septa::${stop}|Sunday|overnight|63|Lankenau Medical Center via Produce Market`),
]);

/** Whether a stop card's destination row is one of the named ones at this stop. */
export function stopRowKeptAsMain(p: ShapeProperties, period: TimePeriod, stopId: string): boolean {
  return keepsWordsByName(p.agencySlug ?? '', [p.routeId ?? ''], [stopId], p.day ?? '', period) || STOP_ROWS_KEPT_AS_MAIN.has(`${p.agencySlug}::${stopId}|${p.day}|${period}|${p.routeId}|${p.headsign}`);
}
