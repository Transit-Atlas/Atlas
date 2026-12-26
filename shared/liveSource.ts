/**
 * CIV-2073: the one reader of the cloud recorder's v2 snapshots, for every Live reader (main and Studio Live through
 * local-api/live-vehicles.ts, the card's history through /api/live-recent, route_now locally and on the hosted MCP).
 * It works out keys from the clock (shared/liveSlots.ts), never LIST, and reads through whatever store it is given: the
 * Worker's R2 binding, the read-only S3 token, or a folder in tests.
 */
import { LIVE_SNAPSHOT_V2_SCHEMA_VERSION, type LiveSnapshotV2 } from './liveContract.js';
import { throughSlotFiles } from './liveSlotFiles.js';
import { liveSlotKey, slotsBack } from './liveSlots.js';

/** A snapshot's stored bytes by key, or null when there is none. */
export type LiveStore = (key: string) => Promise<Uint8Array | string | null>;

/** How many paces back `latest` looks before saying there is no snapshot (a slot can be missing when a poll failed). */
export const LATEST_STEPS_BACK = 4;

const isGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

/**
 * A stored snapshot's JSON, whichever way it arrives: raw gzip bytes (S3 GetObject, the Worker binding) or already
 * decompressed (a fetch through the bucket's custom domain undoes Content-Encoding: gzip by itself).
 */
export async function parseSnapshot(body: Uint8Array | string): Promise<LiveSnapshotV2 | null> {
  let text: string;
  if (typeof body === 'string') text = body;
  else if (isGzip(body)) {
    const stream = new Blob([new Uint8Array(body)]).stream().pipeThrough(new DecompressionStream('gzip'));
    text = await new Response(stream).text();
  } else text = new TextDecoder().decode(body);
  const snap = JSON.parse(text) as LiveSnapshotV2;
  return snap?.schemaVersion === LIVE_SNAPSHOT_V2_SCHEMA_VERSION ? snap : null;
}

async function read(store: LiveStore, key: string): Promise<LiveSnapshotV2 | null> {
  try {
    const body = await throughSlotFiles(store)(key);
    return body == null ? null : await parseSnapshot(body);
  } catch {
    return null;
  }
}

/** The newest snapshot at or before `nowSec`, stepping back one pace at a time up to LATEST_STEPS_BACK; null with none. */
export async function latestSnapshot(store: LiveStore, slug: string, nowSec: number, paceSec: number): Promise<LiveSnapshotV2 | null> {
  for (const slot of slotsBack(nowSec, nowSec - LATEST_STEPS_BACK * paceSec, paceSec)) {
    const snap = await read(store, liveSlotKey(slug, slot));
    if (snap) return snap;
  }
  return null;
}

/** route_now's and the card history's shape of a snapshot (shared/liveNow.ts NowSnapshot; not imported, so the Workers
 *  that read this file don't take in the browser-side modules liveNow.ts imports). */
interface PositionsSnapshot { capturedAt: number; vehicles: { id: string; r: string; tripId: string; d: number | null; lat: number; lon: number; t: number | null }[] }

/**
 * CIV-5193: snapshots already read, by key, kept across calls in one process or Worker isolate (a stored snapshot never
 * changes). route_now read and parsed all 60 of the half hour's network-wide snapshots on every call. Holds at most `max`, the
 * oldest read dropped first. CIV-6239: it keeps only what the half hour's readers use (PositionsSnapshot), and each vehicle,
 * route and trip name once (`name`) though it is in every snapshot: the TTC's half hour took about 128 MB, all a Worker has.
 */
export interface SnapshotMemo { get(key: string): PositionsSnapshot | undefined; set(key: string, snap: PositionsSnapshot): void; name(text: string): string }
export function snapshotMemo(max: number): SnapshotMemo {
  const kept = new Map<string, PositionsSnapshot>();
  let names = new Map<string, string>();
  return {
    get: key => kept.get(key),
    set(key, snap) {
      kept.set(key, snap);
      while (kept.size > max) kept.delete(kept.keys().next().value!);
    },
    name(text) {
      const known = names.get(text);
      if (known != null) return known;
      // A day's finished trips would pile up in a long-lived isolate: start again now and then (only the sharing is lost).
      if (names.size >= NAMES_KEPT) names = new Map();
      names.set(text, text);
      return text;
    },
  };
}
/** Vehicle, route and trip names shared at once: several times the TTC's busiest half hour. */
const NAMES_KEPT = 20_000;

/** A v2 snapshot as route_now and the card's history read positions (the v1 shape). */
function asNowSnapshot(snap: LiveSnapshotV2, name: (text: string) => string = x => x): PositionsSnapshot {
  const share = <T>(x: T): T => (typeof x === 'string' ? name(x) as T : x);
  return { capturedAt: snap.capturedAt, vehicles: snap.records.map(r => ({ id: share(r.id), r: share(r.r), tripId: share(r.tripId), d: r.d, lat: r.lat, lon: r.lon, t: r.t })) };
}

/** CIV-6239: how many snapshots are opened together: each is the whole network with every field, before it is cut down. */
const READ_TOGETHER = 6;

/** Every snapshot's positions from `fromSec` to `toSec`, oldest first, read slot by slot (missing slots are skipped). */
export async function snapshotsBetween(store: LiveStore, slug: string, fromSec: number, toSec: number, paceSec: number, memo?: SnapshotMemo): Promise<PositionsSnapshot[]> {
  const slots = slotsBack(toSec, fromSec, paceSec);
  const snaps: PositionsSnapshot[] = [];
  let next = 0;
  const readOn = async () => {
    while (next < slots.length) {
      const key = liveSlotKey(slug, slots[next++]);
      const kept = memo?.get(key);
      if (kept) { snaps.push(kept); continue; }
      const full = await read(store, key);
      // A missing slot isn't kept: the recorder may still write it.
      if (!full) continue;
      const snap = asNowSnapshot(full, memo?.name);
      memo?.set(key, snap);
      snaps.push(snap);
    }
  };
  await Promise.all(Array.from({ length: READ_TOGETHER }, readOn));
  return snaps.sort((a, b) => a.capturedAt - b.capturedAt);
}
