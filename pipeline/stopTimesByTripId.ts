/** CIV-5345: stop_times rows grouped by trip_id, in file order. One copy of the group-by the pipeline files each typed out. */
import type { GtfsStopTime } from '../types/gtfs.js';

export function stopTimesByTripId(stopTimes: Iterable<GtfsStopTime>): Map<string, GtfsStopTime[]> {
  const byTrip = new Map<string, GtfsStopTime[]>();
  for (const st of stopTimes) {
    const list = byTrip.get(st.trip_id);
    if (list) list.push(st);
    else byTrip.set(st.trip_id, [st]);
  }
  return byTrip;
}
