/**
 * CIV-5823: the lasting trip record (shared/liveTripRecord.ts): one gzipped file per agency per complete service date.
 *
 *   build   npx tsx scripts/live/live-trip-record.ts build --slug <agency> --obs <out dir> --out <dir> --failed <analyze-failed.txt> [--through <date>] [--fetch <fetch report>] [--match <timetable report>] [--notes <file>] [--again true]
 *           Reads <obs dir>/<agency>-<route>-obs.json (live-analyze.sh with LIVE_TRIP_RECORD=1), writes <dir>/trips/<agency>/<date>.json.gz
 *           for each complete date whose key is not in R2 yet (read-only keys; with none, every date), and prints counts and sizes.
 *           A saved day is never written again, so it builds nothing when any route's analysis failed (--failed, live-analyze.sh's
 *           list), and never a day whose service hasn't ended in the agency's own time zone (CIV-7398). --again builds saved days too,
 *           for scripts/live/live-trip-replace.ts to compare with what is saved.
 *   upload  npx tsx scripts/live/live-trip-record.ts upload --slug <agency> --from <dir>
 *           Writes those files to atlas-live, never over an existing key. Does nothing but print while LIVE_TRIP_RECORD_WRITES is false.
 *
 * Only `upload` ever writes to R2, and only with the write keys (R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY).
 */
import '../../shared/count-reads.mjs';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { DEFAULT_LIVE_ARCHIVE_BUCKET, LIVE_ARCHIVE_KEPT_DAYS, LIVE_TRIP_RECORD_IN_REPORT_REFRESH, LIVE_TRIP_RECORD_ON_HOLD, LIVE_RAW_KEPT_DAYS, LIVE_TRIP_RECORD_PREFIX, LIVE_TRIP_RECORD_WRITES, LIVE_WINDOW_DAYS } from '../../shared/rules/live';
import { dayLeftOut } from './tripRecordDaysLeftOut.js';
import { backfillWindows, windowsLeft, buildTripRecords, setAsideByDate, setAsideWithoutTrips, tripRecordKey, writeTripRecords, type ObsFile, type RouteSetAside, type SetAsideReport, type TripRecordSink } from '../../shared/liveTripRecord';
import { liveArchiveClient } from '../../shared/liveArchive';
import { LIVE_ARCHIVE_SLUGS, RECORDER_SLUGS } from '../../shared/liveAccess';
import { localDate, localHour, serviceDateAtLocal } from '../../shared/liveAgencyConfig';
import { loadLiveAgencyConfig } from './live-agency-config';
import { r2ReadClient } from '../../shared/r2ReadClient';

const notFound = (e: unknown) => { const x = e as { name?: string; $metadata?: { httpStatusCode?: number } }; return x.name === 'NotFound' || x.name === 'NoSuchKey' || x.$metadata?.httpStatusCode === 404; };

/** A sink over an S3 client: HEAD for exists, PUT with If-None-Match so even a race cannot overwrite. */
export function s3Sink(client: S3Client, bucket: string): TripRecordSink {
  return {
    async exists(Key) {
      try { await client.send(new HeadObjectCommand({ Bucket: bucket, Key })); return true; } catch (e) { if (notFound(e)) return false; throw e; }
    },
    async put(Key, Body) {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key, Body, ContentType: 'application/json', ContentEncoding: 'gzip', IfNoneMatch: '*' }));
    },
  };
}

/** The agencies the daily trip-record workflow covers besides the TTC (which live-report-refresh.yml covers): every recorder agency Live analyses. */
export const tripRecordAgencies = (): string[] => RECORDER_SLUGS.filter(s => !LIVE_TRIP_RECORD_IN_REPORT_REFRESH.includes(s) && !LIVE_TRIP_RECORD_ON_HOLD.includes(s) && LIVE_ARCHIVE_SLUGS.includes(s));

/** CIV-7398: the agency's last service date that is over: its day ends at 6 AM local (or later, where the agency's does), not at midnight UTC. */
export function lastFinishedDate(slug: string, nowMs: number): string {
  const { timeZone, serviceDayEndHour } = loadLiveAgencyConfig(slug);
  const running = serviceDateAtLocal(localDate(nowMs, timeZone), localHour(nowMs, timeZone), serviceDayEndHour);
  return new Date(Date.parse(`${running}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
}

/** The routes live-analyze.sh could not analyse. The file is there after every analysis, empty when all worked; a missing one throws. */
const failedRoutes = (path: string) => [...new Set(readFileSync(path, 'utf8').split('\n').map(r => r.trim()).filter(Boolean))].sort();

const mb = (n: number) => `${(n / 1e6).toFixed(1)} MB`;

export async function build(agency: string, obsDir: string, outDir: string, through: string | undefined, sink: Pick<TripRecordSink, 'exists'> | null, from?: string, setAside?: ReadonlyMap<string, readonly RouteSetAside[]>, leftOut: ReadonlySet<string> = new Set()) {
  const notes: string[] = [];
  const files = readdirSync(obsDir).filter(f => f.startsWith(`${agency}-`) && f.endsWith('-obs.json')).sort();
  const obs = files.map(f => JSON.parse(readFileSync(join(obsDir, f), 'utf8')) as ObsFile).filter(o => o.schema === 2 && o.agency === agency);
  const records = buildTripRecords(obs, through, from, setAside && new Map([...setAside].map(([date, routes]) => [date, routes.map(r => r.route)] as const)));
  const finished = lastFinishedDate(agency, Date.now());
  let made = 0, bytes = 0, existing = 0, aside = 0;
  for (const [date, day] of records) {
    if (leftOut.has(date)) { console.log(`${agency} ${date}: left out, its service is in no published timetable`); continue; }
    if (date > finished) { console.log(`${agency} ${date}: still running, left for a later run`); continue; }
    if (sink && await sink.exists(tripRecordKey(agency, date))) { existing++; continue; }
    const missing = setAsideWithoutTrips(day);
    if (missing.length) throw new Error(`trip record ${agency}: ${date} sets aside ${missing.join(' ')}, whose trips are not in the analysis; no day built`);
    for (const r of setAside?.get(date) ?? []) notes.push(`${agency}, ${date}: route ${r.route} ${r.total - r.matched} of its ${r.total} trips are not in the timetable, and were saved without lateness`);
    if (day.routesSetAside) aside++;
    const gz = gzipSync(JSON.stringify(day));
    // While writes are off, nothing is saved even locally: the TTC job hands these files on as a run artifact, and the public
    // repo's run artifacts carry counts only (#1811). Sizes are still counted for the report.
    if (LIVE_TRIP_RECORD_WRITES) {
      const path = join(outDir, tripRecordKey(agency, date));
      mkdirSync(join(path, '..'), { recursive: true });
      writeFileSync(path, gz);
    }
    made++; bytes += gz.length;
    console.log(`${agency} ${date}: ${day.trips.length} trips, ${day.unmatched.length} unmatched runs, ${mb(gz.length)}`);
  }
  console.log(`trip record ${agency}: ${obs.length} routes read, ${records.size} complete dates, ${existing} already recorded, ${made} built (${mb(bytes)})${aside ? `, ${aside} with a route set aside` : ''}`);
  return { made, bytes, notes };
}

export async function upload(agency: string, fromDir: string) {
  const dir = resolve(fromDir, LIVE_TRIP_RECORD_PREFIX, agency);
  let names: string[] = [];
  try { names = readdirSync(dir).filter(f => f.endsWith('.json.gz')).sort(); } catch { /* nothing built */ }
  const files = new Map(names.map(n => [n.replace(/\.json\.gz$/, ''), readFileSync(join(dir, n))] as const));
  const size = names.reduce((a, n) => a + statSync(join(dir, n)).size, 0);
  if (!LIVE_TRIP_RECORD_WRITES) { console.log(`trip record ${agency}: writes are OFF (LIVE_TRIP_RECORD_WRITES); ${files.size} files, ${mb(size)}, nothing written to R2`); return; }
  const accountId = process.env.R2_ACCOUNT_ID, accessKeyId = process.env.R2_ACCESS_KEY_ID, secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!accountId || !accessKeyId || !secretAccessKey) throw new Error('upload needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY (the write keys)');
  const report = await writeTripRecords(files, agency, s3Sink(r2ReadClient(accountId, accessKeyId, secretAccessKey), DEFAULT_LIVE_ARCHIVE_BUCKET));
  console.log(`trip record ${agency}: ${report.written.length} written, ${report.skipped.length} already there (${mb(size)} offered)`);
}

async function main() {
  const [mode, ...rest] = process.argv.slice(2);
  await import('../../pipeline/loadEnv.js');
  if (mode === 'windows') {
    // One line per backfill window, newest first: "<through date> <days>", or "<through date> saved" where every day of it is saved. A window is at most the report's window tools' longest.
    // An agency with its own report run (the TTC) goes a week at a time: its 220 routes take about 25 minutes a week, and eight weeks of its positions at once is more than the runner holds.
    const at = rest.indexOf('--slug'), slug = at < 0 ? '' : rest[at + 1] ?? '';
    if (!slug) throw new Error('windows needs --slug <agency slug>');
    const chunk = LIVE_TRIP_RECORD_IN_REPORT_REFRESH.includes(slug) ? LIVE_WINDOW_DAYS : LIVE_ARCHIVE_KEPT_DAYS;
    const client = liveArchiveClient(), sink = client ? s3Sink(client, DEFAULT_LIVE_ARCHIVE_BUCKET) : null;
    const windows = backfillWindows(lastFinishedDate(slug, Date.now()), LIVE_RAW_KEPT_DAYS + LIVE_ARCHIVE_KEPT_DAYS, chunk);
    const left = sink ? await windowsLeft(windows, async d => dayLeftOut(slug, d) != null || await sink.exists(tripRecordKey(slug, d))) : windows;
    for (const w of windows) console.log(`${w.through} ${left.includes(w) ? w.days : 'saved'}`);
    return;
  }
  if (mode === 'agencies') { console.log(tripRecordAgencies().join(',')); return; }
  const args: Record<string, string> = {};
  for (let i = 0; i < rest.length; i++) if (rest[i].startsWith('--')) args[rest[i].slice(2)] = rest[++i] ?? '';
  if (mode !== 'windows' && mode !== 'agencies' && (!args.slug || !/^[a-z0-9-]+$/.test(args.slug))) throw new Error('give --slug <agency slug>');
  if (mode === 'build') {
    if (!args.obs || !args.out || !args.failed) throw new Error('build needs --obs <dir>, --out <dir> and --failed <analyze-failed.txt>');
    const failed = failedRoutes(resolve(args.failed));
    if (failed.length) throw new Error(`trip record ${args.slug}: no day built, because ${failed.length} routes were not analysed (${failed.join(' ')}); the next run that analyses them all builds these days`);
    if (args.through && !/^\d{4}-\d{2}-\d{2}$/.test(args.through)) throw new Error('--through must be YYYY-MM-DD');
    // --fetch <fetch.json>: the days the fetch read, so nothing before the first of them is saved.
    const from = args.fetch ? (JSON.parse(readFileSync(resolve(args.fetch), 'utf8')) as { days: { day: string }[] }).days.map(d => d.day).sort()[0] : undefined;
    // --match <timetable-match.json> (live-gtfs-for-window.ts --report): each day's routes set aside, which its file then names.
    const report = args.match ? JSON.parse(readFileSync(resolve(args.match), 'utf8')) as SetAsideReport : undefined;
    const setAside = report && setAsideByDate(report), leftOut = new Set(report?.days.filter(d => d.leftOut).map(d => d.date));
    const client = args.again ? null : liveArchiveClient();
    const { notes } = await build(args.slug, resolve(args.obs), resolve(args.out), args.through, client ? s3Sink(client, DEFAULT_LIVE_ARCHIVE_BUCKET) : null, from, setAside, leftOut);
    // --notes <file>: what the private issue says of these days, once they are saved (live-trip-record.sh).
    if (args.notes) writeFileSync(resolve(args.notes), notes.map(n => `${n}\n`).join(''));
  } else if (mode === 'upload') {
    if (!args.from) throw new Error('upload needs --from <dir>');
    await upload(args.slug, args.from);
  } else throw new Error('first argument is build or upload');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
