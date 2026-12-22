import type { GtfsData } from '../../types/gtfs.js';
import { cleanHeadsign, isCodeDestination } from '../../shared/cleanHeadsign.js';
import { readStopTimes } from '../stopTimesView';

/**
 * CIV-5143 (#1528, Ryan 2026-12-11: "1 and next?"): for an agency whose feed has no headsigns and whose stops are named by
 * code (Bangor: last stops "A - 300", "000 Transit Center"), the agency's `headsignFromLongName` names each direction from
 * what the feed does have. Runs after the headsigns are filled from last stops (synthesizeTripHeadsigns):
 *
 * - a headsign that reads as a code ("300") takes the place in the route's full name ("Route A - Capehart" -> "Capehart"):
 *   the part after a dash that isn't the route's own name. A route whose full name holds no such place keeps the code;
 * - a loop (a code headsign most of whose trips end where they start) reads no destination: its headsign becomes the
 *   route's full name, which the card treats as no destination (Bangor O "BBOE": "O - 170" back to "O - 170");
 * - a headsign led by a stop number ("000 Transit Center") drops the number.
 *
 * Opt-in per agency: elsewhere a route's full name is often a corridor, not an end ("King St", "Crosstown").
 */
export function headsignsFromLongName(gtfs: GtfsData): { gtfs: GtfsData; renamed: number; loops: number; numbersDropped: number } {
  const routeById = new Map((gtfs.routes ?? []).map(r => [r.route_id, r]));
  const ends = new Map<string, { first: { seq: number; stop: string }; last: { seq: number; stop: string } }>();
  for (const st of readStopTimes(gtfs)) {
    const seq = parseInt(st.stop_sequence);
    if (Number.isNaN(seq)) continue;
    const e = ends.get(st.trip_id);
    if (!e) { ends.set(st.trip_id, { first: { seq, stop: st.stop_id }, last: { seq, stop: st.stop_id } }); continue; }
    if (seq < e.first.seq) e.first = { seq, stop: st.stop_id };
    if (seq > e.last.seq) e.last = { seq, stop: st.stop_id };
  }
  const isLoop = (tripId: string) => { const e = ends.get(tripId); return !!e && e.first.stop === e.last.stop; };
  // A code headsign most of whose trips are loops is a loop for all of them (Bangor O: 21 loops, 2 trips out from the hub).
  const loopVotes = new Map<string, number>();
  const readOf = (trip: GtfsData['trips'][number]) => {
    const route = routeById.get(trip.route_id);
    return cleanHeadsign(trip.trip_headsign?.trim() ?? '', route?.route_short_name ?? null, route?.route_long_name?.trim() || null);
  };
  for (const trip of gtfs.trips ?? []) {
    if (!trip.trip_headsign?.trim() || !isCodeDestination(readOf(trip))) continue;
    const k = `${trip.route_id}|${readOf(trip).toLowerCase()}`;
    loopVotes.set(k, (loopVotes.get(k) ?? 0) + (isLoop(trip.trip_id) ? 1 : -1));
  }
  let renamed = 0, loops = 0, numbersDropped = 0;
  const trips = (gtfs.trips ?? []).map(trip => {
    const route = routeById.get(trip.route_id);
    const headsign = trip.trip_headsign?.trim() ?? '';
    if (!route || !headsign) return trip;
    const shortName = route.route_short_name ?? null, longName = route.route_long_name?.trim() ?? '';
    const read = readOf(trip);
    if (isCodeDestination(read)) {
      if ((loopVotes.get(`${trip.route_id}|${read.toLowerCase()}`) ?? 0) > 0 && longName) {
        loops++;
        return { ...trip, trip_headsign: longName, feed_headsign: trip.feed_headsign ?? trip.trip_headsign };
      }
      const place = longNamePlace(longName, shortName);
      if (!place) return trip;
      renamed++;
      return { ...trip, trip_headsign: place, feed_headsign: trip.feed_headsign ?? trip.trip_headsign };
    }
    const unnumbered = headsign.replace(/^\d+\s+(?=\p{L})/u, '');
    if (unnumbered === headsign) return trip;
    numbersDropped++;
    return { ...trip, trip_headsign: unnumbered, feed_headsign: trip.feed_headsign ?? trip.trip_headsign };
  });
  return { gtfs: { ...gtfs, trips }, renamed, loops, numbersDropped };
}

/** The place in a route's full name: "Route A - Capehart" -> "Capehart"; null when no part names anything but the route. */
export function longNamePlace(longName: string, shortName: string | null): string | null {
  const own = (part: string) => {
    const p = part.trim().toLowerCase();
    const s = (shortName ?? '').trim().toLowerCase();
    return p === '' || (s !== '' && (p === s || p === `route ${s}` || p === `line ${s}`));
  };
  const places = longName.split(/\s+[-–—]\s+/).filter(part => !own(part) && /\p{L}/u.test(part) && !isCodeDestination(part));
  return places.length === 1 ? places[0].trim() : null;
}
