import type { GtfsData } from '../../types/gtfs.js';
import { readStopTimes } from '../stopTimesView.js';

/**
 * CIV-7014: for an agency whose feed names some trips of a line and leaves others blank (GPTC R4 weekdays toward Indy Blvd
 * and Ridge Road: 11 trips "To South Hammond Walmart", the 10 AM and noon ones no headsign), a trip with no headsign takes
 * the one its route's named trips carry over exactly the same stops in the same order, when that is one headsign. Left
 * alone, the blank trips read their last stop's name and made a second row, so an hourly line showed two-hour gaps.
 * Runs before the headsigns are filled from last stops (synthesizeTripHeadsigns).
 *
 * Opt-in per route (`headsignFromSameStops` lists route ids): GPTC R-BMX's unnamed 5:02 AM trip would take "Roundtrip", a
 * worse name than its last stop's.
 */
export function headsignsFromSameStops(gtfs: GtfsData, routeIds: readonly string[]): { gtfs: GtfsData; renamed: number } {
  const trips = gtfs.trips ?? [];
  const isBlank = (t: (typeof trips)[number]) => !t.trip_headsign?.trim();
  const routes = new Set(trips.filter(t => isBlank(t) && routeIds.includes(t.route_id)).map(t => t.route_id));
  const wanted = new Set(trips.filter(t => routes.has(t.route_id)).map(t => t.trip_id));
  const visits = new Map<string, { seq: number; stop: string }[]>();
  for (const st of readStopTimes(gtfs)) {
    const seq = parseInt(st.stop_sequence);
    if (!wanted.has(st.trip_id) || Number.isNaN(seq)) continue;
    (visits.get(st.trip_id) ?? visits.set(st.trip_id, []).get(st.trip_id)!).push({ seq, stop: st.stop_id });
  }
  const patternOf = (t: (typeof trips)[number]) => {
    const list = visits.get(t.trip_id);
    return list ? [t.route_id, ...list.sort((a, b) => a.seq - b.seq).map(v => v.stop)].join('\u0000') : null;
  };
  const names = new Map<string, Set<string>>();
  for (const t of trips) {
    if (isBlank(t) || !routes.has(t.route_id)) continue;
    const pattern = patternOf(t);
    if (pattern) names.set(pattern, (names.get(pattern) ?? new Set()).add(t.trip_headsign!));
  }
  let renamed = 0;
  const out = trips.map(t => {
    const found = isBlank(t) && routes.has(t.route_id) ? names.get(patternOf(t) ?? '') : undefined;
    if (found?.size !== 1) return t;
    renamed++;
    return { ...t, trip_headsign: [...found][0] };
  });
  return { gtfs: renamed ? { ...gtfs, trips: out } : gtfs, renamed };
}
