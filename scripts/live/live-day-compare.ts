/**
 * CIV-7845: whether the one file a finished day of Live recordings is kept in gives what the recordings and their hourly packs give, on
 * the real days. Asked before any second copy is deleted (CIV-7193). Reads only. The log is public: counts and dates, never an agency.
 *
 * - One old day per agency is read as every Live job reads it (mapArchiveDay), from its file and then as if it had none.
 * - Every agency's minutes recorded, on every day whose files are all checked, are counted from the day's record alone, as they will be
 *   when the recordings are gone, and from the recordings that are there now.
 * The file may hold more: a recording that came after its pack. Anything it lacks fails the run.
 *
 *   npx tsx scripts/live/live-day-compare.ts
 */
import { createHash } from 'node:crypto';
import { agencyDayCounts, type DayCountStore } from '../../mcp/liveDayCounts';
import { mapArchiveDay, type ArchiveDayStore } from '../../shared/liveArchiveDay';
import { dayHours, HOUR_SEC } from '../../shared/liveArchivePack';
import { DAY_RECORD_PREFIX, dayRecordKey, type DayRecord } from '../../shared/liveDayRecord';
import { daysAfter } from '../../shared/routeMetrics';

export type Records = ReadonlyMap<string, DayRecord>;

/** Each agency's oldest day with a checked file, a whole one where it has one: a day the recorder joined part way is mostly the old recorder's files, which no day file holds. */
export function oldDays(records: Records): Map<string, string> {
  const out = new Map<string, { day: string; whole: boolean }>();
  for (const day of [...records.keys()].sort()) for (const [slug, { first }] of Object.entries(records.get(day)!.files)) {
    const whole = first !== undefined && first < dayHours(day)[0] + HOUR_SEC, had = out.get(slug);
    if (!had || (whole && !had.whole)) out.set(slug, { day, whole });
  }
  return new Map([...out].map(([slug, { day }]) => [slug, day]));
}

export interface DayCompared { /** Snapshots read both ways. */ same: number; /** Only from the file. */ more: number; /** Only from the packs and recordings. */ lost: number; /** The same snapshots, in another order. */ reordered: boolean; /** The file, or an hour of it, could not be read, so the packs were. */ notFromFile: boolean }

/** One agency's day, read from its file and read without it. */
export async function compareDay(slug: string, day: string, v1Prefix: string, store: ArchiveDayStore): Promise<DayCompared> {
  const read = (from: ArchiveDayStore) => mapArchiveDay(slug, day, v1Prefix, from, snap => createHash('md5').update(JSON.stringify(snap)).digest('hex'));
  const file = await read(store), packs = await read({ ...store, getDay: undefined });
  const left = new Map<string, number>();
  for (const s of packs.results) left.set(s, (left.get(s) ?? 0) + 1);
  let same = 0;
  for (const s of file.results) { const n = left.get(s) ?? 0; if (n) { left.set(s, n - 1); same++; } }
  const more = file.results.length - same, lost = packs.results.length - same;
  return {
    same, more, lost: lost + Math.max(0, file.failed - packs.failed),
    reordered: !more && !lost && file.results.some((s, i) => s !== packs.results[i]),
    notFromFile: file.gets.packs + file.gets.packErrors + file.gets.singles > 0,
  };
}

export interface CountsCompared { same: number; more: number; fewer: number; /** Agency days with recordings and no file: their recordings are the only copy. */ noFile: number }

/** Each agency's minutes on the checked days, from the records alone and from what is stored now. */
export async function compareCounts(slugs: readonly string[], records: Records, today: string, storeOf: (slug: string) => DayCountStore): Promise<CountsCompared> {
  const out: CountsCompared = { same: 0, more: 0, fewer: 0, noFile: 0 }, days = [...records.keys()].sort();
  if (!days.length) return out;
  // Counted from the first checked day on: the day before it stands in for a count already kept.
  const saved = { [daysAfter(days[0], -1)]: 1 }, dayLists = new Map(), noLists = new Map(), dayRecords = { list: null, days: new Map() };
  const keys = days.map(d => dayRecordKey(d, true)), texts = new Map(days.map(d => [dayRecordKey(d, true), JSON.stringify(records.get(d))]));
  for (const slug of slugs) {
    const store = storeOf(slug), base = { slug, onRecorder: true, today, saved };
    const v1 = new Map<string, Promise<string[]>>();
    const listV1: DayCountStore['listV1'] = (prefix, after) => v1.get(prefix) ?? v1.set(prefix, store.listV1(prefix, after)).get(prefix)!;
    const now = await agencyDayCounts({ ...base, dayLists, store: { ...store, listV1, listV2: async (prefix, after) => (prefix === DAY_RECORD_PREFIX ? [] : store.listV2(prefix, after)) } });
    const gone = await agencyDayCounts({ ...base, dayLists: noLists, dayRecords, store: { listV1, listV2: async prefix => (prefix === DAY_RECORD_PREFIX ? keys : []), getV2: async key => texts.get(key) ?? null } });
    for (const day of days) {
      const was = now.get(day) ?? 0, is = gone.get(day) ?? 0;
      if (!records.get(day)!.files[slug]) { if (was) out.noFile++; continue; }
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
  const { LIVE_V2_BUCKET } = await import('../../shared/liveArchiveDay');
  const { DEFAULT_LIVE_ARCHIVE_BUCKET, LIVE_ARCHIVE_BUCKET_BY_SLUG } = await import('../../shared/rules/live');
  const client = getR2Client(), v1Bucket = (slug: string) => LIVE_ARCHIVE_BUCKET_BY_SLUG[slug] ?? DEFAULT_LIVE_ARCHIVE_BUCKET;
  const list = async (Bucket: string, Prefix: string, StartAfter?: string): Promise<string[]> => {
    const keys: string[] = [];
    let ContinuationToken: string | undefined;
    do {
      const r = await client.send(new ListObjectsV2Command({ Bucket, Prefix, StartAfter, ContinuationToken }));
      for (const o of r.Contents ?? []) keys.push(o.Key!);
      ContinuationToken = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (ContinuationToken);
    return keys;
  };
  const text = async (Key: string): Promise<string | null> => {
    try { return await (await client.send(new GetObjectCommand({ Bucket: LIVE_V2_BUCKET, Key }))).Body!.transformToString(); }
    catch (e) { if ((e as { name?: string }).name === 'NoSuchKey') return null; throw e; }
  };

  const all = dayRecordKeys(await list(LIVE_V2_BUCKET, DAY_RECORD_PREFIX)), records = new Map<string, DayRecord>();
  // A day not finished yet is gone through again by the next run, so it says nothing here.
  for (const [day, key] of all) if (key === dayRecordKey(day, true)) records.set(day, JSON.parse((await text(key))!) as DayRecord);
  const old = oldDays(records), slugs = [...old.keys()];
  console.log(`${records.size} days whose files are all checked, ${all.size - records.size} not finished; ${slugs.length} agencies.`);
  if (!slugs.length) { console.error('Nothing to compare.'); process.exitCode = 1; return; }

  let bad = 0;
  for (const [slug, day] of old) {
    const c = await compareDay(slug, day, `positions/${slug}/${day}/`, s3ArchiveDayStore(client, v1Bucket(slug)));
    const wrong = c.lost > 0 || c.reordered || c.notFromFile || !(c.same + c.more);
    if (wrong) bad++;
    console.log(`${day}: ${wrong ? 'NOT THE SAME' : 'ok'}: ${c.same.toLocaleString('en-US')} snapshots the same, ${c.more} only in the file, ${c.lost} missing from it${c.reordered ? ', in another order' : ''}${c.notFromFile ? ', not all read from the file' : ''}`);
  }
  const n = await compareCounts(slugs, records, new Date().toISOString().slice(0, 10), slug => ({
    listV1: (prefix, after) => list(v1Bucket(slug), prefix, after), listV2: (prefix, after) => list(LIVE_V2_BUCKET, prefix, after), getV2: text,
  }));
  console.log(`Minutes recorded, by agency and day: ${n.same} the same from the record alone, ${n.more} more, ${n.fewer} fewer. ${n.noFile} agency days have recordings and no file.`);
  if (bad || n.fewer) { console.error(`${bad} agencies' old day and ${n.fewer} day counts are not what the recordings give: delete no second copy.`); process.exitCode = 1; }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
