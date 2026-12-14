/** CIV-1092: helpers the corridors prototype's local scripts share. */
import { VISIT_FIELDS, type Timetable } from '../../shared/timetable';

/** A stop's place as the timetable keeps it: a place itself, or a child stop's station (Timetable.childStops). */
export function placeOfStop(t: Timetable): (stopId: string) => string {
  const station = new Map<string, string>();
  for (const [stop, pairs] of Object.entries(t.childStops ?? {})) {
    const trip = t.trips[pairs[0]];
    if (trip) station.set(stop, t.places[trip[3][pairs[1] * VISIT_FIELDS]]);
  }
  return id => station.get(id) ?? id;
}
