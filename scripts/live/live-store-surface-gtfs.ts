/**
 * Store a TTC surface GTFS zip for Live (CIV-278): the timetable whose trip numbers match the live vehicle feed (the
 * GTFS archive holds the TTC's other feed, which matches 0.1% of them). Writes gtfs/live/ttc-surface/<feed start>.zip
 * in the archive bucket, that prefix only.
 *   npx tsx scripts/live/live-store-surface-gtfs.ts <surfacegtfs.zip>
 *
 * CIV-6738 (Ryan, 2026-12-22): live-report-refresh.yml runs it by itself when the TTC starts a new timetable. Add-only: a
 * stored timetable is never replaced or deleted. One HEAD and one PUT, and the PUT carries If-None-Match, so R2 itself
 * refuses a key that already exists.
 */
import '../../shared/count-reads.mjs';
import '../../pipeline/loadEnv.js';
import { readFileSync } from 'node:fs';
import { HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { peekFeedDates } from '../../pipeline/feedDates.js';
import { assertKnownFlags } from '../../pipeline/cliFlags';

export const LIVE_SURFACE_PREFIX = 'gtfs/live/ttc-surface/';

/** "20260930" -> "gtfs/live/ttc-surface/2026-09-30.zip". */
export const surfaceKey = (feedStart: string) => `${LIVE_SURFACE_PREFIX}${feedStart.slice(0, 4)}-${feedStart.slice(4, 6)}-${feedStart.slice(6, 8)}.zip`;

const httpStatus = (e: unknown) => (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;

/** Adds `buf` at its key unless something is there already. `send` runs one S3 command (retried by the caller's client). */
export async function addSurfaceZip(buf: Buffer, bucket: string, send: (command: HeadObjectCommand | PutObjectCommand) => Promise<unknown>): Promise<{ key: string; stored: boolean }> {
  const dates = await peekFeedDates(buf);
  if (!dates.feedStart || !/^\d{8}$/.test(dates.feedStart)) throw new Error('the zip has no start date');
  const key = surfaceKey(dates.feedStart);
  try {
    await send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return { key, stored: false };
  } catch (e) { if (httpStatus(e) !== 404) throw e; }
  try {
    await send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: buf, ContentType: 'application/zip', IfNoneMatch: '*' }));
    return { key, stored: true };
  } catch (e) {
    if (httpStatus(e) === 412) return { key, stored: false }; // someone else stored it since the HEAD
    throw e;
  }
}

async function main() {
  assertKnownFlags(process.argv.slice(2), {}); // CIV-3017: a mistyped flag must not turn into a real write
  const [file] = process.argv.slice(2);
  if (!file) { console.error('usage: live-store-surface-gtfs.ts <surfacegtfs.zip>'); process.exit(2); }
  const buf = readFileSync(file);
  const { getR2Client, r2NoWrite, requireEnv, withR2Retries } = await import('../../pipeline/r2.js');
  if (r2NoWrite()) { console.log('live-store-surface: no-write mode, nothing stored'); return; }
  const client = getR2Client();
  const { key, stored } = await addSurfaceZip(buf, requireEnv('R2_ARCHIVE_BUCKET_NAME'), command => withR2Retries(() => client.send(command as PutObjectCommand)));
  console.log(stored ? `live-store-surface: stored ${key} (${(buf.length / 1e6).toFixed(1)} MB)` : `live-store-surface: ${key} is already stored; left as it is`);
}

if (process.argv[1]?.endsWith('live-store-surface-gtfs.ts')) {
  main().catch(err => { console.error(`live-store-surface: ${err instanceof Error ? err.message : err}`); process.exit(1); });
}
