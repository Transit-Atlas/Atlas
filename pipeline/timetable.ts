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
import { MINUTES_PER_DAY, PERIOD_MINUTES } from '../shared/rules/periods.js';
import type { TripList } from './serviceNight.js';
import { isClosedStop } from './lastOpenStop.js';
import { sameTimeTrips } from '../shared/sameTimeTrips.js';

/**
 * `week` is the read week processing used (its reference date and each calendar day's active services), so an agency's
 * timetable is read on the same days as its map, an expired feed's own week included. Without it, stopToStop's own read.
 * `dates` is the real date that week read each day on (ServiceWeek.dates), kept as datesRead (CIV-7293).
 */
export function buildTimetable(gtfs: GtfsData, week: TimetableWeek = serviceDays(gtfs), flaggedLegs: readonly WatchedLeg[] = []): Timetable {
  return timetableWithNights(gtfs, week, flaggedLegs).published.timetable;
}

export interface TimetableWeek { referenceDate: string; byDay: ReadonlyMap<DayName, ReadonlySet<string>>; dates?: Readonly<Record<DayName, string | null>> }

/** CIV-7449: the lists a trip is on, for the shared night function (serviceNight.ts): the published day types' own bits, then the real Monday and Friday. */
export const LIST_BIT = { ...DAY_BIT, Monday: 8, Friday: 16 } as const satisfies Record<TripList, number>;
/** Trips as the timetable holds them, with what only the build reads: each trip's lists (LIST_BIT), where one has only closed stops left, and its ID in the feed. */
export interface ListedTrips { timetable: Timetable; lists: number[]; closedFrom: Map<number, number>; ids?: string[] }

/**
 * The published timetable, and beside it the trips it has no room for that a night needs: those of the real Monday that set off before
 * 6 AM (Sunday's night) and those Friday writes past midnight. `feedDays`: the lists the feed has any service on. `incomplete`: a Monday or
 * Friday with less than half the typical weekday's trips. The TTC's file has only Christmas and New Year's Day for Fridays, and the read week
 * keeps just the few trips that run on other days too. No service at all on Monday is that day's own answer (Strategy, CIV-7522).
 */
export function timetableWithNights(gtfs: GtfsData, week: TimetableWeek, flaggedLegs: readonly WatchedLeg[] = []): { published: ListedTrips; nights: ListedTrips; feedDays: ReadonlySet<TripList>; incomplete: ReadonlySet<TripList>; stopNames: ReadonlyMap<string, string> } {
  const { referenceDate, byDay } = week;
  const place = placeOf(gtfs);
  const duplicates = nearDuplicateTripIds(gtfs, byDay);
  const anyDay = new Set<string>();
  for (const ids of byDay.values()) for (const id of ids) anyDay.add(id);
  const trips = (gtfs.trips ?? []).filter(t => anyDay.has(t.service_id) && !duplicates.has(t.trip_id));
  const byTrip = new Map(trips.map(t => [t.trip_id, [] as Array<{ seq: number; stop: string; place: string; dep: number | null; arr: number | null; noPickup: boolean; noDropOff: boolean; closed: boolean; estimated: boolean }>]));
  for (const st of readStopTimes(gtfs)) {
    const list = byTrip.get(st.trip_id);
    const seq = parseInt(st.stop_sequence);
    if (!list || Number.isNaN(seq)) continue;
    list.push({ seq, stop: st.stop_id, place: place(st.stop_id), dep: t2m(st.departure_time) ?? t2m(st.arrival_time), arr: t2m(st.arrival_time) ?? t2m(st.departure_time), noPickup: st.pickup_type?.trim() === '1', noDropOff: st.drop_off_type?.trim() === '1', closed: isClosedStop(st), estimated: st.atlasEstimated === true });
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

  const newSet = () => ({
    places: [] as string[], placeIdx: new Map<string, number>(), routes: [] as Array<[string, string]>, routeIdx: new Map<string, number>(), headsigns: [] as string[], headsignIdx: new Map<string, number>(),
    out: [] as Timetable['trips'], lists: [] as number[], ids: [] as string[],
    // CIV-6327: the vehicle that runs each trip: its block, or the trip itself where the feed names none.
    vehicles: [] as string[],
    // CIV-7449: where a trip has only closed stops left, by trip.
    closedFrom: new Map<number, number>(),
    // CIV-3557: legs a reported feed problem names (watchedTripFlags.ts), as [trip, from position, to position, minutes, km].
    flagged: [] as NonNullable<Timetable['flagged']>,
    // CIV-4513 (#2315): stations whose visits use several child stops; each child's visits are also kept under its own id.
    childStops: {} as Record<string, number[]>,
    // #1654 (CIV-5381): visits where riders can't board (pickup_type 1) and the trip goes on, as [trip, position] pairs.
    noPickup: [] as number[],
    // CIV-7481: visits where riders can't get off (drop_off_type 1) past the trip's first stop, as [trip, position] pairs.
    noDropOff: [] as number[],
    // CIV-6221: visits whose time Atlas worked out between timed stops (the feed left it blank), as [trip, position] pairs.
    estimated: [] as number[],
    // #1595 (CIV-5164): each entry's direction, as the route's rows are grouped (resultExtras' trips lookup reads it the same way).
    tripDirections: [] as number[],
  });
  const published = newSet(), nights = newSet();
  const idx = <K>(map: Map<K, number>, key: K, add: () => void) => { let i = map.get(key); if (i == null) { i = map.size; map.set(key, i); add(); } return i; };
  const routeName = new Map((gtfs.routes ?? []).map(r => [r.route_id, (r.route_short_name || r.route_long_name || r.route_id).trim()]));
  const legsByTrip = new Map<string, WatchedLeg[]>();
  for (const l of flaggedLegs) (legsByTrip.get(l.tripId) ?? legsByTrip.set(l.tripId, []).get(l.tripId)!).push(l);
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
  const childrenOf = new Map<string, Set<string>>();
  for (const list of byTrip.values()) for (const v of list) if (v.stop !== v.place) (childrenOf.get(v.place) ?? childrenOf.set(v.place, new Set()).get(v.place)!).add(v.stop);
  for (const t of trips) {
    let mask = 0;
    for (const k of ['Weekday', 'Saturday', 'Sunday'] as const) if (days[k] && byDay.get(days[k]!)?.has(t.service_id)) mask |= DAY_BIT[k];
    const visits = byTrip.get(t.trip_id)!.filter(v => v.dep != null && v.arr != null).sort((a, b) => a.seq - b.seq);
    const lists = mask | (byDay.get('Monday')?.has(t.service_id) ? LIST_BIT.Monday : 0) | (byDay.get('Friday')?.has(t.service_id) ? LIST_BIT.Friday : 0);
    if (!lists || visits.length < 2) continue;
    const first = visits[0].dep!;
    const km = kmOf(t.shape_id, visits.map(v => v.stop));
    const dir = Number(t.direction_id ?? 0);
    const w = windows.get(t.trip_id);
    // A frequency-based trip: one entry per expanded start, its stop times shifted from the template's first departure.
    const starts = w ? expandTripFrequencyWindows(w, visits[visits.length - 1].arr! - first).map(s => Math.round(s)) : [first];
    for (const s of starts) {
      if (!mask && !((lists & LIST_BIT.Monday && s < PERIOD_MINUTES.amPeak.start) || (lists & LIST_BIT.Friday && s >= MINUTES_PER_DAY))) continue;
      const { places, placeIdx, routes, routeIdx, headsigns, headsignIdx, out, flagged, childStops, noPickup, noDropOff, estimated, tripDirections, ...set } = mask ? published : nights;
      const r = idx(routeIdx, t.route_id, () => routes.push([t.route_id, routeName.get(t.route_id) ?? t.route_id]));
      const hs = t.trip_headsign?.trim();
      const h = hs ? idx(headsignIdx, hs, () => headsigns.push(hs)) : -1;
      const shift = s - first;
      const flat: number[] = [];
      for (const v of visits) flat.push(idx(placeIdx, v.place, () => places.push(v.place)), v.dep! + shift, v.arr! + shift);
      out.push(km == null ? [r, h, mask, flat] : [r, h, mask, flat, km]);
      set.lists.push(lists);
      set.ids.push(t.trip_id);
      set.vehicles.push(t.block_id?.trim() ? `block ${t.block_id.trim()}` : `trip ${t.trip_id}`);
      tripDirections.push(Number.isFinite(dir) ? dir : 0);
      visits.forEach((v, pos) => { if ((childrenOf.get(v.place)?.size ?? 0) > 1) (childStops[v.stop] ??= []).push(out.length - 1, pos); });
      visits.forEach((v, pos) => { if (v.noPickup && pos < visits.length - 1) noPickup.push(out.length - 1, pos); });
      const open = visits.findLastIndex(v => !v.closed) + 1;
      if (open < visits.length) set.closedFrom.set(out.length - 1, open);
      // A trip's last stop marked so is still where everyone gets off: TTC 37 at Islington Station, TransLink 99 at Commercial Dr.
      visits.forEach((v, pos) => { if (v.noDropOff && pos > 0 && pos < visits.length - 1) noDropOff.push(out.length - 1, pos); });
      visits.forEach((v, pos) => { if (v.estimated) estimated.push(out.length - 1, pos); });
      for (const l of legsByTrip.get(t.trip_id) ?? []) {
        const a = visits.findIndex(v => v.stop === l.fromStopId);
        const b = a < 0 ? -1 : visits.findIndex((v, i) => i > a && v.stop === l.toStopId);
        if (b > a) flagged.push([out.length - 1, a, b, Math.round(l.minutes), Math.round(l.km * 10) / 10]);
      }
    }
  }
  const listed = ({ places, routes, headsigns, out, flagged, childStops, noPickup, noDropOff, estimated, tripDirections, lists, ids, vehicles, closedFrom }: ReturnType<typeof newSet>): ListedTrips => {
    // One bus can't run a trip twice at once; and where the agency's own timetable shows each bus once, every copy is a repeat (Whitehorse, most Dutchess routes).
    const once = gtfs.sameTimeTrips, shownOnce = (trip: number) => once === 'repeats' || once?.includes(routes[out[trip][0]][0]);
    const repeats = sameTimeTrips({ trips: out, tripDirections, noPickup }, trip => (shownOnce(trip) ? '' : vehicles[trip]));
    return { lists, ids, closedFrom, timetable: { v: TIMETABLE_VERSION, referenceDate, days, ...(datesRead ? { datesRead } : {}), places, routes, headsigns, trips: out, kmMeasured: true, tripDirections, ...(flagged.length ? { flagged } : {}), ...(Object.keys(childStops).length ? { childStops } : {}), ...(noPickup.length ? { noPickup } : {}), noDropOff, ...(estimated.length ? { estimated } : {}), ...(repeats.length ? { repeats } : {}) } };
  };
  const runs = (day: DayName) => trips.some(t => byDay.get(day)?.has(t.service_id));
  const feedDays = new Set<TripList>([...(days.Weekday ? ['Weekday' as const] : []), ...(['Saturday', 'Sunday', 'Monday', 'Friday'] as const).filter(runs)]);
  const incomplete = new Set((['Monday', 'Friday'] as const).filter(day => (day === 'Friday' || feedDays.has(day)) && wi != null && counts[WEEKDAYS.indexOf(day)] * 2 < counts[wi]));
  return { published: listed(published), nights: listed(nights), feedDays, incomplete, stopNames: new Map((gtfs.stops ?? []).map(s => [s.stop_id, (s.stop_name ?? '').trim()])) };
}
