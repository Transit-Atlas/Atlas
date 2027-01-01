import type { ShapeProperties, TimePeriod } from './cardTypes';
import { keepsWordsByName } from './cutTripStops';

/** Stands for a route's own line, which names no destination. */
const OWN_LINE = '(route)';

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
  // Strategy, 2026-12-31: four routes whose day starts at about 3 AM. The night rule reads them as still running from the night before, so their first buses
  // count for that night: Metro Transit 54 at 56680, Saturday, has a bus at 5:58 AM and read "Irregular". These go with CIV-8064.
  ...['22729', '22748', '22749', '22750', '22751', '22752', '22938', '22984', '26420', '26669', '26670', '26671', '26672', '26673', '26674', '26895', '26896', '28755', '33599']
    .map(stop => `dart::${stop}|Sunday|overnight|27513|RED LINE - PARKER ROAD`),
  ...['22749', '22750', '22751', '22752', '28264', '29825'].map(stop => `dart::${stop}|Sunday|overnight|27512|${OWN_LINE}`),
  ...['5283', '5287', '5293', '5323', '5533', '12878', '12886', '12927', '12934', '12972', '13851', '42319', '56680']
    .map(stop => `metro-transit::${stop}|Saturday|overnight|54|Ltd Stop / Mall Amer / Via Airport`),
  'pace-bus::379w0300|Saturday|overnight|379|Midway CTA Station',
  // Strategy, 2026-12-31: Maryland's 75 on Saturday. Its 4:21 and 5:21 AM buses at 3320 count for Friday night, and the Weekday card there shows no line to
  // Patapsco. These go once that card shows its own 4:16 and 5:19 buses (CIV-7277).
  ...['3320', '12439', '12440', '12461'].map(stop => `mta-maryland::${stop}|Saturday|overnight|11665|PATAPSCO STATION`),
]);

/** Whether a stop card's destination row is one of the named ones at this stop. */
export function stopRowKeptAsMain(p: ShapeProperties, period: TimePeriod, stopId: string): boolean {
  return keepsWordsByName(p.agencySlug ?? '', [p.routeId ?? ''], [stopId], p.day ?? '', period) || STOP_ROWS_KEPT_AS_MAIN.has(`${p.agencySlug}::${stopId}|${p.day}|${period}|${p.routeId}|${p.headsign}`);
}

/** Whether a route's own line, which names no destination, is one of the named ones at a stop of the card. */
export const ownLineKeptAsMain = (slug: string, routeIds: readonly string[], stopIds: Iterable<string>, day: string, period: string): boolean =>
  [...stopIds].some(stopId => routeIds.some(routeId => STOP_ROWS_KEPT_AS_MAIN.has(`${slug}::${stopId}|${day}|${period}|${routeId}|${OWN_LINE}`)));
