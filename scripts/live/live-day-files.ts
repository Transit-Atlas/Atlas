/**
 * CIV-7824: makes each finished UTC day of an agency's Live recordings into one compressed file (liveDayFile.ts), beside the hourly
 * packs, which stay. Every run makes yesterday's first, then any earlier day that has packs and no file yet, newest first, until its
 * time is up; so a missed day, or the backlog, is made by a later run. A file is written once and never replaced, and a day with any
 * recording that couldn't be read isn't written. The log is public: counts, dates and sizes, never an agency.
 *
 *   npx tsx scripts/live/live-day-files.ts [--write] [--minutes 150] [--days 1]   (--days: at most this many days; no --write: writes nothing)
 */
import { createHash } from 'node:crypto';
import { GetObjectCommand, PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import { liveArchiveClient } from '../../shared/liveArchive';
import { RECORDER_SLUGS } from '../../shared/liveAccess';
import { keySec, LIVE_V2_BUCKET } from '../../shared/liveArchiveDay';
import { dayHours, HOUR_SEC, hourSlotKeys, LIVE_PACK_PREFIX, livePackKey, unpackFrames } from '../../shared/liveArchivePack';
import { inSlotFiles, throughSlotFiles } from '../../shared/liveSlotFiles';
import { LIVE_V2_PREFIX } from '../../shared/liveSlots';
import { livePaceSec } from '../../shared/rules/live';
import { listAllKeys } from './liveArchiveStore';
import { LIVE_DAY_PREFIX, liveDayKey, makeDayFile } from './liveDayFile';

export interface DayFileStore {
  list(prefix: string): Promise<string[]>;
  get(key: string): Promise<Uint8Array | null>;
  /** Writes a new file; never over one that is there. Storage refuses one that arrives damaged (its MD5 goes with it). */
  put(key: string, body: Uint8Array): Promise<void>;
}
export interface DayTotals { files: number; snapshots: number; before: number; after: number; failed: number }

/** The last pack of a day is written a few minutes after midnight UTC; an hour leaves room. */
const SETTLED_SEC = HOUR_SEC;
const TRIES = 3;
async function tried<T>(f: () => Promise<T>): Promise<T> {
  for (let i = 1; ; i++) try { return await f(); } catch (e) { if (i >= TRIES) throw e; }
}

/** The finished days with packs and no file yet, newest first, each with its agencies. */
export async function daysToMake(slugs: readonly string[], store: Pick<DayFileStore, 'list'>, nowSec: number): Promise<Map<string, string[]>> {
  const have = new Set(await tried(() => store.list(LIVE_DAY_PREFIX))), todo = new Map<string, string[]>();
  for (const slug of slugs) {
    const days = new Set((await tried(() => store.list(`${LIVE_PACK_PREFIX}/${slug}/`))).map(k => k.split('/')[2]));
    for (const day of days) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || dayHours(day)[23] + HOUR_SEC + SETTLED_SEC > nowSec || have.has(liveDayKey(slug, day))) continue;
      (todo.get(day) ?? todo.set(day, []).get(day)!).push(slug);
    }
  }
  return new Map([...todo].sort(([a], [b]) => (a < b ? 1 : -1)));
}

/**
 * An hour's stored snapshots: its pack's, or without one each slot's own. The recorder's saved hours and day list aren't believed for
 * such an hour: they are written with the pack, so an hour that failed to pack is missing from them too, and would pass for one with
 * no recordings. Slot files are asked slot by slot; older days, one file per snapshot, by listing the day. Throws when any can't be read.
 */
export function hourReader(slug: string, day: string, store: DayFileStore, absent = new Set<string>()): (startSec: number) => Promise<Uint8Array[]> {
  const single = throughSlotFiles(async key => {
    if (absent.has(key)) return null; // no slot file, found so for an agency before: a recorder outage is asked about once
    const body = await tried(() => store.get(key));
    if (body === null) absent.add(key);
    return body;
  });
  let listed: Promise<string[]> | undefined;
  return async startSec => {
    const pack = await tried(() => store.get(livePackKey(slug, startSec)));
    if (pack) return unpackFrames(pack);
    const slots = hourSlotKeys(slug, startSec, livePaceSec(slug)), inFiles = (key: string) => inSlotFiles(keySec(key));
    const there = slots.every(inFiles) ? null : new Set(await (listed ??= tried(() => store.list(`${LIVE_V2_PREFIX}/${slug}/${day}/`))));
    const out: Uint8Array[] = [];
    for (const key of slots.filter(k => inFiles(k) || there?.has(k))) {
      const body = await single(key);
      if (body === null) { if (inFiles(key)) continue; throw new Error('a listed recording is not there'); }
      out.push(typeof body === 'string' ? new TextEncoder().encode(body) : body);
    }
    return out;
  };
}

/** Makes one day's files. One agency that fails stops no other; its day is made by a later run. */
export async function makeDay(day: string, slugs: readonly string[], store: DayFileStore, opts: { write: boolean; level?: number }): Promise<DayTotals> {
  const total: DayTotals = { files: 0, snapshots: 0, before: 0, after: 0, failed: 0 }, absent = new Set<string>();
  for (const slug of slugs) {
    try {
      const { file, snapshots, packedBefore } = await makeDayFile(slug, day, hourReader(slug, day, store, absent), opts.level);
      if (opts.write) {
        await tried(() => store.put(liveDayKey(slug, day), file));
        // Read back from storage: it counts as saved only when it holds, hour by hour, what was made (which was itself unpacked and compared).
        const saved = await tried(() => store.get(liveDayKey(slug, day)));
        if (!saved || !Buffer.from(saved).equals(file)) throw new Error('storage gave back other bytes');
      }
      total.files++;
      total.snapshots += snapshots; total.before += packedBefore; total.after += file.length;
    } catch { total.failed++; }
  }
  return total;
}

export const dayLine = (day: string, t: DayTotals): string =>
  `${day}: ${t.files} files, ${t.snapshots.toLocaleString('en-US')} recordings, ${(t.after / 1e6).toFixed(1)} MB (${(t.before / 1e6).toFixed(1)} MB in packs${t.after ? `, ${(t.before / t.after).toFixed(1)} times smaller` : ''})${t.failed ? `, ${t.failed} not made` : ''}`;

const status = (e: unknown) => (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
export function s3DayFileStore(client: S3Client, bucket = LIVE_V2_BUCKET): DayFileStore & { gets: number; puts: number } {
  return {
    gets: 0, puts: 0,
    list: prefix => listAllKeys(client, bucket, prefix),
    async get(Key) {
      this.gets++;
      try { return await (await client.send(new GetObjectCommand({ Bucket: bucket, Key }))).Body!.transformToByteArray(); }
      catch (e) { if (status(e) === 404) return null; throw e; }
    },
    async put(Key, Body) {
      this.puts++;
      try { await client.send(new PutObjectCommand({ Bucket: bucket, Key, Body, ContentType: 'application/octet-stream', ContentMD5: createHash('md5').update(Body).digest('base64'), IfNoneMatch: '*' })); }
      catch (e) { if (status(e) !== 412) throw e; } // there already: an earlier try's, or another run's
    },
  };
}

async function main(): Promise<void> {
  await import('../../pipeline/loadEnv.js');
  const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : Number(process.argv[i + 1]); };
  const write = process.argv.includes('--write'), until = Date.now() + (arg('minutes') ?? 150) * 60_000, most = arg('days') ?? Infinity;
  const client = liveArchiveClient();
  if (!client) throw new Error('no R2 keys');
  const store = s3DayFileStore(client), todo = await daysToMake(RECORDER_SLUGS, store, Date.now() / 1000);
  console.log(`${todo.size} days to make${write ? '' : ' (writes nothing)'}.`);
  let done = 0, failed = 0;
  for (const [day, slugs] of todo) {
    if (done >= most || Date.now() > until) break;
    const total = await makeDay(day, slugs, store, { write });
    console.log(dayLine(day, total));
    failed += total.failed; done++;
  }
  console.log(`${done} days gone through, ${todo.size - done} left for later runs; ${store.gets.toLocaleString('en-US')} reads and ${store.puts} writes.`);
  if (failed) { console.error(`${failed} files not made: a recording couldn't be read, or the file couldn't be written. The next run tries again.`); process.exitCode = 1; }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
