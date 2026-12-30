/**
 * CIV-2217: one UTC day of an agency's recorded positions, for the readers that still took the v1 archive
 * (positions/<slug>/<day>/<unix>.json): the weekly Live report and Studio Live (scripts/live/live-fetch-archive.ts), the
 * MCP's reliability and bunching data (mcp/releaseLivePrivate.ts) and the streetcar scripts.
 *
 * An agency on the cloud recorder (RECORDER_SLUGS) is read from its v2 snapshots, slot by slot from the clock
 * (shared/liveSlots.ts, no LIST), as route_now reads them (mcp/liveNowData.ts withV2). The v1 archive is read
 * only for the part of the day before the first v2 snapshot, so a day the recorder started on, and every day before it,
 * still reads in full until v1's files expire (LIVE_RAW_KEPT_DAYS). Any other agency reads v1 as before. Every snapshot comes back
 * in the v1 shape, so the analysis after it is unchanged.
 */
import { DEFAULT_LIVE_ARCHIVE_BUCKET, livePaceSec } from './rules/live.js';
import { RECORDER_SLUGS } from './liveAccess.js';
import { liveSlotKey, slotsBack } from './liveSlots.js';
import { parseSnapshot } from './liveSource.js';
import type { LiveSnapshotV2 } from './liveContract.js';
import { dayHours, HOUR_SEC, hourSlotKeys, livePackKey, unpackFrames } from './liveArchivePack.js';
import { inSlotFiles, throughSlotFiles } from './liveSlotFiles.js';
import { roundTenth } from './liveFormat.js';

/** Where the cloud recorder writes its v2 snapshots (workers/gtfs-rt-archiver/wrangler.recorder.toml binds it). */
export const LIVE_V2_BUCKET = DEFAULT_LIVE_ARCHIVE_BUCKET;

/** A vehicle as the v1 archive stored it (workers/gtfs-rt-archiver VehicleSummary). */
export interface ArchiveVehicle {
  id: string; r: string; tripId: string; d: number | null; lat: number; lon: number;
  spd: number | null; brg: number | null; stopId: string | null; stopSequence: number | null;
  currentStatus: string | number | null; t: number | null;
}
/** A snapshot in the v1 shape: `ts` and `vehicles` as the readers take them. */
export interface ArchiveSnapshot { capturedAt: number; ts: number; vehicles: ArchiveVehicle[] }

/** A feed speed in m/s as the v1 archive keeps it: km/h to one decimal, as the v1 archiver writes it (gtfs-rt-archiver). */
const kmhOf = (ms: number | undefined): number | null => (ms != null ? roundTenth(ms * 3.6) : null);

/**
 * A v2 snapshot in the v1 shape. Records since CIV-4070 carry the feed's speed (m/s, kept here as km/h like v1), stop id
 * and stop sequence when the feed sends them (#2192: these were dropped); older records and feeds without them give null.
 */
export function archiveSnapshotFromV2(s: LiveSnapshotV2): ArchiveSnapshot {
  return {
    capturedAt: s.capturedAt,
    ts: s.capturedAt,
    vehicles: s.records.map(r => ({ id: r.id, r: r.r, tripId: r.tripId, d: r.d, lat: r.lat, lon: r.lon, spd: kmhOf(r.spd), brg: r.brg, stopId: r.stopId ?? null, stopSequence: r.stopSequence ?? null, currentStatus: r.currentStatus, t: r.t })),
  };
}

/** Whether the agency's positions come from the cloud recorder. */
export const onRecorder = (slug: string): boolean => RECORDER_SLUGS.includes(slug);

/** The v2 keys of one UTC day (YYYY-MM-DD), oldest first. */
export function v2DayKeys(slug: string, day: string): string[] {
  const start = Date.parse(`${day}T00:00:00Z`) / 1000;
  return slotsBack(start + 86_399, start, livePaceSec(slug)).reverse().map(slot => liveSlotKey(slug, slot));
}

/** The unix seconds in a key's file name (both layouts end in /<unix>.json). */
export const keySec = (key: string): number => Number(key.match(/(\d+)\.json$/)?.[1] ?? NaN);

/** How a reader reaches the archive. Errors throw (they are retried, then counted as failed); a missing v2 slot is null. */
export interface ArchiveDayStore {
  /** A v2 snapshot's stored bytes (gzip or not), or null when the slot has none. */
  getV2(key: string): Promise<Uint8Array | string | null>;
  /** Every v1 key under a day prefix. */
  listV1(prefix: string): Promise<string[]>;
  /** A v1 snapshot's text. */
  getV1(key: string): Promise<string>;
  /** #1815: an hour's pack (shared/liveArchivePack.ts), or null when there is none; absent, every hour reads its single snapshots. */
  getPack?(key: string): Promise<Uint8Array | null>;
  /**
   * CIV-7824: a finished UTC day from its one compressed file (scripts/live/liveDayFile.ts), or null when it has none. `hour` unpacks
   * one hour's snapshots, and throws when they aren't whole: that hour is then read from its pack.
   */
  getDay?(slug: string, day: string): Promise<{ hour(startSec: number): Promise<Uint8Array[]> } | null>;
  /**
   * CIV-6370: every v2 key under a day folder (live/{slug}/{UTC date}/). With it, an hour with no pack reads only the slots
   * that were recorded: a slot never written was a billed read that found nothing (an hour the recorder caught nothing in,
   * or a day before it started, was up to 120 of them).
   */
  listV2?(prefix: string): Promise<string[]>;
}

export interface ArchiveDayResult<T> {
  /** One per snapshot read, in time order. */
  results: T[];
  /** Snapshots that could not be read after the retries. */
  failed: number;
  /** Snapshots read from each layout. */
  fromV2: number;
  fromV1: number;
  /**
   * CIV-6370: the GETs the day cost, by kind: hour packs read, hours with no pack, packs that could not be read (each
   * then read as single snapshots), single v2 snapshots and v1 snapshots, plus the day-folder listings. Every R2 read is
   * billed, so a run counts them.
   */
  gets: ArchiveDayGets;
}

/** CIV-6370: a day's R2 reads by kind (ArchiveDayResult.gets). */
export interface ArchiveDayGets { dayFiles: number; packs: number; noPack: number; packErrors: number; singles: number; v1: number; lists: number }
export const noArchiveGets = (): ArchiveDayGets => ({ dayFiles: 0, packs: 0, noPack: 0, packErrors: 0, singles: 0, v1: 0, lists: 0 });
/** "12 packs, 0 hours without one, 0 pack errors, 0 single snapshots, 0 v1 snapshots": counts only. */
export const archiveGetsText = (g: ArchiveDayGets): string =>
  `${g.dayFiles + g.packs + g.singles + g.v1} (${g.dayFiles} day files, ${g.packs} hour packs, ${g.noPack} hours without one, ${g.packErrors} pack errors, ${g.singles} single snapshots, ${g.v1} old-layout snapshots), ${g.lists} folder listings`;
export function addArchiveGets(into: ArchiveDayGets, add: ArchiveDayGets): ArchiveDayGets {
  for (const k of Object.keys(into) as (keyof ArchiveDayGets)[]) into[k] += add[k];
  return into;
}

async function retry<R>(tries: number, f: () => Promise<R>): Promise<R> {
  for (let i = 1; ; i++) {
    try { return await f(); } catch (e) { if (i >= tries) throw e; }
  }
}

async function inBatches<A, R>(items: readonly A[], concurrency: number, f: (a: A) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await f(items[i]); }
  }));
  return out;
}

/** The keys among `keys` that exist, by listing each day folder they sit in once; a listing that fails keeps them all. */
async function recordedOnly(listV2: (prefix: string) => Promise<string[]>, keys: string[], tries: number, gets: ArchiveDayGets): Promise<string[]> {
  // CIV-7607: a slot kept in the shared slot files has no key of its own to list.
  const folders = [...new Set(keys.filter(k => !inSlotFiles(keySec(k))).map(k => k.slice(0, k.lastIndexOf('/') + 1)))];
  const there = new Set<string>();
  for (const folder of folders) {
    try { for (const k of await retry(tries, () => listV2(folder))) there.add(k); gets.lists++; }
    catch { return keys; }
  }
  return keys.filter(k => there.has(k) || inSlotFiles(keySec(k)));
}

/**
 * Reads one UTC day of an agency's snapshots and maps each, in time order, through `mapSnapshot` (a snapshot is dropped once
 * mapped, so a whole TTC day never sits in memory). `v1Prefix` is the agency's v1 day prefix (shared/liveAgencyConfig.ts
 * positionsPrefix). Nothing is read from `opts.before` (unix seconds) on, nor from after now: a slot still to come was a billed
 * read that found nothing, up to 1,560 of them an agency a day.
 */
export async function mapArchiveDay<T>(
  slug: string, day: string, v1Prefix: string, store: ArchiveDayStore,
  mapSnapshot: (snap: ArchiveSnapshot) => T, opts: { concurrency?: number; tries?: number; before?: number } = {},
): Promise<ArchiveDayResult<T>> {
  const concurrency = opts.concurrency ?? 12, tries = opts.tries ?? 3;
  const before = Math.min(opts.before ?? Infinity, Math.floor(Date.now() / 1000) + 1);
  const read: { at: number; value: T }[] = [];
  let failed = 0, fromV2 = 0, fromV1 = 0;
  const gets = noArchiveGets();
  let firstV2 = Infinity;
  const take = (snap: LiveSnapshotV2 | null) => {
    if (!snap || snap.capturedAt >= before) return;
    firstV2 = Math.min(firstV2, snap.capturedAt);
    fromV2++;
    read.push({ at: snap.capturedAt, value: mapSnapshot(archiveSnapshotFromV2(snap)) });
  };
  if (onRecorder(slug)) {
    // #1815: an hour with a pack is read from it (one read instead of up to 120); its snapshots are the same stored bytes,
    // read the same way. An hour with no pack, or one that can't be read, reads its single snapshots as before.
    const paceSec = livePaceSec(slug);
    const singles: string[] = [];
    const takeAll = async (bodies: readonly Uint8Array[]) => {
      for (const body of bodies) {
        let snap: LiveSnapshotV2 | null;
        try { snap = await parseSnapshot(body); } catch { failed++; continue; }
        take(snap);
      }
    };
    // CIV-7824: a finished day from its one file, an hour unpacked at a time (a TTC hour is about 76 MB of text). An hour it can't
    // give, and a day with no file, is read as before. A day still under way has none, so it isn't asked for.
    let hours = dayHours(day).filter(hour => hour < before);
    if (store.getDay && dayHours(day)[23] + HOUR_SEC < Date.now() / 1000) {
      const file = await retry(tries, () => store.getDay!(slug, day)).catch(() => null);
      gets.dayFiles++;
      if (file) {
        const left: number[] = [];
        for (const hour of hours) {
          let bodies: Uint8Array[];
          try { bodies = await file.hour(hour); } catch { left.push(hour); continue; }
          await takeAll(bodies);
        }
        hours = left;
      }
    }
    await inBatches(hours, concurrency, async hour => {
      let bodies: Uint8Array[] | null = null;
      if (store.getPack) {
        try {
          const pack = await retry(tries, () => store.getPack!(livePackKey(slug, hour)));
          gets.packs++;
          if (pack) bodies = unpackFrames(pack); else gets.noPack++;
        } catch { bodies = null; gets.packErrors++; }
      }
      if (!bodies) { singles.push(...hourSlotKeys(slug, hour, paceSec).filter(k => keySec(k) < before)); return; }
      await takeAll(bodies);
    });
    // CIV-6370: read only the slots that exist. A slot never written read as null and added nothing, so the day is the same.
    const toRead = store.listV2 && singles.length ? await recordedOnly(store.listV2.bind(store), singles, tries, gets) : singles;
    const getV2 = throughSlotFiles(key => store.getV2(key));
    await inBatches(toRead, concurrency, async key => {
      let snap: LiveSnapshotV2 | null;
      try {
        gets.singles++;
        const body = await retry(tries, () => getV2(key));
        snap = body == null ? null : await parseSnapshot(body);
      } catch { failed++; return; }
      take(snap);
    });
  }
  // v1 only before the first v2 snapshot: the whole day for an agency not on the recorder, or a day before it started.
  // CIV-6370: a day whose first v2 slot was recorded has none before it, so its folder isn't listed (a billed listing a day read).
  const dayStart = Date.parse(`${day}T00:00:00Z`) / 1000;
  const listV1 = async () => { gets.lists++; return store.listV1(v1Prefix); };
  const v1Keys = firstV2 <= dayStart ? [] : (await listV1()).filter(k => keySec(k) < Math.min(firstV2, before)).sort();
  await inBatches(v1Keys, concurrency, async key => {
    let raw: Partial<ArchiveSnapshot>;
    gets.v1++;
    try { raw = JSON.parse(await retry(tries, () => store.getV1(key))) as Partial<ArchiveSnapshot>; } catch { failed++; return; }
    const ts = raw.capturedAt ?? raw.ts ?? keySec(key);
    fromV1++;
    read.push({ at: ts, value: mapSnapshot({ capturedAt: ts, ts, vehicles: raw.vehicles ?? [] }) });
  });
  read.sort((a, b) => a.at - b.at);
  return { results: read.map(r => r.value), failed, fromV2, fromV1, gets };
}

/**
 * Minutes covered per UTC day from key listings of both layouts: the v2 keys, plus the v1 keys before that day's first v2
 * key (as mapArchiveDay reads them). Counted as distinct clock minutes holding a snapshot (CIV-3866), so a once-a-minute
 * day and an every-30-seconds day both read about 1,440 and the health rule (dayHealth) compares like with like.
 */
export function snapshotsPerDay(v2Keys: readonly string[], v1Keys: readonly string[]): Map<string, number> {
  const dayOf = (k: string) => k.split('/').at(-2) ?? '';
  const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  const firstV2 = new Map<string, number>();
  const minutes = new Map<string, Set<number>>();
  const add = (d: string, sec: number) => {
    let set = minutes.get(d);
    if (!set) minutes.set(d, set = new Set());
    set.add(Math.floor(sec / 60));
  };
  for (const k of v2Keys) {
    const d = dayOf(k);
    if (!isDay(d)) continue;
    firstV2.set(d, Math.min(firstV2.get(d) ?? Infinity, keySec(k)));
    add(d, keySec(k));
  }
  for (const k of v1Keys) {
    const d = dayOf(k);
    if (isDay(d) && keySec(k) < (firstV2.get(d) ?? Infinity)) add(d, keySec(k));
  }
  return new Map([...minutes].map(([d, set]) => [d, set.size]));
}
