import { PERIOD_MINUTES as PERIODS, type PeriodKey } from '../shared/config.js';
import type { DayType } from '../shared/dayTypes.js';
import type { StopEdgesByPeriod } from '../shared/stopEdges.js';
import type { PeriodEdge } from '../shared/periodEdge.js';
import { boardsAt } from './stopEligibility.js';
import { t2m } from './transit-utils.js';

/**
 * CIV-7590 (Strategy, 2026-12-28): stop card lines that keep a bare wait, by name, because the time they would give is wrong. Agency-only
 * (config/agencies/{slug}.json bareEndTimes), each until its cause is fixed:
 * - a later bus to the same place is in no row of the data (VIA 25 to Downtown at 93939, weekday evening, "until 9:24 PM": the last
 *   ones, signed "Downtown Only", have none), until stop cards are built from every bus that leaves (CIV-7277 step 3.1);
 * - the time is of a bus nobody can board (Broome 8 at 844), until CIV-7591;
 * - the bus is the night before's, listed after midnight under the next date (CTA 3 at 2220, Saturday late), until CIV-7829.
 */
export interface BareEndTimeRow {
  /** The route's short name, or its route id where it has none. */
  route: string;
  day: DayType;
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
  route: string,
  day: string,
): Record<string, StopEdgesByPeriod> | null {
  for (const row of rows ?? []) {
    if (row.route !== route || row.day !== day) continue;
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

interface StopTime { stop_id: string; stop_sequence?: string | number; departure_time?: string; arrival_time?: string; pickup_type?: string | null }

/** When buses can be boarded again at a stop their trip already passed: loops, and stations passed at two platforms. A trip's last stop is no departure. */
export function laterPasses(trips: Iterable<readonly StopTime[] | undefined>, parentOf: ReadonlyMap<string, string>): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const stops of trips) {
    const ordered = [...(stops ?? [])].sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
    const seen = new Set<string>();
    ordered.forEach((st, i) => {
      const minutes = t2m(st.departure_time || st.arrival_time || '');
      for (const id of [st.stop_id, parentOf.get(st.stop_id)]) {
        if (id == null) continue;
        if (seen.has(id) && i < ordered.length - 1 && minutes != null && boardsAt(st)) (out.get(id) ?? out.set(id, []).get(id)!).push(minutes);
        seen.add(id);
      }
    });
  }
  return out;
}

/**
 * CIV-7590: the saved times hold a trip's first pass of a stop only, so where the same bus passes again after the "until"
 * time and in the same part of the day, that time isn't the last bus (Muncie's Mall loop at Kohlmetz / Elm, weekday evening:
 * "until 8:47 PM", with buses at 8:50 and 9:05). The mark comes off and the line keeps its bare wait.
 */
export function dropMarksBeforeLaterPass(
  edges: Record<string, StopEdgesByPeriod>,
  measuringEdges: Partial<Record<PeriodKey, PeriodEdge>>,
  later: ReadonlyMap<string, readonly number[]>,
): void {
  for (const [stopId, here] of Object.entries(edges)) {
    const passes = later.get(stopId);
    if (!here.same || !passes) continue;
    here.same = here.same.filter(period => {
      const until = measuringEdges[period]?.until;
      return until == null || !passes.some(minutes => minutes > until && minutes < PERIODS[period].end);
    });
    if (here.same.length === 0) delete here.same;
    if (Object.keys(here).length === 0) delete edges[stopId];
  }
}
