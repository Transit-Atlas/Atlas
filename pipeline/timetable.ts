/**
 * CIV-3205: builds an agency's timetable (shared/timetable.ts) from its schedule, read the way stopToStop.ts reads it:
 * the read week, each calendar day's active services, near-duplicate trips dropped, frequency windows expanded with the
 * shared rules, and Weekday on the representative weekday. Stops are kept as places (parent station or the stop).
 * It only adds a file: nothing the map reads comes from here.
 */
import type { DayName, GtfsData } from '../types/gtfs.js';
import { WEEKDAYS, type DayType } from '../shared/rules/days.js';
import { totalDepartures } from '../shared/combinedService.js';
import { DAY_BIT, TIMETABLE_VERSION, type Timetable } from '../shared/timetable.js';
import { nearDuplicateTripIds } from './nearDuplicateTrips.js';
import { pickRepresentativeWeekday, ROUTE_FULL_WEEK_MIN_WEEKDAYS } from './representativeWeekday.js';
import { placeOf, serviceDays } from './stopToStop.js';
import type { WatchedLeg } from './watchedTripFlags.js';
import { expandTripFrequencyWindows, parseFrequencyWindow, t2m, type FrequencyWindow } from './transit-utils.js';
import { kmAlongShape, shapeFromLatLon } from './tripKm.js';
import type { Shape } from '../shared/shapeProjection.js';
import { readStopTimes } from './stopTimesView.js';

/**
 * `week` is the read week processing used (its reference date and each calendar day's active services), so an agency's
 * timetable is read on the same days as its map, an expired feed's own week included. Without it, stopToStop's own read.
 * `dates` is the real date that week read each day on (ServiceWeek.dates), kept as datesRead (CIV-7293).
 */
export function buildTimetable(gtfs: GtfsData, week: { referenceDate: string; byDay: ReadonlyMap<DayName, ReadonlySet<string>>; dates?: Readonly<Record<DayName, string | null>> } = serviceDays(gtfs), flaggedLegs: readonly WatchedLeg[] = []): Timetable {
  const { referenceDate, byDay } = week;
  const place = placeOf(gtfs);
  const duplicates = nearDuplicateTripIds(gtfs, byDay);
  const anyDay = new Set<string>();
  for (const ids of byDay.values()) for (const id of ids) anyDay.add(id);
  const trips = (gtfs.trips ?? []).filter(t => anyDay.has(t.service_id) && !duplicates.has(t.trip_id));
  const byTrip = new Map(trips.map(t => [t.trip_id, [] as Array<{ seq: number; stop: string; place: string; dep: number | null; arr: number | null; noPickup: boolean; estimated: boolean }>]));
  for (const st of readStopTimes(gtfs)) {
    const list = byTrip.get(st.trip_id);
    const seq = parseInt(st.stop_sequence);
    if (!list || Number.isNaN(seq)) continue;
    list.push({ seq, stop: st.stop_id, place: place(st.stop_id), dep: t2m(st.departure_time) ?? t2m(st.arrival_time), arr: t2m(st.arrival_time) ?? t2m(st.departure_time), noPickup: st.pickup_type?.trim() === '1', estimated: st.atlasEstimated === true });
  }
  const windows = new Map<string, FrequencyWindow[]>();
  for (const f of gtfs.frequencies ?? []) {
    const w = parseFrequencyWindow(f);
    if (w && byTrip.has(f.trip_id)) (windows.get(f.trip_id) ?? windows.set(f.trip_id, []).get(f.trip_id)!).push(w);
  }

  // Weekday is read on the representative weekday, picked from the whole schedule's trip counts.
  const countOn = (d: DayName) => totalDepartures(trips.map(t => byDay.get(d)?.has(t.service_id) ? Math.max(1, windows.has(t.trip_id) ? expandTripFrequencyWindows(windows.get(t.trip_id)!).length : 1) : 0));
  const counts = WEEKDAYS.map(countOn);
  const wi = pickRepresentativeWeekday(counts, counts.filter(c => c > 0).length >= ROUTE_FULL_WEEK_MIN_WEEKDAYS);
  const days: Record<DayType, DayName | null> = { Weekday: wi == null ? null : WEEKDAYS[wi], Saturday: 'Saturday', Sunday: 'Sunday' };
  for (const k of ['Saturday', 'Sunday'] as const) if (!trips.some(t => byDay.get(k)?.has(t.service_id))) days[k] = null;
  // With no weekday trips there is no representative weekday, so the first weekday read stands for it.
  const { dates } = week;
  const datesRead = dates && [{ Weekday: wi == null ? WEEKDAYS.map(d => dates[d]).find(d => d) ?? null : dates[WEEKDAYS[wi]], Saturday: dates.Saturday, Sunday: dates.Sunday }];

  const places: string[] = [], placeIdx = new Map<string, number>();
  const routes: Array<[string, string]> = [], routeIdx = new Map<string, number>();
  const headsigns: string[] = [], headsignIdx = new Map<string, number>();
  const idx = <K>(map: Map<K, number>, key: K, add: () => void) => { let i = map.get(key); if (i == null) { i = map.size; map.set(key, i); add(); } return i; };
  const routeName = new Map((gtfs.routes ?? []).map(r => [r.route_id, (r.route_short_name || r.route_long_name || r.route_id).trim()]));
  const out: Timetable['trips'] = [];
  // CIV-3557: legs a reported feed problem names (watchedTripFlags.ts), as [trip, from position, to position, minutes, km].
  const legsByTrip = new Map<string, WatchedLeg[]>();
  for (const l of flaggedLegs) (legsByTrip.get(l.tripId) ?? legsByTrip.set(l.tripId, []).get(l.tripId)!).push(l);
  const flagged: NonNullable<Timetable['flagged']> = [];
  // CIV-4446: each trip's km along its shape (kmAlongShape), worked out once per shape and stop list.
  const shapePoints = new Map((gtfs.shapes ?? []).map(s => [s.id, s.points]));
  const shapes = new Map<string, Shape>();
  const stopAt = new Map((gtfs.stops ?? []).map(s => [s.stop_id, { lat: Number(s.stop_lat), lon: Number(s.stop_lon) }]));
  const kmMemo = new Map<string, number | null>();
  const kmOf = (shapeId: string | undefined, stopIds: string[]): number | null => {
    const pts = shapeId ? shapePoints.get(shapeId) : undefined;
    if (!shapeId || !pts) return null;
    const key = `${shapeId}|${stopIds.join(',')}`;
    if (kmMemo.has(key)) return kmMemo.get(key)!;
    const shape = shapes.get(shapeId) ?? shapes.set(shapeId, shapeFromLatLon(pts)).get(shapeId)!;
    const at = stopIds.map(id => stopAt.get(id));
    const km = at.every(p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) ? kmAlongShape(shape, at as { lat: number; lon: number }[]) : null;
    kmMemo.set(key, km);
    return km;
  };
  // CIV-4513 (#2315): stations whose visits use several child stops; each child's visits are also kept under its own id.
  const childrenOf = new Map<string, Set<string>>();
  for (const list of byTrip.values()) for (const v of list) if (v.stop !== v.place) (childrenOf.get(v.place) ?? childrenOf.set(v.place, new Set()).get(v.place)!).add(v.stop);
  const childStops: Record<string, number[]> = {};
  // #1654 (CIV-5381): visits where riders can't board (pickup_type 1) and the trip goes on, as [trip, position] pairs.
  const noPickup: number[] = [];
  // CIV-6221: visits whose time Atlas worked out between timed stops (the feed left it blank), as [trip, position] pairs.
  const estimated: number[] = [];
  // #1595 (CIV-5164): each entry's direction, as the route's rows are grouped (resultExtras' trips lookup reads it the same way).
  const tripDirections: number[] = [];
  for (const t of trips) {
    let mask = 0;
    for (const k of ['Weekday', 'Saturday', 'Sunday'] as const) if (days[k] && byDay.get(days[k]!)?.has(t.service_id)) mask |= DAY_BIT[k];
    const visits = byTrip.get(t.trip_id)!.filter(v => v.dep != null && v.arr != null).sort((a, b) => a.seq - b.seq);
    if (!mask || visits.length < 2) continue;
    const r = idx(routeIdx, t.route_id, () => routes.push([t.route_id, routeName.get(t.route_id) ?? t.route_id]));
    const hs = t.trip_headsign?.trim();
    const h = hs ? idx(headsignIdx, hs, () => headsigns.push(hs)) : -1;
    const first = visits[0].dep!;
    const km = kmOf(t.shape_id, visits.map(v => v.stop));
    const dir = Number(t.direction_id ?? 0);
    const w = windows.get(t.trip_id);
    // A frequency-based trip: one entry per expanded start, its stop times shifted from the template's first departure.
    const starts = w ? expandTripFrequencyWindows(w, visits[visits.length - 1].arr! - first).map(s => Math.round(s)) : [first];
    for (const s of starts) {
      const shift = s - first;
      const flat: number[] = [];
      for (const v of visits) flat.push(idx(placeIdx, v.place, () => places.push(v.place)), v.dep! + shift, v.arr! + shift);
      out.push(km == null ? [r, h, mask, flat] : [r, h, mask, flat, km]);
      tripDirections.push(Number.isFinite(dir) ? dir : 0);
      visits.forEach((v, pos) => { if ((childrenOf.get(v.place)?.size ?? 0) > 1) (childStops[v.stop] ??= []).push(out.length - 1, pos); });
      visits.forEach((v, pos) => { if (v.noPickup && pos < visits.length - 1) noPickup.push(out.length - 1, pos); });
      visits.forEach((v, pos) => { if (v.estimated) estimated.push(out.length - 1, pos); });
      for (const l of legsByTrip.get(t.trip_id) ?? []) {
        const a = visits.findIndex(v => v.stop === l.fromStopId);
        const b = a < 0 ? -1 : visits.findIndex((v, i) => i > a && v.stop === l.toStopId);
        if (b > a) flagged.push([out.length - 1, a, b, Math.round(l.minutes), Math.round(l.km * 10) / 10]);
      }
    }
  }
  return { v: TIMETABLE_VERSION, referenceDate, days, ...(datesRead ? { datesRead } : {}), places, routes, headsigns, trips: out, kmMeasured: true, tripDirections, ...(flagged.length ? { flagged } : {}), ...(Object.keys(childStops).length ? { childStops } : {}), ...(noPickup.length ? { noPickup } : {}), ...(estimated.length ? { estimated } : {}) };
}
