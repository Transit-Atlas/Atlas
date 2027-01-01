/**
 * CIV-7824: makes each finished UTC day of an agency's Live recordings into one compressed file (liveDayFile.ts), beside the hourly
 * packs, which stay. Every run makes yesterday's first, then any earlier day that has none, newest first, until its time is up; so a
 * missed day, or the backlog, is made by a later run. The log is public: counts, dates and sizes, never an agency.
 *
 * The files may one day be the only copy, so nothing is taken on trust:
 * - every recording the bucket holds for the day, in slot files or a file of its own, is matched by MD5 with what the packs gave, and
 *   one a pack lacks is added (a pack can be missing, or short of a late recording);
 * - a file counts as saved only once it has been read back and holds all of it. A day whose every file did is written down in
 *   day-files-checked/<day>.json; any other day is gone through again by the next run, which replaces a file that is damaged or short.
 * - a day with a recording that can't be read, or that differs from its pack's, isn't written.
 * A day from before slot files (CIV-7607) on which an agency has no pack at all is left as it is; its day's record names it, and a no-write
 * run counts them. Anything that ever deletes recordings goes by each agency's own entry in the record, never by the day being done.
 *
 *   npx tsx scripts/live/live-day-files.ts [--write] [--minutes 150] [--days 1]   (--days: at most this many days; no --write: writes nothing)
 */
import { createHash } from 'node:crypto';
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import { keySec, LIVE_V2_BUCKET, snapshotsPerDay } from '../../shared/liveArchiveDay';
import { dayHours, HOUR_SEC, LIVE_PACK_PREFIX, livePackKey, unpackFrames } from '../../shared/liveArchivePack';
import { DAY_RECORD_PREFIX, dayRecordKey, type DayRecord } from '../../shared/liveDayRecord';
import { dayListKey, inSlotFiles, readSlotFile, SLOT_FILE_FOLDER, throughSlotFiles } from '../../shared/liveSlotFiles';
import { LIVE_V2_PREFIX, liveSlotKey } from '../../shared/liveSlots';
import { livePaceSec } from '../../shared/rules/live';
import { liveDayKey, makeDayFile, openDayFile } from './liveDayFile';

export interface Listed { key: string; /** The stored bytes' MD5, where the listing says it. */ md5: string | null }
export interface DayFileStore {
  list(prefix: string): Promise<Listed[]>;
  /** The names of the folders right under a prefix. */
  folders(prefix: string): Promise<string[]>;
  get(key: string): Promise<Uint8Array | null>;
  /** Writes a file, not over one that is there unless `replace`. Storage refuses one that arrives damaged (its MD5 goes with it). */
  put(key: string, body: Uint8Array, replace?: boolean): Promise<void>;
}
export interface DayTotals {
  files: number; snapshots: number; before: number; after: number; failed: number;
  /** Hours with recordings and no pack that can be read. */ unpacked: number;
  /** Recordings a pack lacked, added from their own copy. */ added: number;
}

/** The last pack of a day is written a few minutes after midnight UTC; an hour leaves room. */
const SETTLED_SEC = HOUR_SEC;
const TRIES = 3, READS_AT_ONCE = 24;
async function tried<T>(f: () => Promise<T>): Promise<T> {
  for (let i = 1; ; i++) try { return await f(); } catch (e) { if (i >= TRIES) throw e; }
}
const md5 = (b: Uint8Array): string => createHash('md5').update(b).digest('hex');
const isDay = (name: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(name);
const finished = (day: string, nowSec: number): boolean => dayHours(day)[23] + HOUR_SEC + SETTLED_SEC <= nowSec;

/** The finished days not done yet, newest first, each with the agencies that have packs (asked of storage, so one no longer recorded counts too). */
export async function daysToMake(store: Pick<DayFileStore, 'list' | 'folders'>, nowSec: number): Promise<Map<string, string[]>> {
  const done = new Set((await tried(() => store.list(DAY_RECORD_PREFIX))).map(o => o.key)), todo = new Map<string, string[]>();
  const add = (day: string, slug?: string) => {
    if (!isDay(day) || !finished(day, nowSec) || done.has(dayRecordKey(day, true))) return;
    const slugs = todo.get(day) ?? todo.set(day, []).get(day)!;
    if (slug) slugs.push(slug);
  };
  for (const slug of await tried(() => store.folders(`${LIVE_PACK_PREFIX}/`))) for (const day of await tried(() => store.folders(`${LIVE_PACK_PREFIX}/${slug}/`))) add(day, slug);
  // A day none of whose hours was packed still has its slot files.
  for (const day of await tried(() => store.folders(`${LIVE_V2_PREFIX}/${SLOT_FILE_FOLDER}/`))) if (isDay(day) && dayHours(day).some(inSlotFiles)) add(day);
  return new Map([...todo].sort(([a], [b]) => (a < b ? 1 : -1)));
}

/** Each agency with recordings in files of its own, and the days it has them. */
async function ownFolders(store: Pick<DayFileStore, 'folders'>): Promise<Map<string, Set<string>>> {
  const notAgencies = [SLOT_FILE_FOLDER, dayListKey('').split('/')[1]], out = new Map<string, Set<string>>();
  for (const slug of await tried(() => store.folders(`${LIVE_V2_PREFIX}/`))) if (!notAgencies.includes(slug)) out.set(slug, new Set(await tried(() => store.folders(`${LIVE_V2_PREFIX}/${slug}/`))));
  return out;
}

/** Hours without a pack since each agency's first one, up to the last finished day; the days missing all 24; and the days before slot files with recordings and no pack. */
export interface PackGaps { hours: number; days: number; neverPacked: number }
export async function packGaps(store: Pick<DayFileStore, 'list' | 'folders'>, nowSec: number): Promise<PackGaps> {
  const gaps: PackGaps = { hours: 0, days: 0, neverPacked: 0 }, packs = new Set<string>(), packedDays = new Set<string>();
  for (const slug of await tried(() => store.folders(`${LIVE_PACK_PREFIX}/`))) {
    const keys = (await tried(() => store.list(`${LIVE_PACK_PREFIX}/${slug}/`))).map(o => o.key);
    for (const k of keys) { packs.add(k); packedDays.add(`${slug}/${k.split('/')[2]}`); }
    const first = keys.reduce((min, k) => Math.min(min, Number(/\/(\d+)\.bin$/.exec(k)?.[1] ?? Infinity)), Infinity);
    for (let start = first - (first % 86400); Number.isFinite(start) && start + 86400 + SETTLED_SEC <= nowSec; start += 86400) {
      const none = dayHours(new Date(start * 1000).toISOString().slice(0, 10)).filter(h => h >= first && !packs.has(livePackKey(slug, h))).length;
      gaps.hours += none;
      if (none === 24) gaps.days++;
    }
  }
  for (const [slug, days] of await ownFolders(store))
    for (const day of days)
      if (isDay(day) && finished(day, nowSec) && !dayHours(day).some(inSlotFiles) && !packedDays.has(`${slug}/${day}`)) gaps.neverPacked++;
  return gaps;
}

/** What was recorded: each slot's MD5 (null: only a read can tell), and whether it is in a file of its own. */
type Recorded = Map<number, { sum: string | null; own?: boolean }>;
export interface SlotFileRecordings { agencies: Map<string, Recorded>; /** Slots whose file is damaged. */ bad: number[] }

/** Every agency's recordings in the day's slot files, from the files themselves: the recorder's own lists are written with the packs, so they miss what the packs miss. */
export async function slotFileRecordings(day: string, store: DayFileStore): Promise<SlotFileRecordings> {
  const out: SlotFileRecordings = { agencies: new Map(), bad: [] };
  if (!dayHours(day).some(inSlotFiles)) return out;
  const todo = (await tried(() => store.list(`${LIVE_V2_PREFIX}/${SLOT_FILE_FOLDER}/${day}/`))).map(o => o.key);
  await Promise.all(Array.from({ length: READS_AT_ONCE }, async () => {
    for (let key = todo.pop(); key; key = todo.pop()) {
      const slot = Number(/(\d+)\.bin$/.exec(key)?.[1] ?? NaN);
      if (!inSlotFiles(slot)) continue;
      const file = await tried(() => store.get(key!));
      let bodies: Map<string, Uint8Array>;
      try { ({ bodies } = readSlotFile(file!)); } catch { out.bad.push(slot); continue; }
      // One it names as late has a file of its own, if it came: `recordings` lists those.
      for (const [slug, body] of bodies) (out.agencies.get(slug) ?? out.agencies.set(slug, new Map()).get(slug)!).set(slot, { sum: md5(body) });
    }
  }));
  return out;
}

/** One agency's recordings of the day: from the slot files, and by listing its own folder where it has one (a late recording, or a slot whose file was never saved). */
async function recordings(slug: string, day: string, store: DayFileStore, inFiles: SlotFileRecordings, hasOwn: boolean): Promise<Recorded> {
  const all: Recorded = new Map(inFiles.agencies.get(slug) ?? []);
  if (hasOwn) for (const o of await tried(() => store.list(`${LIVE_V2_PREFIX}/${slug}/${day}/`))) if (!all.has(keySec(o.key))) all.set(keySec(o.key), { sum: o.md5, own: true });
  return all;
}

/** The damaged slot files that may have held a recording of this agency's, at its pace, that is nowhere else but in its pack. */
const unreadFor = (slug: string, bad: readonly number[], recorded: Recorded): number[] => bad.filter(s => s % livePaceSec(slug) === 0 && !recorded.has(s));

/** An hour's stored snapshots, in time order: its pack's, and every recording the pack lacks. Throws when one can't be read, or differs from the pack's. */
export function hourReader(slug: string, store: DayFileStore, recorded: Recorded, total: Pick<DayTotals, 'unpacked' | 'added'>, bad: readonly number[] = [], damagedPacks: number[] = []): (startSec: number) => Promise<Uint8Array[]> {
  const single = throughSlotFiles(key => tried(() => store.get(key)));
  return async startSec => {
    const pack = await tried(() => store.get(livePackKey(slug, startSec)));
    let packed: Uint8Array[] = [];
    // A damaged pack is passed over where the recordings themselves are there.
    try { if (pack) packed = unpackFrames(pack); }
    catch (e) { if (![...recorded.keys()].some(s => s >= startSec && s < startSec + HOUR_SEC)) throw e; damagedPacks.push(startSec); }
    const sums = packed.map(md5), inPack = new Set(sums), slotBySum = new Map<string, number>(), own: Array<{ slot: number; body: Uint8Array }> = [];
    for (const [slot, { sum, own: alone }] of [...recorded].filter(([s]) => s >= startSec && s < startSec + HOUR_SEC).sort(([a], [b]) => a - b)) {
      if (sum && inPack.has(sum)) { slotBySum.set(sum, slot); continue; }
      const key = liveSlotKey(slug, slot), got = alone ? await tried(() => store.get(key)) : await single(key);
      if (got === null) throw new Error('a recording is not there');
      const body = typeof got === 'string' ? new TextEncoder().encode(got) : got, bodySum = md5(body);
      if (sum && bodySum !== sum) throw new Error('a recording read back differently');
      if (inPack.has(bodySum)) slotBySum.set(bodySum, slot); else own.push({ slot, body });
    }
    // One in the pack that matches no recording, beside a recording the pack lacks: two versions of one moment, for a person to look at.
    const unmatched = sums.filter(s => !slotBySum.has(s)).length, unread = unreadFor(slug, bad, recorded).filter(s => s >= startSec && s < startSec + HOUR_SEC).length;
    // A damaged slot file may have held one of this agency's: its pack must have one for each.
    if (unread > unmatched) throw new Error('a damaged slot file, and no copy in the pack');
    if (own.length && unmatched > unread) throw new Error('a pack and its recordings differ');
    if (own.length) { if (packed.length) total.added += own.length; else total.unpacked++; }
    let last = startSec;
    return [...packed.map((body, i) => ({ slot: (last = slotBySum.get(sums[i]) ?? last), body })), ...own].sort((a, b) => a.slot - b.slot).map(r => r.body);
  };
}

/** Whether a stored file holds all that `made` does: 'less' when it lacks or can't give some of it, 'more' when it holds something else. */
async function compareFiles(stored: Uint8Array, made: Buffer, slug: string, day: string): Promise<'same' | 'less' | 'more'> {
  if (made.equals(stored)) return 'same';
  let there: ReturnType<typeof openDayFile>, less = false;
  try { there = openDayFile(stored, slug, day); } catch { return 'less'; }
  const want = openDayFile(made, slug, day);
  for (const h of dayHours(day)) {
    let has: Set<string>;
    try { has = new Set((await there.hour(h)).map(md5)); } catch { less = true; continue; }
    const wanted = new Set((await want.hour(h)).map(md5));
    if ([...has].some(s => !wanted.has(s))) return 'more';
    if (has.size < wanted.size) less = true;
  }
  return less ? 'less' : 'same';
}

/** Saves a file and reads it back; one already there that is damaged or short is replaced, never one that holds something this one lacks. */
async function save(slug: string, day: string, file: Buffer, store: DayFileStore): Promise<Uint8Array> {
  const key = liveDayKey(slug, day);
  for (const replace of [false, true]) {
    await tried(() => store.put(key, file, replace));
    const stored = await tried(() => store.get(key)), is = stored ? await compareFiles(stored, file, slug, day) : 'less';
    if (is === 'same') return stored!;
    if (is === 'more') throw new Error('the file there holds recordings this one lacks');
  }
  throw new Error('storage gave back other bytes');
}

/** The minutes a file holds, counted as the count of recorded days does from a listing (CIV-7845). Of a slot whose file is damaged, the pack was found to hold this agency's. */
const minutesOf = (slug: string, recorded: Recorded, unreadSlots: readonly number[]): { minutes?: number; first?: number } => {
  const slots = [...new Set([...recorded.keys(), ...unreadSlots])];
  return slots.length ? { minutes: [...snapshotsPerDay(slots.map(s => liveSlotKey(slug, s)), []).values()][0], first: slots.reduce((a, b) => Math.min(a, b)) } : {};
};

/** Makes one day's files, and its record. One agency that fails stops no other; the day is gone through again by the next run. */
export async function makeDay(day: string, packedSlugs: readonly string[], store: DayFileStore, opts: { write: boolean; level?: number }): Promise<DayTotals> {
  const total: DayTotals = { files: 0, snapshots: 0, before: 0, after: 0, failed: 0, unpacked: 0, added: 0 }, inFiles = await slotFileRecordings(day, store);
  const own = [...await ownFolders(store)].filter(([, days]) => days.has(day)).map(([slug]) => slug), slotDay = dayHours(day).some(inSlotFiles);
  const slugs = new Set([...packedSlugs, ...inFiles.agencies.keys(), ...(slotDay ? own : [])]);
  const earlier = await tried(() => store.get(dayRecordKey(day, false))), record: DayRecord = { files: earlier ? (JSON.parse(new TextDecoder().decode(earlier)) as DayRecord).files : {}, failed: 0, noFile: own.filter(s => !slugs.has(s)) };
  for (const slug of slugs) {
    if (record.files[slug]) continue; // made and checked by an earlier run
    const damagedPacks: number[] = [];
    try {
      const recorded = await recordings(slug, day, store, inFiles, own.includes(slug));
      const { file, snapshots, packedBefore } = await makeDayFile(slug, day, hourReader(slug, store, recorded, total, inFiles.bad, damagedPacks), opts.level);
      if (!snapshots) continue; // nothing was recorded that day: no file
      if (opts.write) {
        const stored = await save(slug, day, file, store);
        record.files[slug] = { bytes: stored.length, md5: md5(stored), snapshots, ...minutesOf(slug, recorded, unreadFor(slug, inFiles.bad, recorded)), ...(damagedPacks.length ? { damagedPacks: damagedPacks.sort((a, b) => a - b) } : {}) };
      }
      total.files++;
      total.snapshots += snapshots; total.before += packedBefore; total.after += file.length;
    } catch { total.failed++; }
  }
  record.failed = total.failed;
  if (opts.write) await tried(() => store.put(dayRecordKey(day, !total.failed), new TextEncoder().encode(JSON.stringify(record)), true));
  return total;
}

export const dayLine = (day: string, t: DayTotals): string =>
  `${day}: ${t.files} files, ${t.snapshots.toLocaleString('en-US')} recordings, ${(t.after / 1e6).toFixed(1)} MB (${(t.before / 1e6).toFixed(1)} MB in packs${t.after ? `, ${(t.before / t.after).toFixed(1)} times smaller` : ''})${t.unpacked ? `, ${t.unpacked} hours with recordings had no usable pack` : ''}${t.added ? `, ${t.added} recordings were missing from their packs` : ''}${t.failed ? `, ${t.failed} not made` : ''}`;

const status = (e: unknown) => (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
export function s3DayFileStore(client: S3Client, bucket = LIVE_V2_BUCKET): DayFileStore & { gets: number; puts: number; lists: number } {
  const used = { gets: 0, puts: 0, lists: 0 };
  const pages = async (Prefix: string, Delimiter?: string) => {
    const out: Listed[] = [], names: string[] = [];
    let token: string | undefined;
    do {
      used.lists++;
      const r = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix, Delimiter, ContinuationToken: token }));
      for (const o of r.Contents ?? []) if (o.Key) out.push({ key: o.Key, md5: /^"?([0-9a-f]{32})"?$/.exec(o.ETag ?? '')?.[1] ?? null });
      for (const p of r.CommonPrefixes ?? []) if (p.Prefix) names.push(p.Prefix.slice(Prefix.length, -1));
      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
    return { out, names };
  };
  return Object.assign(used, {
    list: async (prefix: string) => (await pages(prefix)).out,
    folders: async (prefix: string) => (await pages(prefix, '/')).names,
    async get(Key: string) {
      used.gets++;
      try { return await (await client.send(new GetObjectCommand({ Bucket: bucket, Key }))).Body!.transformToByteArray(); }
      catch (e) { if (status(e) === 404) return null; throw e; }
    },
    async put(Key: string, Body: Uint8Array, replace = false) {
      used.puts++;
      try { await client.send(new PutObjectCommand({ Bucket: bucket, Key, Body, ContentType: Key.endsWith('.json') ? 'application/json' : 'application/octet-stream', ContentMD5: createHash('md5').update(Body).digest('base64'), ...(replace ? {} : { IfNoneMatch: '*' }) })); }
      catch (e) { if (status(e) !== 412) throw e; } // there already: an earlier try's, or another run's; the caller reads it back
    },
  });
}

async function main(): Promise<void> {
  await import('../../pipeline/loadEnv.js');
  const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : Number(process.argv[i + 1]); };
  const write = process.argv.includes('--write'), until = Date.now() + (arg('minutes') ?? 150) * 60_000, most = arg('days') ?? Infinity;
  const { getR2Client } = await import('../../pipeline/r2.js');
  const store = s3DayFileStore(getR2Client()), now = Date.now() / 1000, todo = await daysToMake(store, now);
  console.log(`${todo.size} days to make${write ? '' : ' (writes nothing)'}.`);
  if (!write) {
    const g = await packGaps(store, now);
    console.log(`Since each agency's first pack, ${g.hours.toLocaleString('en-US')} agency hours have none, ${g.days} whole agency days among them. ${g.neverPacked} agency days from before slot files have recordings and no pack; they are left as they are.`);
  }
  let done = 0, failed = 0;
  for (const [day, slugs] of todo) {
    if (done >= most || Date.now() > until) break;
    done++;
    try {
      const total = await makeDay(day, slugs, store, { write });
      console.log(dayLine(day, total));
      failed += total.failed;
    } catch { console.log(`${day}: not made, a list, a slot file or its record could not be read or written`); failed++; }
  }
  console.log(`${done} days gone through, ${todo.size - done} left for later runs; ${store.gets.toLocaleString('en-US')} reads, ${store.puts} writes and ${store.lists} lists.`);
  if (failed) { console.error(`${failed} files or days not made: a recording couldn't be read or differs from its pack, or a file couldn't be saved whole. The next run goes through those days again.`); process.exitCode = 1; }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
