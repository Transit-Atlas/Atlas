/**
 * CIV-5473 (Ryan, 2026-12-15, on the Live card's sparkline: "The sparkline could get built as the day goes on using real trips
 * made"): an agency's trips made today, by the hour each set off, from the cloud recorder's saved positions.
 *
 * A trip is made once a vehicle reporting its trip id has moved LIVE_MOVED_M from where it was first seen on it: a vehicle waiting
 * at a terminal already reports its next trip. It counts once, in the hour it set off. A trip already under way when the service
 * day starts is yesterday's. An hour with too few recordings is marked, never drawn as an hour with no trips.
 *
 * The recorder works out each hour once, when it packs it, and saves it small (hourTripsKey): a TTC day is 300 MB of positions,
 * too much to read for one card. The reader takes the saved hours, and works out only the current hour and the newest few
 * with no saved file from their single snapshots.
 */
import { metresBetween } from './geoDistance.js';
import { HOUR_SEC } from './liveArchivePack.js';
import type { LiveSnapshotV2 } from './liveContract.js';
import { liveSlotKey, slotsBack } from './liveSlots.js';
import { parseSnapshot, type LiveStore } from './liveSource.js';
import { throughSlotFiles, type SeenSlot } from './liveSlotFiles.js';
import { hourTripsKey } from './liveTripsKeys.js';
import { serviceDayStartEpoch } from './liveVehicleDelay.js';
import { SPARKLINE_HOURS } from './rules/periods.js';
import { LIVE_MOVED_M, LIVE_TRIPS_TODAY_MIN_HOUR_SHARE, LIVE_TRIPS_TODAY_READ_HOURS, LIVE_TRIPS_TODAY_SAMPLE_SEC } from './rules/live.js';

type Place = readonly [lat: number, lon: number];
/** One trip within one hour: its route, where it was first seen and when it had moved (null: not yet). */
export interface HourTrip { r: string; from: Place; seenAt: number; leftAt: number | null }
/** One clock hour's trips, and the share of its sampled times the recorder has. */
export interface HourTrips { trips: ReadonlyMap<string, HourTrip>; recorded: number }

const moved = (a: Place, b: Place) => metresBetween({ lat: a[0], lon: a[1] }, { lat: b[0], lon: b[1] }) >= LIVE_MOVED_M;

function addSnapshot(trips: Map<string, HourTrip>, s: LiveSnapshotV2): void {
  for (const v of s.records) {
    if (!v.tripId) continue;
    const at: Place = [v.lat, v.lon];
    const t = trips.get(v.tripId);
    if (!t) trips.set(v.tripId, { r: v.r, from: at, seenAt: s.capturedAt, leftAt: null });
    else if (t.leftAt == null && moved(t.from, at)) t.leftAt = s.capturedAt;
  }
}

export interface TripsTodayBody {
  agency: string;
  /** Trips made, by route id and then by the clock hour they set off. */
  byRoute: Record<string, Record<number, number>>;
  /** Clock hours reached so far with too few recordings to count. */
  notRecorded: number[];
  /** The newest recording counted (unix seconds), null with none. */
  upTo: number | null;
}

/** Counts the day's trips from its hours in order; `before` is the hour before the day, whose moving trips are yesterday's. */
export function tripsToday(agency: string, before: HourTrips | null, hours: readonly { hour: number; data: HourTrips }[], upTo: number | null): TripsTodayBody {
  const byRoute: TripsTodayBody['byRoute'] = {};
  const done = new Set<string>();
  const waiting = new Map<string, Place>();
  for (const [id, t] of before?.trips ?? []) { if (t.leftAt != null) done.add(id); else waiting.set(id, t.from); }
  const notRecorded: number[] = [];
  for (const { hour, data } of hours) {
    if (data.recorded < LIVE_TRIPS_TODAY_MIN_HOUR_SHARE) notRecorded.push(hour);
    for (const [id, t] of data.trips) {
      if (done.has(id)) continue;
      const from = waiting.get(id);
      if (t.leftAt == null && !(from && moved(from, t.from))) { if (!from) waiting.set(id, t.from); continue; }
      done.add(id);
      const route = (byRoute[t.r] ??= {});
      route[hour] = (route[hour] ?? 0) + 1;
    }
  }
  return { agency, byRoute, notRecorded, upTo };
}

/** The slots of an hour the count reads, up to `toSec`, oldest first: one every LIVE_TRIPS_TODAY_SAMPLE_SEC at the agency's pace. */
export function sampledSlots(startSec: number, paceSec: number, toSec = startSec + HOUR_SEC): number[] {
  const step = Math.max(1, Math.round(LIVE_TRIPS_TODAY_SAMPLE_SEC / paceSec)) * paceSec;
  return slotsBack(Math.min(toSec, startSec + HOUR_SEC - 1), startSec, step).reverse();
}

export { hourTripsKey };

type SavedHour = { recorded: number; last: number | null; trips: Array<[id: string, r: string, lat: number, lon: number, seenAt: number, leftAt: number | null]> };
interface ReadHour extends HourTrips { last: number | null }

/** `seen` (CIV-7607): every slot recorded in the hour and its stored size, which a folder listing gave while each agency had its own files. */
export const hourTripsJson = (h: ReadHour, seen?: readonly SeenSlot[]): string => JSON.stringify({
  ...(seen ? { seen } : {}),
  recorded: h.recorded, last: h.last, trips: [...h.trips].map(([id, t]) => [id, t.r, t.from[0], t.from[1], t.seenAt, t.leftAt]),
} satisfies SavedHour & { seen?: readonly SeenSlot[] });

function savedHour(text: string): ReadHour {
  const s = JSON.parse(text) as SavedHour;
  return { recorded: s.recorded, last: s.last, trips: new Map(s.trips.map(([id, r, lat, lon, seenAt, leftAt]) => [id, { r, from: [lat, lon], seenAt, leftAt }])) };
}

/** An hour worked out from its single snapshots, one at a time (a TTC snapshot is large). */
export async function countHour(slug: string, startSec: number, paceSec: number, body: (key: string) => Promise<Uint8Array | string | null>, toSec?: number): Promise<ReadHour> {
  const slots = sampledSlots(startSec, paceSec, toSec);
  const trips = new Map<string, HourTrip>();
  let read = 0, last: number | null = null;
  for (const slot of slots) {
    try {
      const b = await body(liveSlotKey(slug, slot));
      const snap = b == null ? null : await parseSnapshot(b);
      if (!snap) continue;
      addSnapshot(trips, snap);
      read++;
      last = snap.capturedAt;
    } catch { /* an unreadable snapshot counts as missing */ }
  }
  return { trips, recorded: slots.length ? read / slots.length : 0, last };
}

/** Saved hours already read, kept for as long as the process or Worker isolate lives: they never change. */
export interface HourMemo { get(key: string): ReadHour | undefined; set(key: string, hour: ReadHour): void }

async function readSaved(store: LiveStore, slug: string, startSec: number, memo: HourMemo): Promise<ReadHour | null> {
  const key = hourTripsKey(slug, startSec);
  const kept = memo.get(key);
  if (kept) return kept;
  try {
    const body = await store(key);
    if (body == null) return null;
    const hour = savedHour(typeof body === 'string' ? body : new TextDecoder().decode(body));
    memo.set(key, hour);
    return hour;
  } catch { return null; }
}

/** The agency's trips made since its service day began (the chart's first hour), read as of `nowSec`. */
export async function readTripsToday(store: LiveStore, slug: string, nowSec: number, timeZone: string, paceSec: number, memo: HourMemo): Promise<TripsTodayBody> {
  const snapshots = throughSlotFiles(store);
  const first = SPARKLINE_HOURS[0] * HOUR_SEC;
  let day = serviceDayStartEpoch(nowSec, timeZone) + first;
  if (day > nowSec) day = serviceDayStartEpoch(nowSec - first - 1, timeZone) + first;
  const starts: number[] = [];
  for (let t = day; t <= nowSec; t += HOUR_SEC) starts.push(t);
  const read: (ReadHour | null)[] = await Promise.all([day - HOUR_SEC, ...starts].map(t => (t + HOUR_SEC <= nowSec ? readSaved(store, slug, t, memo) : null)));
  // Newest first: the current hour, then the newest few with no saved file yet (the recorder saves one a few minutes after it ends).
  let left = LIVE_TRIPS_TODAY_READ_HOURS;
  for (let i = read.length - 1; i >= 0 && left > 0; i--) {
    if (read[i]) continue;
    read[i] = await countHour(slug, day + (i - 1) * HOUR_SEC, paceSec, snapshots, nowSec);
    left--;
  }
  const none: ReadHour = { trips: new Map(), recorded: 0, last: null };
  const hours = read.slice(1).map((data, i) => ({ hour: SPARKLINE_HOURS[i % SPARKLINE_HOURS.length], data: data ?? none }));
  return tripsToday(slug, read[0], hours, hours.reduce<number | null>((m, h) => (h.data.last == null ? m : Math.max(m ?? 0, h.data.last)), null));
}
