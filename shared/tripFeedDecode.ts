/**
 * A trip update feed decoded to only what Live's join reads (shared/liveJoin.ts), for the cloud recorder. The general decoder
 * (gtfs-realtime-bindings) makes a message object of every field of every stop of every trip, then copies them all into plain objects;
 * the recorder does that every 30 seconds for each agency and paid for the computing time. This reads the bytes once and steps over the rest.
 *
 * What it gives is the same as the general decoder's plain objects for these fields: the header's timestamp; each trip update's trip id,
 * route id, vehicle id and delay; and each of its stops' stop id with the time and delay of its arrival and departure. A trip
 * update `keep` turns down is left out, its stops never read.
 *
 * Anything out of the ordinary in what it reads (a required field missing, a group, a field of another kind than the format says, a field cut short) gives null, and the
 * caller uses the general decoder. What it steps over is not checked: a feed broken only there (a stop of a trip left out, an alert) is read, where
 * the general decoder turns the whole feed down and the recording goes without its trips.
 */
export interface DecodedStopEvent { delay?: number; time?: number }
export interface DecodedStop { stopId?: string; arrival?: DecodedStopEvent; departure?: DecodedStopEvent }
export interface DecodedTripUpdate { trip: { tripId?: string; routeId?: string }; vehicle?: { id?: string }; delay?: number; stopTimeUpdate?: DecodedStop[] }
export interface DecodedTripFeed { header: { timestamp?: number }; entity: Array<{ tripUpdate: DecodedTripUpdate }> }

/** Thrown inside the decoder only: the feed needs the general one. */
class Unusual extends Error {}

const VARINT = 0, FIXED64 = 1, BYTES = 2, FIXED32 = 5;
/** As the general decoder reads text: a byte-order mark at the start stays, so an id still equals the one in the positions feed. */
const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });

export function decodeTripFeed(buf: Uint8Array, keep: (routeId: string) => boolean): DecodedTripFeed | null {
  let pos = 0;

  /** An unsigned varint of up to 32 bits: tags and lengths. */
  const uint = (): number => {
    let b = buf[pos++], v = b & 127;
    for (let shift = 7; b > 127; shift += 7) {
      if (shift > 28 || pos >= buf.length) throw new Unusual();
      b = buf[pos++];
      v += (b & 127) * 2 ** shift;
    }
    return v;
  };
  /** A signed varint: up to 10 bytes, a negative one always 10. */
  const int = (): number => {
    let low = 0, high = 0;
    for (let i = 0; i < 10; i++) {
      if (pos >= buf.length) throw new Unusual();
      const b = buf[pos++];
      if (i < 4) low += (b & 127) * 2 ** (7 * i);
      else if (i === 4) { low += (b & 15) * 2 ** 28; high = (b & 127) >> 4; }
      else high += (b & 127) * 2 ** (7 * i - 32);
      if (b < 128) {
        high = high % 2 ** 32;
        return high >= 2 ** 31 ? -((2 ** 32 - 1 - high) * 2 ** 32 + (2 ** 32 - low)) : high * 2 ** 32 + low;
      }
    }
    throw new Unusual();
  };
  const unsigned = (): number => { const n = int(); if (n < 0) throw new Unusual(); return n; };
  /** The end of the length-delimited field at `pos`, which must lie inside `end`. */
  const until = (end: number): number => {
    const to = uint() + pos;
    if (to > end) throw new Unusual();
    return to;
  };
  const text = (end: number): string => {
    const from = pos, to = until(end), start = pos;
    if (to - from > 64) { pos = to; return utf8.decode(buf.subarray(start, to)); }
    let s = '';
    for (let i = start; i < to; i++) {
      if (buf[i] > 127) { pos = to; return utf8.decode(buf.subarray(start, to)); }
      s += String.fromCharCode(buf[i]);
    }
    pos = to;
    return s;
  };
  const skip = (tag: number, end: number): void => {
    const kind = tag & 7;
    if (tag < 8) throw new Unusual();
    if (kind === VARINT) { let n = 1; while (buf[pos++] > 127) if (++n > 10) throw new Unusual(); }
    else if (kind === BYTES) pos = until(end);
    else if (kind === FIXED64) pos += 8;
    else if (kind === FIXED32) pos += 4;
    else throw new Unusual();
    if (pos > end) throw new Unusual();
  };
  /** Each field of a message ending at `end`; `field` reads one it wants and says so. */
  const message = (end: number, field: (tag: number, end: number) => boolean): void => {
    while (pos < end) { const tag = uint(); if (!field(tag, end)) skip(tag, end); }
    if (pos !== end) throw new Unusual();
  };

  const event = (into: DecodedStopEvent | undefined, end: number): DecodedStopEvent => {
    const e = into ?? {};
    const to = until(end);
    while (pos < to) {
      const tag = uint();
      if (tag === 8) e.delay = int() | 0;
      else if (tag === 16) e.time = int();
      else if (tag >> 3 === 1 || tag >> 3 === 2) throw new Unusual();
      else skip(tag, to);
    }
    if (pos !== to) throw new Unusual();
    return e;
  };
  const stop = (end: number): DecodedStop => {
    const s: DecodedStop = {};
    while (pos < end) {
      const tag = uint();
      if (tag === 34) s.stopId = text(end);
      else if (tag === 18) s.arrival = event(s.arrival, end);
      else if (tag === 26) s.departure = event(s.departure, end);
      else if (tag >> 3 === 4 || tag >> 3 === 2 || tag >> 3 === 3) throw new Unusual();
      else skip(tag, end);
    }
    if (pos !== end) throw new Unusual();
    return s;
  };
  const tripUpdate = (end: number): DecodedTripUpdate | null => {
    const u: DecodedTripUpdate = { trip: {} };
    let hasTrip = false;
    const stops: number[] = []; // where each stop starts and ends: read once the route is known to be wanted
    message(end, (tag) => {
      switch (tag >> 3) {
        case 1: if (tag !== 10) throw new Unusual(); hasTrip = true; message(until(end), (t, to) => {
          if (t === 10) u.trip.tripId = text(to); else if (t === 42) u.trip.routeId = text(to); else if (t >> 3 === 1 || t >> 3 === 5) throw new Unusual(); else return false;
          return true;
        }); return true;
        case 2: { if (tag !== 18) throw new Unusual(); const to = until(end); stops.push(pos, to); pos = to; return true; }
        case 3: if (tag !== 26) throw new Unusual(); u.vehicle ??= {}; message(until(end), (t, to) => {
          if (t === 10) u.vehicle!.id = text(to); else if (t >> 3 === 1) throw new Unusual(); else return false;
          return true;
        }); return true;
        case 5: if (tag !== 40) throw new Unusual(); u.delay = int() | 0; return true;
        default: return false;
      }
    });
    if (!hasTrip) throw new Unusual();
    if (!u.trip.tripId || !u.trip.routeId || !keep(u.trip.routeId)) return null;
    if (stops.length) {
      u.stopTimeUpdate = [];
      for (let i = 0; i < stops.length; i += 2) { pos = stops[i]; u.stopTimeUpdate.push(stop(stops[i + 1])); }
      pos = end;
    }
    return u;
  };

  try {
    const feed: DecodedTripFeed = { header: {}, entity: [] };
    let hasVersion = false;
    message(buf.length, (tag, end) => {
      if (tag === 10) message(until(end), (t, to) => {
        if (t === 10) { hasVersion = true; pos = until(to); } else if (t === 24) feed.header.timestamp = unsigned(); else if (t >> 3 === 1 || t >> 3 === 3) throw new Unusual(); else return false;
        return true;
      });
      else if (tag === 18) {
        let hasId = false, updates = 0;
        message(until(end), (t, to) => {
          if (t === 10) { hasId = true; pos = until(to); return true; }
          if (t !== 26) { if (t >> 3 === 1 || t >> 3 === 3) throw new Unusual(); return false; }
          if (++updates > 1) throw new Unusual(); // two halves of one update, to be merged
          const u = tripUpdate(until(to));
          if (u) feed.entity.push({ tripUpdate: u });
          return true;
        });
        if (!hasId) throw new Unusual();
      } else if (tag >> 3 === 1 || tag >> 3 === 2) throw new Unusual();
      else return false;
      return true;
    });
    return hasVersion ? feed : null;
  } catch (e) {
    if (e instanceof Unusual) return null;
    throw e;
  }
}
