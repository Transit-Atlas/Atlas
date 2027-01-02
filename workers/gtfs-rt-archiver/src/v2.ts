/**
 * CIV-2073: the cloud recorder (atlas.live.v2). Each cron run polls every Live agency at the pace slots that fall in the
 * minute (shared/liveSlots.ts), joins its positions to its trip updates with Live's own join (shared/liveJoin.ts), and
 * writes one file per slot holding every agency's gzip snapshot (CIV-7607, shared/liveSlotFiles.ts; until then one per agency), and once a minute the whole feed's
 * vehicle counts inside each snapshot (CIV-2939). Not deployed until Ryan has upgraded
 * the Workers plan and the manager gives the go (the free plan's 10 ms CPU can't decode a trip-update feed).
 */
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { SITE_URL } from '../../../shared/rules/paths';
import { joinLiveFeed } from '../../../shared/liveJoin';
import { dayListRunAt, liveSlotKey, PACK_FIRST_MINUTE, packGroups, slotsInRun } from '../../../shared/liveSlots';
import { LIVE_SNAPSHOT_V2_SCHEMA_VERSION, type LiveSnapshotV2 } from '../../../shared/liveContract';
import { liveRouteIdNames } from '../../../shared/livePollingConfig';
import type { LiveRecorderFeed } from '../../../shared/liveRecorderFeeds';
import { fetchFeed as fetchWithRetry, type FetchLimiter } from './fetchFeed';
import { FEED_DECODE_OPTIONS, withFeedKey, type FeedKeyOptions } from '../../../shared/rtFeed';
import { decodeTripFeed } from '../../../shared/tripFeedDecode';
import { bucketBytes } from '../../bucketReaders';
import { buildHourPack, HOUR_SEC, hourSlotKeys, livePackKey } from '../../../shared/liveArchivePack';
import { countHour, hourTripsJson, hourTripsKey } from '../../../shared/liveTripsToday';
import { dayListJson, dayListKey, inSlotFiles, LIVE_SLOT_FILE_WAIT_MS, type SeenSlot, seenInHour, slotFile, slotFileKey, throughSlotFiles, writesSlotFile } from '../../../shared/liveSlotFiles';
import { networkVehicleCounts } from '../../../shared/liveNetworkCount';
import { routeModeOf } from './routeModes';
import { FEED_AGE_LIMITS_SEC } from '../../../shared/rules/live';

export interface V2Env {
  BUCKET: R2Bucket;
  /** CIV-4421: the private Live bucket (atlas-mcp-live), read for each agency's route modes (routeModes.ts). */
  STUDIO_BUCKET?: R2Bucket;
  /** #1959: the run's own fetch limiter (index.ts scheduled). */
  fetchLimit?: FetchLimiter;
  [secret: string]: unknown;
}

const USER_AGENT = `atlas-live-recorder/1.0 (${SITE_URL})`;

type Decoded = Record<string, any>;

const decodeFeed = (bytes: Uint8Array): Decoded => {
  const { FeedMessage } = GtfsRealtimeBindings.transit_realtime;
  // The same decoding Live's own polling does (local-api/live-vehicles.ts), so the join reads the same objects.
  return FeedMessage.toObject(FeedMessage.decode(bytes), FEED_DECODE_OPTIONS);
};

async function fetchFeed(url: string, feed: LiveRecorderFeed, env: V2Env, decode: (bytes: Uint8Array) => Decoded = decodeFeed): Promise<Decoded> {
  const key = feed.apiKey ? env[feed.apiKey.env] as string | undefined : undefined;
  if (feed.apiKey && !key) throw new Error(`${feed.slug}: ${feed.apiKey.env} is not set`);
  // shared/rtFeed.ts's key rule: the apikey header when the feed takes one, else the URL parameter it names.
  const keyOptions: FeedKeyOptions = feed.apiKey?.header ? { apiKeyHeader: key } : feed.apiKey?.param ? { apiKeyParam: key, apiKeyParamName: feed.apiKey.param } : {};
  const { url: finalUrl, headers } = withFeedKey(url, keyOptions, { 'User-Agent': USER_AGENT });
  // #1741: a 5xx (Hamilton's HTTP 530) is retried once a few seconds later, as every v1 shard does.
  const res = await fetchWithRetry(finalUrl, { headers, limit: env.fetchLimit });
  if (!res.ok) throw new Error(`${feed.slug}: HTTP ${res.status}`);
  return decode(new Uint8Array(await res.arrayBuffer()));
}

/**
 * CIV-5746 (Atlas-Internal#1804): a message whose header is older than FEED_AGE_LIMITS_SEC.stale at the slot is a frozen feed
 * (GRT's bare vehiclepositions stopped on 2026-02-17 and kept serving Feb 16's trips): it is left out, so a dead endpoint
 * records nothing instead of trips no timetable has. A message with no header time is kept.
 */
export function freshMessages(messages: Decoded[], slotSec: number): Decoded[] {
  return messages.filter(m => {
    const ts = Number(m?.header?.timestamp ?? 0);
    return !ts || slotSec - ts <= FEED_AGE_LIMITS_SEC.stale;
  });
}

/** Feed messages read as one: the first one's header, all their entities. */
function joinFeeds(messages: Decoded[]): Decoded | null {
  if (!messages.length) return null;
  if (messages.length === 1) return messages[0];
  return { ...messages[0], entity: messages.flatMap(m => m.entity ?? []) };
}

/** One agency's snapshot for a slot: its positions joined to its trip updates (or positions alone). */
export async function snapshotFor(feed: LiveRecorderFeed, env: V2Env, slotSec: number): Promise<LiveSnapshotV2> {
  const pairs = [{ positionsUrl: feed.positionsUrl, tripsUrl: feed.tripsUrl }, ...(feed.extraFeeds ?? [])];
  const filter = new RegExp(feed.routeFilterSource), kept = new Map<string, boolean>();
  const keep = (id: string) => kept.get(id) ?? (kept.set(id, filter.test(id)), kept.get(id)!);
  const read = await Promise.all(pairs.map(pair => Promise.all([
    fetchFeed(pair.positionsUrl, feed, env),
    // Only what the join reads, on the routes it keeps: the general decoder took most of the recorder's computing time (CIV-7760).
    pair.tripsUrl ? fetchFeed(pair.tripsUrl, feed, env, bytes => decodeTripFeed(bytes, keep) ?? decodeFeed(bytes)).catch(() => null) : Promise.resolve(null),
  ])));
  // CIV-5313: an agency with more than one pair (GRT's ION) reads as one feed: the first pair's header, every pair's entities.
  const fresh = read.filter(([p]) => freshMessages([p], slotSec).length > 0);
  const positions = joinFeeds(fresh.map(([p]) => p)) ?? { header: read[0][0].header, entity: [] };
  const trips = fresh.length === 0 || fresh.some(([, t]) => t == null) ? null : joinFeeds(freshMessages(fresh.map(([, t]) => t!), slotSec));
  const names = liveRouteIdNames(feed.slug);
  // Every route the feed's filter keeps (history needs them all); headways pool under Live's short name where Live names the route.
  const { records, headways } = joinLiveFeed(positions, trips, id => (keep(id) ? names.get(id)?.shortName ?? id : undefined), slotSec);
  return {
    schemaVersion: LIVE_SNAPSHOT_V2_SCHEMA_VERSION,
    agency: feed.slug,
    capturedAt: slotSec,
    sourceTimestamp: positions.header?.timestamp ?? null,
    tripsTimestamp: trips?.header?.timestamp ?? null,
    paceSec: feed.paceSec,
    tripsOk: trips != null,
    headways,
    records,
    // CIV-2939: the whole feed's vehicles, before the route filter (Fleet's "In service now" and "Not on a trip"); no new write.
    // CIV-4421: split by mode where the agency's Studio file maps its routes.
    network: networkVehicleCounts(positions, await routeModeOf(env, feed.slug)),
  };
}

async function gzip(text: string): Promise<ArrayBuffer> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

const snapshotLine = (snap: LiveSnapshotV2, bytes: number) => `${liveSlotKey(snap.agency, snap.capturedAt)}: ${snap.records.length} vehicles (${bytes} B gzip)`;

/** Writes a snapshot under its own slot key, gzip-stored (readers sniff the gzip bytes: shared/liveSource.ts). */
export async function writeSnapshot(env: V2Env, snap: LiveSnapshotV2, gzipped?: ArrayBuffer): Promise<string> {
  const key = liveSlotKey(snap.agency, snap.capturedAt);
  const body = gzipped ?? await gzip(JSON.stringify(snap));
  await env.BUCKET.put(key, body, { httpMetadata: { contentType: 'application/json', contentEncoding: 'gzip' } });
  return snapshotLine(snap, body.byteLength);
}

const keySec = (key: string) => Number(key.match(/(\d+)\.json$/)![1]);
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));

/** Where a run's lines go (the Worker's console; tests pass their own). */
export interface RecorderLog { log: (line: string) => void; error: (line: string) => void }

/**
 * One cron run: for each feed, every slot boundary in [runStart, runStart + 60 s), waiting until it arrives. No state
 * between runs; a failed feed fails alone.
 *
 * CIV-7607: one write per slot, once every agency has answered or LIVE_SLOT_FILE_WAIT_MS after the slot. An agency that answers
 * later is named `late` in the file and gets one of its own; one that failed is in neither.
 *
 * #1959 (CIV-3223): runs that died partway left no log at all (the lines were written only once every slot had
 * settled), so a lost minute showed only as `outcome: "exception"`. The run now says when it starts, and each slot logs
 * its own line the moment it is written or fails; any failure in a slot, the wait included, stays in that slot.
 */
export async function recordRun(feeds: readonly LiveRecorderFeed[], env: V2Env, runStartMs: number, now: () => number = Date.now, out: RecorderLog = console): Promise<PromiseSettledResult<string>[]> {
  const runStartSec = Math.floor(runStartMs / 1000);
  const slots = feeds.flatMap(feed => slotsInRun(runStartSec, feed.paceSec).map(slot => ({ feed, slot })));
  out.log(`run ${runStartSec}: ${slots.length} slots (${feeds.map(f => f.slug).join(', ')})`);
  const files = new Map<number, SlotWriter>();
  for (const { feed, slot } of slots) {
    if (!writesSlotFile(slot)) continue;
    if (!files.has(slot)) files.set(slot, slotWriter(env, slot, Math.max(0, slot * 1000 - now()) + LIVE_SLOT_FILE_WAIT_MS, out));
    files.get(slot)!.expect(feed.slug);
  }
  const results = await Promise.allSettled(slots.map(async ({ feed, slot }) => {
    const file = files.get(slot);
    try {
      await wait(slot * 1000 - now());
      const snap = await snapshotFor(feed, env, slot);
      const body = await gzip(JSON.stringify(snap));
      const added = file?.add(feed.slug, new Uint8Array(body));
      // Its own file: before the switch, or when the slot's file was already written without it.
      const line = !added || !inSlotFiles(slot) ? await writeSnapshot(env, snap, body) : snapshotLine(snap, body.byteLength);
      if (added && inSlotFiles(slot)) await added;
      out.log(line);
      return line;
    } catch (e) {
      file?.failed(feed.slug);
      // #1799: a failure names its agency in the log.
      const err = new Error(`${feed.slug} ${slot}: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
      out.error(String(err));
      throw err;
    }
  }));
  // The run isn't over until every slot's file is written: in the trial before the switch no agency waits for it.
  await Promise.allSettled([...files.values()].map(f => f.written));
  return results;
}

interface SlotWriter {
  written: Promise<void>;
  expect(slug: string): void;
  /** Puts an agency in the file and gives the file's write, or null when the file has already gone. */
  add(slug: string, body: Uint8Array): Promise<void> | null;
  failed(slug: string): void;
}

/** One slot's file: written when the last expected agency has answered or failed, or after `waitMs`; the write is tried twice. */
function slotWriter(env: V2Env, slot: number, waitMs: number, out: RecorderLog): SlotWriter {
  const waiting = new Set<string>(), bodies = new Map<string, Uint8Array>(), failed: string[] = [];
  let closed = false, done!: () => void, fail!: (e: unknown) => void;
  const written = new Promise<void>((resolve, reject) => { done = resolve; fail = reject; });
  written.catch(() => {}); // each agency in the file reports it; with none waiting on it, nothing is unhandled
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    // Every feed failed: no file, as before, so a build that can read nothing doesn't look like one that records (the deploy check).
    if (!bodies.size && !waiting.size) { done(); return; }
    const key = slotFileKey(slot), file = slotFile(slot, bodies, [...waiting], failed);
    const put = () => env.BUCKET.put(key, file, { httpMetadata: { contentType: 'application/octet-stream' } });
    put().catch(put).then(() => { out.log(`${key}: ${bodies.size} agencies (${file.byteLength} B)${waiting.size ? `, late: ${[...waiting].join(', ')}` : ''}`); done(); },
      e => { out.error(`${key}: ${e instanceof Error ? e.message : String(e)}`); fail(e); });
  };
  const timer = setTimeout(close, waitMs);
  const answered = (slug: string) => { waiting.delete(slug); if (!waiting.size) close(); };
  return {
    written,
    expect: slug => { waiting.add(slug); },
    add(slug, body) { if (closed) return null; bodies.set(slug, body); answered(slug); return written; },
    failed(slug) { if (!closed) { failed.push(slug); answered(slug); } },
  };
}

export { PACK_FIRST_MINUTE };

/**
 * The hour's recordings of these agencies, each under its own key. CIV-7762: every slot file is read once for all of them (it was
 * once for each); an agency the file names as late still has its own file read. A read is tried twice; one that still fails is
 * given for each agency it was for, so its hour isn't packed.
 */
async function hourBodies(feeds: readonly LiveRecorderFeed[], hour: number, env: V2Env): Promise<Map<string, Map<string, Uint8Array> | Error>> {
  const bucket = bucketBytes(env.BUCKET);
  const out = new Map<string, Map<string, Uint8Array> | Error>(feeds.map(f => [f.slug, new Map()]));
  const keys = feeds.map(f => ({ slug: f.slug, keys: new Set(hourSlotKeys(f.slug, hour, f.paceSec)) }));
  for (const slot of [...new Set(keys.flatMap(k => [...k.keys].map(keySec)))].sort((a, b) => a - b)) {
    // Kept for this slot only, so one slot's file is in memory at a time.
    const file = slotFileKey(slot);
    let whole: ReturnType<typeof bucket> | undefined;
    const get = throughSlotFiles(key => (key === file ? whole ??= bucket(key).catch(() => bucket(key)) : bucket(key).catch(() => bucket(key))));
    for (const { slug, keys: own } of keys) {
      const key = liveSlotKey(slug, slot), bodies = out.get(slug);
      if (!own.has(key) || !(bodies instanceof Map)) continue;
      try {
        const body = await get(key) as Uint8Array | null;
        if (body) bodies.set(key, body);
      } catch (e) { out.set(slug, e instanceof Error ? e : new Error(String(e))); }
    }
  }
  return out;
}

/**
 * #1815: packs the hour before, one of packGroups' groups a run from minute PACK_FIRST_MINUTE. The single snapshots stay. A
 * read that fails leaves the hour unpacked; readers then read its single snapshots, so a pack is always whole.
 */
export async function packRun(feeds: readonly LiveRecorderFeed[], env: V2Env, runStartMs: number): Promise<PromiseSettledResult<string>[]> {
  const run = new Date(runStartMs).getUTCMinutes() - PACK_FIRST_MINUTE;
  const groups = packGroups(feeds), now = groups[run];
  if (run === dayListRunAt(groups.length)) return dayListRun(feeds, env, runStartMs);
  if (!now) return [];
  const hour = Math.floor(runStartMs / 1000 / HOUR_SEC) * HOUR_SEC - HOUR_SEC;
  const recorded = await hourBodies(now, hour, env);
  const results: PromiseSettledResult<string>[] = [];
  // One agency after another, each let go once it's packed; one that fails stops no other.
  for (const feed of now) {
    results.push(...await Promise.allSettled([packAgency(feed, hour, recorded.get(feed.slug)!, env)]));
    recorded.delete(feed.slug);
  }
  return results;
}

async function packAgency(feed: LiveRecorderFeed, hour: number, bodies: Map<string, Uint8Array> | Error, env: V2Env): Promise<string> {
  try {
    if (bodies instanceof Error) throw bodies;
    const get = async (k: string) => bodies.get(k) ?? null;
    const { pack, snapshots } = await buildHourPack(feed.slug, hour, feed.paceSec, get);
    if (snapshots === 0) return `${feed.slug} pack ${hour}: no snapshots`;
    const key = livePackKey(feed.slug, hour), seen = [...bodies].map(([k, b]): SeenSlot => [keySec(k), b.length]);
    await env.BUCKET.put(key, pack, { httpMetadata: { contentType: 'application/octet-stream' } });
    // CIV-5473: the hour's trips, counted from the same recordings, so it adds no reads. After the pack, and never failing it: a
    // missing count is worked out by the reader (shared/liveTripsToday.ts).
    const counted = await countHour(feed.slug, hour, feed.paceSec, get)
      .then(h => env.BUCKET.put(hourTripsKey(feed.slug, hour), hourTripsJson(h, inSlotFiles(hour) ? seen : undefined), { httpMetadata: { contentType: 'application/json' } }))
      .then(() => 'trips counted', e => `trips not counted: ${e instanceof Error ? e.message : String(e)}`);
    return `${key}: ${snapshots} snapshots (${pack.byteLength} B), ${counted}`;
  } catch (e) { throw new Error(`${feed.slug} pack ${hour}: ${e instanceof Error ? e.message : String(e)}`); }
}

/** CIV-7607: just after the UTC day's last hour is packed, the day's list of what was recorded for every agency, from its saved hours. */
async function dayListRun(feeds: readonly LiveRecorderFeed[], env: V2Env, runStartMs: number): Promise<PromiseSettledResult<string>[]> {
  const today = Math.floor(runStartMs / 86_400_000) * 86_400, start = today - 86_400;
  if (new Date(runStartMs).getUTCHours() !== 0 || !inSlotFiles(start)) return [];
  return Promise.allSettled([(async () => {
    const store = bucketBytes(env.BUCKET), day = new Date(start * 1000).toISOString().slice(0, 10), seen = new Map<string, SeenSlot[]>();
    for (const feed of feeds) {
      const hours = await Promise.all(Array.from({ length: 24 }, (_, h) => seenInHour(store, feed.slug, start + h * HOUR_SEC)));
      seen.set(feed.slug, hours.flatMap(h => h ?? []));
    }
    await env.BUCKET.put(dayListKey(day), dayListJson(seen), { httpMetadata: { contentType: 'application/json' } });
    return `${dayListKey(day)}: ${[...seen.values()].reduce((n, s) => n + s.length, 0)} recordings`;
  })()]);
}
