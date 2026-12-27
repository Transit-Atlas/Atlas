import { stopRoutePeriodBitsForSpan } from '../shared/stopRoutePeriods.js';
import type { DayType } from '../shared/dayTypes.js';
import { makeRidesOn } from './endingArrivals.js';
import { boardsAt } from './stopEligibility.js';
import { isSingleTripFrequencyWindow, t2m, type FrequencyWindow } from './transit-utils.js';

/** The departures of a trip's frequencies.txt rows after the first, in each row that is one scheduled trip written as a window. */
function timesReadAsOneTrip(windows: readonly FrequencyWindow[], tripSpan: number): number[] {
  return windows.flatMap(w => {
    const literal: number[] = [];
    if (w.headwayMinutes > 0) for (let t = w.start; t < w.end; t += w.headwayMinutes) literal.push(t);
    return isSingleTripFrequencyWindow(w.end - w.start, literal.length, tripSpan, windows.length) ? literal.slice(1) : [];
  });
}

interface TripRow { trip_id: string; route_id: string; service_id: string }
interface StopTimeRow { stop_id: string; stop_sequence?: string | number; departure_time?: string; arrival_time?: string; pickup_type?: string; drop_off_type?: string }

/**
 * CIV-1052: for each stop, the periods each route visits it in, per day type (shared/stopRoutePeriods.ts
 * bits). It only ever over-marks, so a clear bit is proof of no visit a rider can board. A visit the feed marks
 * no pickup (boardsAt) is left out (CIV-5381): TTC's Kennedy Station Drop-off Platform listed 11 routes that only
 * set riders down there as "Irregular". An untimed stop time counts over its trip's whole span; a frequencies.txt template counts over
 * its windows plus the trip's run time; a visit also counts at its parent station.
 */
export function buildStopRoutePeriodBits(args: {
  trips: readonly TripRow[];
  stopTimesByTripId: ReadonlyMap<string, readonly StopTimeRow[]>;
  serviceIdToDayTypes: ReadonlyMap<string, ReadonlySet<DayType>>;
  childToParent: ReadonlyMap<string, string>;
  frequencyRowsByTripId: ReadonlyMap<string, readonly FrequencyWindow[]>;
  firstDepartureByTripId: ReadonlyMap<string, number>;
  lastDepartureByTripId: ReadonlyMap<string, number>;
  /** CIV-7449: filled with the periods a bus leaves each stop in, by stop and route; a trip that ends there is never in it (leavingHoursByStop.ts). */
  leavingBits?: Map<string, Map<string, number>>;
  /**
   * CIV-7449: filled with the periods a bus may leave each stop in that the hours can't or don't count (LEFT_OUT): a time the feed leaves blank there or at every later stop, and
   * the later times of a frequencies.txt row read as one trip (isSingleTripFrequencyWindow).
   */
  uncountedBits?: Map<string, Map<string, number>>;
}): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  const mark = (stopId: string, routeId: string, bits: number, into: Map<string, Map<string, number>> = out) => {
    if (bits === 0 && into === out) return;
    let byRoute = into.get(stopId);
    if (!byRoute) { byRoute = new Map(); into.set(stopId, byRoute); }
    byRoute.set(routeId, (byRoute.get(routeId) ?? 0) | bits);
  };
  const ridesOn = makeRidesOn(args.stopTimesByTripId, args.childToParent);
  // The timetable lists only stops with a time, so a trip whose later stops are all blank looks as if it ends here (WestCAT Lynx at 791638).
  const timeOf = (st: StopTimeRow) => t2m(st.departure_time || st.arrival_time || '');
  const ridesOnTimed = makeRidesOn({ get: (id: string) => args.stopTimesByTripId.get(id)?.filter(st => timeOf(st) !== null) }, args.childToParent);
  for (const trip of args.trips) {
    const days = args.serviceIdToDayTypes.get(trip.service_id);
    const stops = args.stopTimesByTripId.get(trip.trip_id);
    if (!days?.size || !stops?.length) continue;
    const first = args.firstDepartureByTripId.get(trip.trip_id);
    const last = args.lastDepartureByTripId.get(trip.trip_id);
    const windows = (args.frequencyRowsByTripId.get(trip.trip_id) ?? []).filter(w => w.end > w.start);
    const template = windows.length > 0 && first !== undefined && last !== undefined
      ? { start: Math.min(...windows.map(w => w.start)), end: Math.max(...windows.map(w => w.end)) + (last - first) }
      : null;
    const once = template && args.uncountedBits ? timesReadAsOneTrip(windows, last! - first!) : [];
    for (const st of stops) {
      if (args.leavingBits) for (const id of [st.stop_id, args.childToParent.get(st.stop_id)]) if (id) mark(id, trip.route_id, 0, args.leavingBits);
      if (!boardsAt(st)) continue;
      const mins = template ? null : t2m(st.departure_time || st.arrival_time || '');
      const span = template ?? (mins !== null ? { start: mins, end: mins } : first !== undefined && last !== undefined ? { start: first, end: last } : null);
      if (!span) continue;
      let bits = 0;
      for (const day of days) bits |= stopRoutePeriodBitsForSpan(day, span.start, span.end);
      mark(st.stop_id, trip.route_id, bits);
      const parentId = args.childToParent.get(st.stop_id);
      if (parentId) mark(parentId, trip.route_id, bits);
      // A bus going on only to another bay of the same station leaves neither the bay nor the station (OC Transpo 41 at Billings Bridge).
      if (args.leavingBits && (st.stop_sequence === undefined || ridesOn(trip.trip_id, st.stop_sequence, parentId || st.stop_id))) {
        const at = timeOf(st);
        let uncounted = at === null || (args.uncountedBits && st.stop_sequence !== undefined && !ridesOnTimed(trip.trip_id, st.stop_sequence, parentId || st.stop_id)) ? bits : 0;
        if (at !== null) for (const start of once) for (const day of days) uncounted |= stopRoutePeriodBitsForSpan(day, start + at - first!, start + at - first!);
        for (const stopId of parentId ? [st.stop_id, parentId] : [st.stop_id]) {
          mark(stopId, trip.route_id, bits, args.leavingBits);
          if (args.uncountedBits && uncounted) mark(stopId, trip.route_id, uncounted, args.uncountedBits);
        }
      }
    }
  }
  return out;
}
