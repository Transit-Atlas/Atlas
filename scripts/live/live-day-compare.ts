/**
 * CIV-7845: whether the one file a finished day of Live recordings is kept in gives what the recordings and their hourly packs give, on
 * the real days. Asked before any second copy is deleted (CIV-7193). Reads only. The log is public: counts and dates, never an agency.
 *
 * - Every day file must still be the one its day's record checked, by the MD5 a listing gives: no file is opened for it.
 * - Every agency's recordings and minutes, on every day whose files are all checked, are counted from the day's record alone, as they
 *   will be when the recordings are gone, and from the recordings that are there now.
 * - Two days per agency, an old one and the newest, are read as every Live job reads them (mapArchiveDay), from the file and then as if there were none.
 * The file may hold more: a recording that came after its pack. Anything it lacks, and anything that could not be read, fails the run.
 * What it can't speak for (a day not finished, recordings with no file) is counted in the log: nothing of those may ever be deleted.
 *
 *   npx tsx scripts/live/live-day-compare.ts
 */
import { createHash } from 'node:crypto';
import { agencyDayCounts, type DayCountStore } from '../../mcp/liveDayCounts';
import { keySec, mapArchiveDay, type ArchiveDayStore } from '../../shared/liveArchiveDay';
import { dayHours, HOUR_SEC } from '../../shared/liveArchivePack';
import { DAY_RECORD_PREFIX, dayRecordKey, type DayRecord } from '../../shared/liveDayRecord';
import { recordedSlots } from '../../shared/liveSlotFiles';
import { LIVE_V2_PREFIX } from '../../shared/liveSlots';
import { daysAfter } from '../../shared/routeMetrics';
import { s3Text } from '../../shared/storedText';
import '../../shared/count-reads.mjs';
import { liveDayKey } from './liveDayFile';

export type Records = ReadonlyMap<string, DayRecord>;

/** Each agency's oldest day with a checked file, a whole one where it has one: a day the recorder joined part way is mostly the old recorder's files, which no day file holds. */
export function oldDayFileDays(records: Records): Map<string, string> {
  const out = new Map<string, { day: string; whole: boolean }>();
  for (const day of [...records.keys()].sort()) for (const [slug, { first }] of Object.entries(records.get(day)!.files)) {
    const whole = first !== undefined && first < dayHours(day)[0] + HOUR_SEC, had = out.get(slug);
    if (!had || (whole && !had.whole)) out.set(slug, { day, whole });
  }
  return new Map([...out].map(([slug, { day }]) => [slug, day]));
}

/** The days each agency is read on: its old one, and the newest with a file, which is kept the newer way (liveSlotFiles.ts). */
export function dayFilesToRead(records: Records): Array<[slug: string, day: string]> {
  const newest = new Map([...records.keys()].sort().flatMap(day => Object.keys(records.get(day)!.files).map(slug => [slug, day] as const)));
  return [...oldDayFileDays(records)].flatMap(([slug, day]): Array<[string, string]> => (newest.get(slug) === day ? [[slug, day]] : [[slug, day], [slug, newest.get(slug)!]]));
}

/** The day files that are not there, or are not the bytes their record checked. `md5s` is each stored file's, by key, from a listing. */
export const filesNotAsChecked = (records: Records, md5s: ReadonlyMap<string, string | null>): number =>
  [...records].flatMap(([day, { files }]) => Object.entries(files).filter(([slug, f]) => md5s.get(liveDayKey(slug, day)) !== f.md5)).length;

export interface DayCompared { /** Snapshots read both ways. */ same: number; /** Only from the file. */ more: number; /** Only from the packs and recordings. */ lost: number; /** The same snapshots, in another order. */ reordered: boolean; /** The file, or an hour of it, could not be read, so the packs were. */ notFromFile: boolean; /** A pack or a recording that could not be read: the two sides say nothing about it. */ unread: boolean }
/** Whether a day's file gave everything. Nothing read the same is no proof of anything. */
export const dayIsWhole = (c: DayCompared): boolean => c.same > 0 && !c.lost && !c.reordered && !c.notFromFile && !c.unread;

/** One agency's day, read from its file and read without it. */
export async function compareDayFile(slug: string, day: string, v1Prefix: string, store: ArchiveDayStore): Promise<DayCompared> {
  const read = (from: ArchiveDayStore) => mapArchiveDay(slug, day, v1Prefix, from, snap => createHash('md5').update(JSON.stringify(snap)).digest('hex'));
  const file = await read(store), packs = await read({ ...store, getDay: undefined });
  const left = new Map<string, number>();
  for (const s of packs.results) left.set(s, (left.get(s) ?? 0) + 1);
  let same = 0;
  for (const s of file.results) { const n = left.get(s) ?? 0; if (n) { left.set(s, n - 1); same++; } }
  const more = file.results.length - same, lost = packs.results.length - same;
  return {
    same, more, lost,
    reordered: !more && !lost && file.results.some((s, i) => s !== packs.results[i]),
    notFromFile: file.gets.packs + file.gets.packErrors + file.gets.singles > 0,
    // A snapshot stored damaged fails on both sides alike; one more on either side was lost, or never compared.
    unread: packs.gets.packErrors > 0 || file.failed !== packs.failed,
  };
}

export interface CountsCompared { same: number; more: number; fewer: number; /** Agency days whose file holds fewer recordings than are stored. */ short: number; /** Agency days with recordings and no file: their recordings are the only copy. */ noFile: number }

/** Each agency's recordings and minutes on the checked days, from the records alone and from what is stored now. */
export async function compareDayCounts(slugs: readonly string[], records: Records, today: string, storeOf: (slug: string) => DayCountStore): Promise<CountsCompared> {
  const out: CountsCompared = { same: 0, more: 0, fewer: 0, short: 0, noFile: 0 }, days = [...records.keys()].sort();
  if (!days.length) return out;
  // Counted from the first checked day on: the day before it stands in for a count already kept.
  const saved = { [daysAfter(days[0], -1)]: 1 }, dayLists = new Map(), noLists = new Map(), dayRecords = { list: null, days: new Map() };
  const keys = days.map(d => dayRecordKey(d, true)), texts = new Map(days.map(d => [dayRecordKey(d, true), JSON.stringify(records.get(d))]));
  for (const slug of slugs) {
    const stored = storeOf(slug), base = { slug, onRecorder: true, today, saved };
    // The agency's folder is listed once, for the minutes and for the recordings.
    const own = await stored.listV2(`${LIVE_V2_PREFIX}/${slug}/`, `${LIVE_V2_PREFIX}/${slug}/${daysAfter(days[0], -1)}/~`);
    const store: DayCountStore = { ...stored, listV2: async prefix => own.filter(k => k.startsWith(prefix)) };
    const v1 = new Map<string, Promise<string[]>>();
    const listV1: DayCountStore['listV1'] = (prefix, after) => v1.get(prefix) ?? v1.set(prefix, store.listV1(prefix, after)).get(prefix)!;
    const now = await agencyDayCounts({ ...base, dayLists, store: { ...store, listV1, listV2: async (prefix, after) => (prefix === DAY_RECORD_PREFIX ? [] : store.listV2(prefix, after)) } });
    const gone = await agencyDayCounts({ ...base, dayLists: noLists, dayRecords, store: { listV1, listV2: async prefix => (prefix === DAY_RECORD_PREFIX ? keys : []), getV2: async key => texts.get(key) ?? null } });
    for (const day of days) {
      const was = now.get(day) ?? 0, is = gone.get(day) ?? 0;
      const file = records.get(day)!.files[slug];
      if (!file) { if (was) out.noFile++; continue; }
      const recorded = await recordedSlots(slug, day, async prefix => own.filter(k => k.startsWith(prefix)).map(key => ({ key, size: 0 })), store.getV2, dayLists);
      if (file.snapshots < new Set([...recorded.map(r => r.key), ...own.filter(k => k.startsWith(`${LIVE_V2_PREFIX}/${slug}/${day}/`))].map(keySec)).size) out.short++;
      if (is === was) out.same++; else if (is > was) out.more++; else out.fewer++;
    }
  }
  return out;
}

async function main(): Promise<void> {
  await import('../../pipeline/loadEnv.js');
  const { GetObjectCommand, ListObjectsV2Command } = await import('@aws-sdk/client-s3');
  const { getR2Client } = await import('../../pipeline/r2.js');
  const { s3ArchiveDayStore } = await import('./liveArchiveStore');
  const { dayRecordKeys } = await import('../../shared/liveDayRecord');
  const { LIVE_DAY_PREFIX } = await import('./liveDayFile');
  const { RECORDER_SLUGS } = await import('../../shared/liveAccess');
  const { LIVE_V2_BUCKET } = await import('../../shared/liveArchiveDay');
  const { DEFAULT_LIVE_ARCHIVE_BUCKET, LIVE_ARCHIVE_BUCKET_BY_SLUG } = await import('../../shared/rules/live');
  const client = getR2Client(), v1Bucket = (slug: string) => LIVE_ARCHIVE_BUCKET_BY_SLUG[slug] ?? DEFAULT_LIVE_ARCHIVE_BUCKET;
  const listed = async (Bucket: string, Prefix: string, StartAfter?: string): Promise<Array<{ key: string; md5: string | null }>> => {
    const keys: Array<{ key: string; md5: string | null }> = [];
    let ContinuationToken: string | undefined;
    do {
      const r = await client.send(new ListObjectsV2Command({ Bucket, Prefix, StartAfter, ContinuationToken }));
      for (const o of r.Contents ?? []) keys.push({ key: o.Key!, md5: /^"?([0-9a-f]{32})"?$/.exec(o.ETag ?? '')?.[1] ?? null });
      ContinuationToken = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (ContinuationToken);
    return keys;
  };
  const list = async (bucket: string, prefix: string, startAfter?: string) => (await listed(bucket, prefix, startAfter)).map(o => o.key);
  const text = async (Key: string): Promise<string | null> => {
    try { return await s3Text(await client.send(new GetObjectCommand({ Bucket: LIVE_V2_BUCKET, Key }))); }
    catch (e) { if ((e as { name?: string }).name === 'NoSuchKey') return null; throw e; }
  };

  const all = dayRecordKeys(await list(LIVE_V2_BUCKET, DAY_RECORD_PREFIX)), records = new Map<string, DayRecord>();
  // A day not finished yet is gone through again by the next run, so it says nothing here.
  for (const [day, key] of all) if (key === dayRecordKey(day, true)) records.set(day, JSON.parse((await text(key))!) as DayRecord);
  // Those recorded now too, so one with recordings and no file is counted.
  const toRead = dayFilesToRead(records), slugs = [...new Set([...RECORDER_SLUGS, ...toRead.map(([slug]) => slug), ...[...records.values()].flatMap(r => r.noFile)])];
  console.log(`${records.size} days whose files are all checked, ${all.size - records.size} not finished and not looked at; ${slugs.length} agencies.`);
  if (!toRead.length) { console.error('Nothing to compare.'); process.exitCode = 1; return; }

  const changed = filesNotAsChecked(records, new Map((await listed(LIVE_V2_BUCKET, LIVE_DAY_PREFIX)).map(o => [o.key, o.md5])));
  console.log(`${[...records.values()].reduce((n, r) => n + Object.keys(r.files).length, 0)} day files, ${changed} missing or not as they were checked.`);
  let bad = 0;
  for (const [slug, day] of toRead) {
    const c = await compareDayFile(slug, day, `positions/${slug}/${day}/`, s3ArchiveDayStore(client, v1Bucket(slug)));
    const wrong = !dayIsWhole(c);
    if (wrong) bad++;
    console.log(`${day}: ${wrong ? 'NOT THE SAME' : 'ok'}: ${c.same.toLocaleString('en-US')} snapshots the same, ${c.more} only in the file, ${c.lost} missing from it${c.reordered ? ', in another order' : ''}${c.notFromFile ? ', not all read from the file' : ''}${c.unread ? ', a pack or recording could not be read' : ''}`);
  }
  const n = await compareDayCounts(slugs, records, new Date().toISOString().slice(0, 10), slug => ({
    listV1: (prefix, after) => list(v1Bucket(slug), prefix, after), listV2: (prefix, after) => list(LIVE_V2_BUCKET, prefix, after), getV2: text,
  }));
  console.log(`Minutes recorded, by agency and day: ${n.same} the same from the record alone, ${n.more} more, ${n.fewer} fewer. ${n.short} files hold fewer recordings than are stored. ${n.noFile} agency days have recordings and no file.`);
  if (changed || bad || n.fewer || n.short || !n.same) { console.error('Not everything is as the recordings give it: delete no second copy.'); process.exitCode = 1; }
}

// An error's own words can hold a file's name, and so an agency's.
if (import.meta.url === `file://${process.argv[1]}`) await main().catch((e: unknown) => { console.error(`Stopped, a list or a file could not be read (${(e as { name?: string }).name ?? 'error'}): nothing is proven.`); process.exitCode = 1; });
