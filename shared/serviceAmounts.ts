import type { DayType } from './rules/days';
import { DAY_BIT, tripsOnDay, type TimetableIndex } from './timetable';

/** CIV-4446: one route's scheduled service on a day type, from the timetable index. */
export interface RouteServiceAmount {
  /** Trips that day, each departure once (a frequency-based trip is one per expanded start). */
  trips: number;
  /** Each trip's first departure to its last arrival, summed (in service only: no layover or trips to the garage). */
  tripMinutes: number;
  /** Each trip's km along its shape, summed, over the trips that have one. */
  km: number;
  /** Trips with no shape to measure, left out of km. */
  tripsWithoutKm: number;
  /** CIV-6327: trips at exactly another trip's stops and times that may be extra buses, in none of the figures above. Known repeats are in neither. */
  sameTime: { trips: number; tripMinutes: number; km: number };
}

/**
 * CIV-4446: each route's service amounts on a day type, keyed by route id: the one place trips are totalled. Trips alike in every stop and time
 * count once (CIV-6327), and those that may be extra buses are given apart. Null for an index released before service
 * amounts (its trips carry no last arrival).
 */
export function serviceAmountsOf(index: Pick<TimetableIndex, 'routes' | 'trips' | 'sameTime' | 'repeats'>, day: DayType): Map<string, RouteServiceAmount> | null {
  if (!index.trips.some(t => t[5] != null)) return null;
  const bit = DAY_BIT[day];
  const out = new Map<string, RouteServiceAmount>();
  // A timetable built before the known repeats were marked can't say which copies are which: it is counted as listed until it is built again.
  const again = tripsOnDay(index.repeats && index.sameTime, day), known = tripsOnDay(index.repeats, day);
  for (const [i, [r, , mask, , first, last, km]] of index.trips.entries()) {
    if (!(mask & bit) || first == null || last == null) continue;
    const id = index.routes[r][0];
    const a = out.get(id) ?? out.set(id, { trips: 0, tripMinutes: 0, km: 0, tripsWithoutKm: 0, sameTime: { trips: 0, tripMinutes: 0, km: 0 } }).get(id)!;
    if (again.has(i)) {
      if (known.has(i)) continue;
      a.sameTime.trips++;
      a.sameTime.tripMinutes += last - first;
      a.sameTime.km += km ?? 0;
      continue;
    }
    a.trips++;
    a.tripMinutes += last - first;
    if (km == null) a.tripsWithoutKm++; else a.km += km;
  }
  return out;
}
