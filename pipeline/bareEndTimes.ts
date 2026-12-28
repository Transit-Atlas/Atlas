import type { PeriodKey } from '../shared/config.js';
import type { StopEdgesByPeriod } from '../shared/stopEdges.js';

/**
 * CIV-7590 (Strategy, 2026-12-28): stop card lines that keep a bare wait, by name, because a later bus to the same place
 * is in no row of the data, so "until 9:49 PM" would name a last bus that isn't the last (VIA 25 to Downtown at 93939,
 * weekday evening: another leaves at 9:54). Agency-only (config/agencies/{slug}.json bareEndTimes), until stop cards are
 * built from every bus that leaves (CIV-7277 step 3.1).
 */
export interface BareEndTimeRow {
  /** The route's short name. */
  routeShortName: string;
  day: 'Weekday' | 'Saturday' | 'Sunday';
  period: PeriodKey;
  stopIds: string[];
  reason: string;
  issue: string;
  date: string;
}

/** Takes the "same times as the measuring stop" mark off the named stops, for the named day and part of the day only. */
export function dropBareEndTimes(
  edges: Record<string, StopEdgesByPeriod>,
  rows: readonly BareEndTimeRow[] | undefined,
  routeShortName: string,
  day: string,
): Record<string, StopEdgesByPeriod> | null {
  for (const row of rows ?? []) {
    if (row.routeShortName !== routeShortName || row.day !== day) continue;
    for (const stopId of row.stopIds) {
      const here = edges[stopId];
      if (!here?.same) continue;
      here.same = here.same.filter(period => period !== row.period);
      if (here.same.length === 0) delete here.same;
      if (Object.keys(here).length === 0) delete edges[stopId];
    }
  }
  return Object.keys(edges).length > 0 ? edges : null;
}
