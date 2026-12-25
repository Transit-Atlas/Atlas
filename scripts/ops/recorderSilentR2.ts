/**
 * CIV-5463 part B: the read-only R2 listings behind recorderSilent.ts. Reads only, with the read-only key the workflow
 * passes as R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY. Cheap in the normal case: one listing page per feed (the last 2 hours of keys, sizes from the listing; no object is read). Only a feed
 * with nothing in the last 2 hours gets its newest snapshot and its recent days listed, and only one that then looks silent
 * has its timetable read (CIV-7544).
 */
import { ListObjectsV2Command, type S3Client } from '@aws-sdk/client-s3';
import { getR2Client, r2GetArchiveBuffer, r2ListArchiveObjects } from '../../pipeline/r2.ts';
import { RECORDER_SLUGS } from '../../shared/liveAccess.ts';
import { LIVE_V2_BUCKET } from '../../shared/liveArchiveDay.ts';
import { liveRecorderFeed } from '../../shared/liveRecorderFeeds.ts';
import { LIVE_V2_PREFIX, liveSlotKey } from '../../shared/liveSlots.ts';
import { daysAfter } from '../../shared/routeMetrics.ts';
import { keySec } from '../../shared/liveArchiveDay.ts';
import { loadLiveAgencyConfig } from '../live/live-agency-config.ts';
import { MEASURE_BACK_SEC, RECORDER_SILENT_SEC, SERVICE_HOURS_DAYS, hasVehicles, noServiceLine, type ListedSnapshot, serviceHoursFromKeys, silentFeeds, type RecorderFeedState } from './recorderSilent.ts';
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

/** Whether the feed has a snapshot with vehicles at or after `sinceSec` (one listing page per UTC day in the span: 2 h is at most a few hundred keys). */
async function recordedSince(s3: S3Client, slug: string, sinceSec: number, nowSec: number): Promise<boolean> {
  for (let day = utcDay(sinceSec); day <= utcDay(nowSec); day = daysAfter(day, 1)) {
    const after = day === utcDay(sinceSec) ? liveSlotKey(slug, sinceSec - 1) : undefined;
    if ((await listKeys(s3, `${LIVE_V2_PREFIX}/${slug}/${day}/`, { startAfter: after })).some(hasVehicles)) return true;
  }
  return false;
}

/** The newest snapshot-with-vehicles time in today's or yesterday's UTC folder, or null. */
async function newestSnapshot(s3: S3Client, slug: string, nowSec: number): Promise<number | null> {
  for (const day of [utcDay(nowSec), utcDay(nowSec - 86400)]) {
    const secs = (await listKeys(s3, `${LIVE_V2_PREFIX}/${slug}/${day}/`)).filter(hasVehicles).map(o => keySec(o.key)).filter(Number.isFinite);
    if (secs.length) return Math.max(...secs);
  }
  return null;
}

/** The feed's recent snapshot keys, UTC folders covering its last SERVICE_HOURS_DAYS local days. */
async function recentKeys(s3: S3Client, slug: string, nowSec: number): Promise<ListedSnapshot[]> {
  const today = utcDay(nowSec);
  const days = Array.from({ length: SERVICE_HOURS_DAYS + 2 }, (_, i) => daysAfter(today, -(i + 1) + 1)); // today back SERVICE_HOURS_DAYS + 1 days
  return (await Promise.all(days.map(d => listKeys(s3, `${LIVE_V2_PREFIX}/${slug}/${d}/`)))).flat();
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
  const quiet: string[] = [];
  for (const slug of RECORDER_SLUGS) {
    if (!liveRecorderFeed(slug)) continue;
    if (!(await recordedSince(s3, slug, nowSec - RECORDER_SILENT_SEC, nowSec))) quiet.push(slug);
  }
  const states: RecorderFeedState[] = [];
  for (const slug of quiet) {
    const timeZone = loadLiveAgencyConfig(slug).timeZone;
    states.push({ slug, timeZone, newestSec: await newestSnapshot(s3, slug, nowSec), serviceHours: serviceHoursFromKeys(await recentKeys(s3, slug, nowSec), timeZone, nowSec) });
  }
  const looksSilent = new Set(silentFeeds(states, nowSec));
  const read: RecorderFeedState[] = [];
  for (const state of states) if (looksSilent.has(state.slug)) read.push(await withTimetable(state, nowSec));
  const silent = new Set(silentFeeds(read, nowSec));
  if (silent.size < read.length) console.log(noServiceLine(read.length - silent.size));
  return read.filter(f => silent.has(f.slug)).map(f => ({ slug: f.slug, newestSec: f.newestSec }));
}
