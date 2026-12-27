import type { ShapeProperties, TimePeriod } from './cardTypes';

/**
 * CIV-7626 (Strategy, 2026-12-27): the destinations, by name, that keep main's words at a stop where the build counts none of their buses, but some leave.
 * Niagara 209's at Montrose Rd & Thorold Stone Rd leave every hour on a trip of two stops, to Mt Carmel Plaza, which the build doesn't count.
 * CIV-7567 (Strategy, 2026-12-27): the subway's 4 to Crown Hts-Utica Av, early Saturday: its trains count as Friday night's, and the weekday card doesn't list them.
 * agency::stop id|day|part of the day|route id|destination. Each agency is also in scripts/audit/codeExceptions.ts, and goes with CIV-7277.
 */
export const STOP_ROWS_KEPT_AS_MAIN: ReadonlySet<string> = new Set([
  ...['Weekday|evening', 'Saturday|midday', 'Saturday|pmPeak', 'Sunday|midday', 'Sunday|pmPeak'].map(when => `niagara::3071|${when}|209|THOROLD STONE - MT. CARMEL`),
  ...['401', '402', '405', '406', '407', '408', '409', '410', '411', '412', '413', '414', '415', '416', '621', '626', '629', '631', '635']
    .flatMap(stop => [stop, `${stop}N`, `${stop}S`]).map(stop => `nyct-subway::${stop}|Saturday|overnight|4|Crown Hts-Utica Av`),
]);

/** Whether a stop card's destination row is one of the named ones at this stop. */
export function stopRowKeptAsMain(p: ShapeProperties, period: TimePeriod, stopId: string): boolean {
  return STOP_ROWS_KEPT_AS_MAIN.has(`${p.agencySlug}::${stopId}|${p.day}|${period}|${p.routeId}|${p.headsign}`);
}
