/**
 * CIV-5463 part B: the read-only R2 listings behind recorderSilent.ts. Reads only, with the read-only key the workflow
 * passes as R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY. Cheap in the normal case: one listing page per feed (the last 2 hours of keys, sizes from the listing; no object is read). Only a feed
 * with nothing in the last 2 hours gets its newest snapshot and its recent days listed, and only one that then looks silent
 * has its timetable read (CIV-7544).
 *
 * CIV-7607: in slot files a feed has no keys of its own, so its last 2 hours are read from the newest slot files themselves (a
 * dozen, then every one only when a feed has no vehicles in those), never from the recorder's hourly or daily lists, which come
 * later. The lists give the days before.
 *
 * CIV-6370: at night most feeds are quiet, so every check read all 240 slot files. A quiet feed is now first judged from the
 * recorder's own saved hours, which can only make it look silent for longer than it was: one that passes even so is fine.
 */
import { GetObjectCommand, ListObjectsV2Command, type S3Client } from '@aws-sdk/client-s3';
import { getR2Client, r2GetArchiveBuffer, r2ListArchiveObjects } from '../../pipeline/r2.ts';
import { RECORDER_SLUGS } from '../../shared/liveAccess.ts';
import { LIVE_V2_BUCKET } from '../../shared/liveArchiveDay.ts';
import { liveRecorderFeed } from '../../shared/liveRecorderFeeds.ts';
import { inSlotFiles, recentSlots, recordedSlots, seenInHour } from '../../shared/liveSlotFiles.ts';
import { LIVE_V2_PREFIX, liveSlotKey, slotsBack } from '../../shared/liveSlots.ts';
import { HOUR_SEC } from '../../shared/liveArchivePack.ts';
import { LIVE_RECORDER_DEFAULT_PACE_SEC } from '../../shared/rules/live.ts';
import { daysAfter } from '../../shared/routeMetrics.ts';
import { keySec } from '../../shared/liveArchiveDay.ts';
import { loadLiveAgencyConfig } from '../live/live-agency-config.ts';
import { EMPTY_SNAPSHOT_MAX_BYTES, MEASURE_BACK_SEC, RECORDER_SILENT_SEC, SERVICE_HOURS_DAYS, hasVehicles, noServiceLine, type ListedSnapshot, serviceHoursFromKeys, silentFeeds, type RecorderFeedState } from './recorderSilent.ts';
import { fitsLastVehicle, runsAt, scheduledSpans, type TimetableArchive } from './recorderTimetable.ts';

const utcDay = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);

async function listKeys(s3: S3Client, prefix: string, opts: { startAfter?: string; max?: number } = {}): Promise<ListedSnapshot[]> {
  const keys: ListedSnapshot[] = [];
  let token: string | undefined;
  do {
    const r = await s3.send(new ListObjectsV2Command({ Bucket: LIVE_V2_BUCKET, Prefix: prefix, StartAfter: opts.startAfter, MaxKeys: opts.max, ContinuationToken: token }));
    for (const o of r.Contents ?? []) keys.push({ key: o.Key!, size: o.Size ?? 0 });
    token = !opts.max && r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

/** An object's bytes, or null when there is none. */
const getter = (s3: S3Client) => async (key: string): Promise<Uint8Array | null> => {
  try { return await (await s3.send(new GetObjectCommand({ Bucket: LIVE_V2_BUCKET, Key: key }))).Body!.transformToByteArray(); }
  catch (e) { if ((e as { name?: string }).name === 'NoSuchKey') return null; throw e; }
};
/** Read first: a slot file every 9 minutes, a slot of every feed's pace (30, 60 and 90 seconds). */
const SAMPLE_SEC = 9 * 60;
type Recent = ReadonlyMap<string, readonly ListedSnapshot[]>;

/** Whether the feed has a snapshot with vehicles at or after `sinceSec`, in files of its own (one listing page per UTC day in the span: 2 h is at most a few hundred keys). */
async function recordedSince(s3: S3Client, slug: string, sinceSec: number, nowSec: number): Promise<boolean> {
  for (let day = utcDay(sinceSec); day <= utcDay(nowSec); day = daysAfter(day, 1)) {
    const after = day === utcDay(sinceSec) ? liveSlotKey(slug, sinceSec - 1) : undefined;
    if ((await listKeys(s3, `${LIVE_V2_PREFIX}/${slug}/${day}/`, { startAfter: after })).some(hasVehicles)) return true;
  }
  return false;
}

/**
 * Whether a feed quiet in the sample may be silent, from its saved hours alone: a few small reads. Never false for a feed the
 * full check would report. Its last vehicle is taken as the last one a saved hour holds, so no later than it was, and an hour
 * seen on any recent day counts as service, since the newest UTC folder, left out here, may hold the last evening.
 */
async function maySilent(s3: S3Client, slug: string, timeZone: string, nowSec: number, store: ReturnType<typeof getter>, days: Parameters<typeof recordedSlots>[4]): Promise<boolean> {
  const from = nowSec - MEASURE_BACK_SEC, thisHour = Math.floor(nowSec / HOUR_SEC) * HOUR_SEC;
  // Days from before slot files are listed, billed like writes: until every day it reads is in them, the full check alone lists them.
  if (!inSlotFiles(nowSec - (SERVICE_HOURS_DAYS + 2) * 86_400)) return true;
  let newest: number | null = null;
  for (let hour = thisHour - HOUR_SEC; hour > from - HOUR_SEC && newest == null; hour -= HOUR_SEC) {
    const seen = ((await seenInHour(store, slug, hour)) ?? []).filter(([, size]) => size > EMPTY_SNAPSHOT_MAX_BYTES);
    if (seen.length) newest = Math.max(...seen.map(([slot]) => slot));
  }
  if (newest == null) return true;
  const today = utcDay(nowSec);
  const before = await Promise.all(Array.from({ length: SERVICE_HOURS_DAYS + 1 }, (_, i) => dayOf(s3, slug, daysAfter(today, -i - 1), new Map(), days)));
  const serviceHours = serviceHoursFromKeys(before.flat(), timeZone, nowSec, 1);
  return silentFeeds([{ slug, timeZone, newestSec: newest, serviceHours }], nowSec).length > 0;
}

/** The feed's recordings in a UTC folder, with those the newest slot files hold. */
async function dayOf(s3: S3Client, slug: string, day: string, recent: Recent, days: Parameters<typeof recordedSlots>[4]): Promise<ListedSnapshot[]> {
  const saved = await recordedSlots(slug, day, prefix => listKeys(s3, prefix), getter(s3), days);
  const all = new Map(saved.map(o => [o.key, o]));
  for (const o of recent.get(slug) ?? []) if (o.key.includes(`/${day}/`)) all.set(o.key, o);
  return [...all.values()];
}

const R2_ARCHIVE: TimetableArchive = { list: r2ListArchiveObjects, get: r2GetArchiveBuffer };

/** The feed with its timetable read, or as it was (so the alert stays) when the timetable can't be read or doesn't fit the feed. */
export async function withTimetable(state: RecorderFeedState, nowSec: number, archive: TimetableArchive = R2_ARCHIVE): Promise<RecorderFeedState> {
  try {
    const from = Math.min(state.newestSec ?? nowSec, nowSec - MEASURE_BACK_SEC);
    const spans = await scheduledSpans(loadLiveAgencyConfig(state.slug), liveRecorderFeed(state.slug)!.routeFilterSource, from, nowSec, archive);
    return fitsLastVehicle(spans, state.newestSec) ? { ...state, runs: sec => runsAt(spans, sec) } : state;
  } catch {
    return state;
  }
}

/** The recorder feeds silent for 2 hours in service hours right now, with when each last recorded a vehicle. Throws when the listing fails. */
export async function silentRecorderFeeds(nowSec = Math.floor(Date.now() / 1000), s3: S3Client = getR2Client()): Promise<Array<{ slug: string; newestSec: number | null }>> {
  const since = nowSec - RECORDER_SILENT_SEC;
  // Wholly in slot files, no feed has files of its own to list: this runs every 15 minutes, and listings are billed like writes.
  const listOwn = !inSlotFiles(since);
  const sample = await recentSlots(slotsBack(nowSec, since, SAMPLE_SEC), getter(s3));
  let quiet: string[] = [];
  for (const slug of RECORDER_SLUGS) {
    if (!liveRecorderFeed(slug) || sample.get(slug)?.some(hasVehicles)) continue;
    if (!listOwn || !(await recordedSince(s3, slug, since, nowSec))) quiet.push(slug);
  }
  const dayLists: Parameters<typeof recordedSlots>[4] = new Map(), may: string[] = [];
  for (const slug of quiet) if (await maySilent(s3, slug, loadLiveAgencyConfig(slug).timeZone, nowSec, getter(s3), dayLists)) may.push(slug);
  quiet = may;
  if (!quiet.length) return [];
  const recent = await recentSlots(slotsBack(nowSec, since, LIVE_RECORDER_DEFAULT_PACE_SEC), getter(s3));
  quiet = quiet.filter(slug => !recent.get(slug)?.some(hasVehicles));
  const states: RecorderFeedState[] = [], today = utcDay(nowSec);
  for (const slug of quiet) {
    const timeZone = loadLiveAgencyConfig(slug).timeZone;
    // Today back SERVICE_HOURS_DAYS + 1 days: UTC folders covering the feed's last SERVICE_HOURS_DAYS local days.
    const byDay = await Promise.all(Array.from({ length: SERVICE_HOURS_DAYS + 2 }, (_, i) => dayOf(s3, slug, daysAfter(today, -i), recent, dayLists)));
    // The newest snapshot with vehicles in today's or yesterday's folder.
    const newest = byDay.slice(0, 2).map(keys => Math.max(...keys.filter(hasVehicles).map(o => keySec(o.key)).filter(Number.isFinite))).find(Number.isFinite) ?? null;
    states.push({ slug, timeZone, newestSec: newest, serviceHours: serviceHoursFromKeys(byDay.flat(), timeZone, nowSec) });
  }
  const looksSilent = new Set(silentFeeds(states, nowSec));
  const read: RecorderFeedState[] = [];
  for (const state of states) if (looksSilent.has(state.slug)) read.push(await withTimetable(state, nowSec));
  const silent = new Set(silentFeeds(read, nowSec));
  if (silent.size < read.length) console.log(noServiceLine(read.length - silent.size));
  return read.filter(f => silent.has(f.slug)).map(f => ({ slug: f.slug, newestSec: f.newestSec }));
}
