/**
 * CIV-3558 (#2042, #2043; Ryan, 2026-11-30, picked "1"): leave out the stop times at any stop placed at 0,0
 * (NO_LOCATION_COORD), for every agency. Such a stop can't be drawn or ridden to: Brownsville Metro's scheduling
 * placeholders "buffer (not a stop)" and "Out of service" became a hub at 0,0, a route's destination, and the window
 * start and end times that ran its template trips backwards.
 *
 * Those times also stretched each frequency template over its whole window, so Atlas counted one trip per window
 * (isSingleTripFrequencyWindow). Without them a literal frequencies.txt reading roughly doubles Brownsville's trips,
 * which nobody asked for (manager, 2026-12-01, option 1): a window that read as one trip with the left-out times keeps
 * reading as one, by writing its headway as the window's own length.
 *
 * #2140 (CIV-3922): a window's start is when the template's first stop time departs. With the 0,0 time gone, the first
 * stop time left is later (Brownsville Route 2: 19:00 at the buffer, 19:03 at Washington & 9th), and every generated
 * trip ran that much early ("every 30 min until 8:17 PM" for a bus that reaches TL-501 at 8:20). So the window moves
 * with it: start and end later by the same amount, each stop keeping the time the feed gives it. Both readings use the
 * agency's own hand-checked stop time fixes (CIV-3544, applied first in processGtfs, CIV-4521): Brownsville's TL-5509 lists
 * 00:40 for 12:40, and read unfixed its 12:30 window never looked like one trip, so it ran as four extra buses.
 */
import { NO_LOCATION_COORD } from '../shared/rules/limits.js';
import { stopPlace } from '../shared/stopPlace.js';
import { readStopTimes } from './stopTimesView.js';
import { isSingleTripFrequencyWindow, parseFrequencyWindow, t2m } from './transit-utils.js';
import type { GtfsData } from '../types/gtfs';

/** Whether a stop sits at NO_LOCATION_COORD. A stop with blank coordinates (a station's child read from its parent) is not. */
export function isNoLocationStop(stop: { stop_lat?: string | number | null; stop_lon?: string | number | null }): boolean {
  if (stop.stop_lat == null || stop.stop_lon == null || String(stop.stop_lat).trim() === '' || String(stop.stop_lon).trim() === '') return false;
  return Number(stop.stop_lat) === NO_LOCATION_COORD.lat && Number(stop.stop_lon) === NO_LOCATION_COORD.lon;
}

/**
 * CIV-7785: GTFS lets a boarding area or generic node have no location, and a trip can name it. Such a stop takes its parent's
 * (parent_station, required for both), so every reader has a real place for it; only stops a trip names are changed. One with
 * no placed parent stays as it is, and the map leaves it out (stopTileFeatures.ts).
 */
export function placeStopsAtParent<G extends Pick<GtfsData, 'stops' | 'stopTimes'>>(gtfs: G): { gtfs: G; placed: string[] } {
  const placeOf = (s: GtfsData['stops'][number] | undefined) => stopPlace(s && { lat: s.stop_lat, lon: s.stop_lon });
  const without = new Set((gtfs.stops ?? []).filter(s => !placeOf(s)).map(s => s.stop_id));
  if (!without.size) return { gtfs, placed: [] };
  const named = new Set<string>();
  for (const st of readStopTimes(gtfs)) if (without.has(st.stop_id)) named.add(st.stop_id);
  if (!named.size) return { gtfs, placed: [] };
  const byId = new Map(gtfs.stops.map(s => [s.stop_id, s]));
  const placed: string[] = [];
  const stops = gtfs.stops.map(s => {
    // A boarding area's parent is a platform, which always has a location.
    const parent = named.has(s.stop_id) ? byId.get(s.parent_station?.trim() ?? '') : undefined;
    if (!parent || !placeOf(parent) || isNoLocationStop(parent)) return s;
    placed.push(s.stop_id);
    return { ...s, stop_lat: parent.stop_lat, stop_lon: parent.stop_lon };
  });
  return { gtfs: placed.length ? { ...gtfs, stops } : gtfs, placed };
}

type Feed = Pick<GtfsData, 'stops' | 'stopTimes'> & Partial<Pick<GtfsData, 'frequencies'>>;

/**
 * The feed without the stop times at stops placed at 0,0, the stops they were at, and the frequency rows kept at one trip
 * because the left-out times had made them one.
 */
export function dropNoLocationStopTimes<G extends Feed>(gtfs: G): { gtfs: G; stopIds: string[]; dropped: number; oneTripWindows: number; movedWindows: number } {
  const ids = new Set((gtfs.stops ?? []).filter(isNoLocationStop).map(s => s.stop_id));
  const none = { gtfs, stopIds: [], dropped: 0, oneTripWindows: 0, movedWindows: 0 };
  if (ids.size === 0) return none;
  const stopTimes = gtfs.stopTimes.filter(st => !ids.has(st.stop_id));
  const dropped = gtfs.stopTimes.length - stopTimes.length;
  if (dropped === 0) return none;
  // The windows are read on the agency's fixed times: processGtfs applies its stop time fixes first (CIV-4521).
  const { frequencies, oneTripWindows, movedWindows } = keepOneTripWindows(gtfs, stopTimes, ids);
  return { gtfs: { ...gtfs, stopTimes, ...(frequencies ? { frequencies } : {}) }, stopIds: [...ids], dropped, oneTripWindows, movedWindows };
}

/** GTFS time for minutes after midnight (hours may pass 24). */
function gtfsTime(min: number): string {
  const sec = Math.round(min * 60);
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map(n => String(n).padStart(2, '0')).join(':');
}

/**
 * Frequency rows of trips that lost stop times: rewritten where the trip's span with those times made the row one trip,
 * and moved later where they held the trip's first time (#2140).
 */
function keepOneTripWindows(gtfs: Feed, kept: Feed['stopTimes'], ids: ReadonlySet<string>): { frequencies?: GtfsData['frequencies']; oneTripWindows: number; movedWindows: number } {
  if (!gtfs.frequencies?.length) return { oneTripWindows: 0, movedWindows: 0 };
  const touched = new Set(gtfs.stopTimes.filter(st => ids.has(st.stop_id)).map(st => st.trip_id));
  const span = (rows: Feed['stopTimes'], tripIds: ReadonlySet<string>) => {
    const bounds = new Map<string, [number, number]>();
    for (const st of rows) {
      if (!tripIds.has(st.trip_id)) continue;
      const m = t2m(st.departure_time || st.arrival_time || '');
      if (m == null) continue;
      const b = bounds.get(st.trip_id);
      bounds.set(st.trip_id, b ? [Math.min(b[0], m), Math.max(b[1], m)] : [m, m]);
    }
    return bounds;
  };
  const boundsBefore = span(gtfs.stopTimes, touched), boundsAfter = span(kept, touched);
  const length = (b: Map<string, [number, number]>) => new Map([...b].map(([id, [a, z]]) => [id, z - a]));
  const before = length(boundsBefore), after = length(boundsAfter);
  // How much later the trip's first stop time is without the left-out ones: the expansion times every stop from it.
  const lead = (tripId: string) => {
    const a = boundsBefore.get(tripId)?.[0], b = boundsAfter.get(tripId)?.[0];
    return a != null && b != null ? b - a : 0;
  };
  const rowsPerTrip = new Map<string, number>();
  for (const f of gtfs.frequencies) rowsPerTrip.set(f.trip_id, (rowsPerTrip.get(f.trip_id) ?? 0) + 1);
  const oneTrip = (f: NonNullable<GtfsData['frequencies']>[number], tripSpan: number | undefined) => {
    const w = parseFrequencyWindow(f);
    if (!w || w.end <= w.start) return false;
    return isSingleTripFrequencyWindow(w.end - w.start, Math.ceil((w.end - w.start) / w.headwayMinutes), tripSpan, rowsPerTrip.get(f.trip_id));
  };
  let oneTripWindows = 0, movedWindows = 0;
  const frequencies = gtfs.frequencies.map(f => {
    if (!touched.has(f.trip_id)) return f;
    const w = parseFrequencyWindow(f);
    if (!w) return f;
    let row = f;
    if (oneTrip(f, before.get(f.trip_id)) && !oneTrip(f, after.get(f.trip_id))) {
      oneTripWindows++;
      row = { ...row, headway_secs: String(Math.round((w.end - w.start) * 60)) };
    }
    const shift = lead(f.trip_id);
    if (shift !== 0) {
      movedWindows++;
      row = { ...row, start_time: gtfsTime(w.start + shift), end_time: gtfsTime(w.end + shift) };
    }
    return row;
  });
  return oneTripWindows || movedWindows ? { frequencies, oneTripWindows, movedWindows } : { oneTripWindows: 0, movedWindows: 0 };
}
