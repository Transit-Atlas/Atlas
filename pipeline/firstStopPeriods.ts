import type { PeriodKey } from '../shared/config.js';

/**
 * CIV-4465 (Ryan 2026-12-08 picked 1, "1 now and then look into whether 2 would make other routes more accurate"): the
 * parts of the day where one route's period values count its buses by when they leave their first stop, not by when they
 * reach its end stop. NYC QM20's express buses leave Queens in the AM peak and reach Manhattan after 10, so its midday
 * read every 15 from AM-peak buses. Agency-only (config/agencies/{slug}.json firstStopPeriods); every other route keeps
 * the end-stop reading.
 */
export interface FirstStopPeriodRow {
  /** The route's short name. */
  routeShortName: string;
  /** The parts of the day read by first-stop departure (QM20: midday). */
  periods: PeriodKey[];
  reason: string;
  issue: string;
  date: string;
}

/** The parts of the day a route reads by first-stop departure; undefined for every route no row names. */
export function firstStopPeriodsFor(rows: readonly FirstStopPeriodRow[] | undefined, routeShortName: string): ReadonlySet<PeriodKey> | undefined {
  const periods = (rows ?? []).filter(r => r.routeShortName === routeShortName).flatMap(r => r.periods);
  return periods.length > 0 ? new Set(periods) : undefined;
}
