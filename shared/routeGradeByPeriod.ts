import type { PeriodKey } from './config.js';
import { routeFilterReading } from './routeHeadwayFilter.js';

type Props = Record<string, unknown>;

/**
 * CIV-4851 (#1515): a route's grade in each part of the day its rows store, by routeFilterReading (null where it has none),
 * for readers outside the map (History's current snapshots); undefined where no row stores a period value.
 */
export function routeGradeByPeriod(features: ReadonlyArray<object>): Partial<Record<PeriodKey, number | null>> | undefined {
  const stored = new Set<string>();
  for (const f of features as ReadonlyArray<Props>) {
    for (const k of Object.keys((f.routeFilterHeadwayByPeriod ?? f.worstDirectionHeadwayByPeriod ?? {}) as object)) stored.add(k);
  }
  if (!stored.size) return undefined;
  const out: Partial<Record<PeriodKey, number | null>> = {};
  for (const k of stored) out[k as PeriodKey] = routeFilterReading(features, k as PeriodKey).wait;
  return out;
}
