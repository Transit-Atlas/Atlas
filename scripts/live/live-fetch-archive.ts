/**
 * Copy archived vehicle positions from R2 into the
 * local Live data folder (archive/ for the TTC, archive-<slug>/ for any other agency), one file per route and day,
 * for every route at once. An agency on the cloud recorder is read from its v2 snapshots, the v1 archive (atlas-live
 * positions/, unless LIVE_ARCHIVE_BUCKET_BY_SLUG gives the agency its own bucket) only before them (CIV-2217,
 * shared/liveArchiveDay.ts). Each snapshot holds the whole network, so keeping every route costs the same download as
 * keeping one (the old one-route fetcher in ../_live-data/fetch-archive.mts dropped the rest).
 *
 *   npx tsx scripts/live/live-fetch-archive.ts --days 2026-10-01,2026-10-02 [--routes all|504,505] [--agency ttc] [--concurrency 12] [--force]
 *   npx tsx scripts/live/live-fetch-archive.ts --from 2026-09-30 --to 2026-10-14
 *   npx tsx scripts/live/live-fetch-archive.ts --days 8 --out <dir> [--routes 501,503] [--prune]
 *
 * Timezone and service-day end come from the agency (shared/liveAgencyConfig.ts); the TTC's are used below as the example.
 * --days N (a bare number) means the last N Toronto service dates before today. Archive folders are UTC dates and a
 * service date runs to 6 a.m. Toronto the next morning (past midnight UTC), so this fetches the UTC folders from N
 * days ago up to today; today's folder is cut at the end of yesterday's service and never marked done, so the next
 * run fetches it again in full. --prune deletes day files outside that window (the nightly job's cache stays small).
 *
 * Writes <--out, or LIVE_DATA/archive, or ../_live-data/archive>/<route>-<day>.jsonl, the format scripts/live/live-segment-delay.ts reads:
 * one line per snapshot, {"ts": capturedAt, "v": [[vehicleId, tripId, lat, lon, positionTime, bearing, speed], ...]}.
 * A day is skipped only when its marker (archive/.<agency>-<day>.all, or .<agency>-<day>.<routes hash> for a --routes
 * list) exists, unless --force; files without a marker are fetched again, because they may be a day that was cut at
 * 6 a.m. while it was still filling. A marker is written only for a complete UTC day with no failed snapshots.
 * Snapshots that could not be read are counted per day; when any day loses more than --max-failed-share of its
 * snapshots (default 2%) the run exits 1 after every day is fetched. --report <file> writes the per-day counts.
 * Read-only on R2. Needs the R2
 * keys in .env.local. Heavy on the network (about 1,400 snapshots a day): run it during the day, one copy at a time.
 */
import '../../shared/count-reads.mjs';
import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { createHash } from 'crypto';
import { liveArchiveClient } from '../../shared/liveArchive';
import { DEFAULT_SERVICE_DAY_END_HOUR, localDate, localServiceStart } from '../../shared/liveAgencyConfig';
import { daysAfter } from '../../shared/routeMetrics';
import { loadLiveAgencyConfig } from './live-agency-config';
import { addArchiveGets, archiveGetsText, mapArchiveDay, noArchiveGets } from '../../shared/liveArchiveDay';
import { s3ArchiveDayStore } from './liveArchiveStore';

/** Toronto calendar date (YYYY-MM-DD) at an instant (the TTC default of localDate). */
export function torontoDate(ms: number): string {
  return localDate(ms, 'America/Toronto');
}

/** Epoch seconds of 6 a.m. Toronto on a date, the end of the previous service date (the analysis's day boundary, CIV-5478). */
export function torontoServiceStart(day: string): number {
  return localServiceStart(day, 'America/Toronto', DEFAULT_SERVICE_DAY_END_HOUR);
}

/** Where a service date ends, in the agency's own time (6 a.m. local, shared/serviceDay.ts). */
export interface ServiceClock { timeZone: string; serviceDayEndHour: number }
const TORONTO_CLOCK: ServiceClock = { timeZone: 'America/Toronto', serviceDayEndHour: DEFAULT_SERVICE_DAY_END_HOUR };

/**
 * The UTC archive folders that cover the last `n` local service dates before the local date of `nowMs`: from n days
 * back to today. The last one (today) is still filling, so it carries a cut: keep snapshots before the end of
 * yesterday's service (6 a.m. local).
 */
export function serviceWindowFolders(n: number, nowMs: number, clock: ServiceClock = TORONTO_CLOCK): { day: string; cutBefore: number | null }[] {
  const today = localDate(nowMs, clock.timeZone);
  const out: { day: string; cutBefore: number | null }[] = [];
  for (let i = n; i >= 1; i--) out.push({ day: daysAfter(today, -i), cutBefore: null });
  out.push({ day: today, cutBefore: localServiceStart(today, clock.timeZone, clock.serviceDayEndHour) });
  return out;
}

/**
 * CIV-6350: whether a day folder (a UTC day) ends a whole day or more before `recordedFrom` (epoch seconds), so none of its
 * snapshots can count. The extra day leaves room for any folder holding a snapshot dated a little past its own day.
 */
export function beforeRecordings(day: string, recordedFrom: number | null): boolean {
  return recordedFrom != null && Date.parse(`${day}T00:00:00Z`) / 1000 + 2 * 86400 <= recordedFrom;
}

/** Dates from --days, or every date from --from to --to (inclusive). */
export function datesFromArgs(args: Record<string, string | undefined>, clock: ServiceClock = TORONTO_CLOCK): string[] {
  if (args.days && /^\d+$/.test(args.days)) return serviceWindowFolders(Number(args.days), Date.now(), clock).map(f => f.day);
  if (args.days) return args.days.split(',').map(d => d.trim()).filter(Boolean);
  if (!args.from || !args.to) return [];
  const out: string[] = [];
  for (let t = Date.parse(`${args.from}T12:00:00Z`); t <= Date.parse(`${args.to}T12:00:00Z`); t += 86400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/**
 * Letters, digits, dot, dash and underscore only, so a feed value can never reach outside the archive folder. A value
 * that had to change gets a short hash of the original, so "1/2" and "1_2" never land in the same file.
 */
export function fileSafe(s: string): string {
  const safe = s.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
  return safe === s ? s : `${safe}~${createHash('sha1').update(s).digest('hex').slice(0, 6)}`;
}

/**
 * A day is already fetched only when a completeness marker says so. The day files being there is not enough: today's
 * folder is cut at 6 a.m. Toronto and never marked, so the next run must fetch it again in full.
 */
export function dayIsDone(o: { force: boolean; cutBefore: number | null; markerExists: boolean }): boolean {
  return !o.force && o.cutBefore == null && o.markerExists;
}

/** Share of a day's snapshots that may fail to download before the run is failed. */
export const MAX_FAILED_SHARE = 0.02;

export interface FetchDayReport { day: string; snapshots: number; failed: number; skipped: boolean; cut: boolean }

/** The days that lost more than `maxShare` of their snapshots. */
export function daysOverFailedShare(days: readonly FetchDayReport[], maxShare: number): FetchDayReport[] {
  return days.filter(d => d.snapshots > 0 && d.failed / d.snapshots > maxShare);
}

type Vehicle = { id: string; r: string; tripId?: string; lat: number; lon: number; t?: number | null; brg?: number | null; spd?: number | null };

/**
 * One snapshot split by route: route -> its line for the day file. Routes in `always` get a line even with no vehicles
 * (as the old one-route fetcher wrote), so the analysis sees every snapshot time and does not read quiet spells as
 * feed outages. Snapshots at or after `cutBefore` (epoch seconds), or before `from`, are dropped.
 */
export function splitSnapshot(snap: { capturedAt?: number; ts?: number; vehicles?: Vehicle[] }, keep: (route: string) => boolean, cutBefore: number | null = null, always: Iterable<string> = [], from: number | null = null): Map<string, string> {
  const ts = snap.capturedAt ?? snap.ts;
  if (cutBefore != null && (ts == null || ts >= cutBefore)) return new Map();
  if (from != null && (ts == null || ts < from)) return new Map();
  const byRoute = new Map<string, unknown[][]>();
  for (const r of always) byRoute.set(r, []);
  for (const x of snap.vehicles ?? []) {
    if (!x?.r || !keep(x.r)) continue;
    const list = byRoute.get(x.r) ?? [];
    list.push([x.id, x.tripId, x.lat, x.lon, x.t ?? ts, x.brg, x.spd]);
    byRoute.set(x.r, list);
  }
  return new Map([...byRoute].map(([r, v]) => [r, JSON.stringify({ ts, v })]));
}

async function main() {
  await import('../../pipeline/loadEnv.js');
  const argv = process.argv.slice(2);
  const args: Record<string, string | undefined> = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) args[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] == null ? 'true' : argv[++i];
  const agency = args.agency ?? 'ttc';
  const live = loadLiveAgencyConfig(agency);
  const BUCKET = live.bucket;
  const now = Date.now();
  const windowed = !!args.days && /^\d+$/.test(args.days);
  const folders = windowed ? serviceWindowFolders(Number(args.days), now, live) : datesFromArgs(args, live).map(day => ({ day, cutBefore: null as number | null }));
  const days = folders.map(f => f.day);
  if (!days.length) { console.error('live-fetch-archive: give --days d1,d2 or --from d --to d'); process.exit(1); }
  // CIV-6088: with no --routes every route is fetched (the TTC's analysis covers every route since CIV-5248, and the
  // snapshots already hold the whole network; --routes all asks for the same).
  const only = !args.routes || args.routes === 'all' ? null : new Set(args.routes.split(','));
  const keep = (r: string) => !only || only.has(r);
  // CIV-6311: nothing from before the agency's recordings count (a feed that was broken until then).
  const recordedFrom = live.recordedFrom ? localServiceStart(live.recordedFrom, live.timeZone, live.serviceDayEndHour) : null;
  const concurrency = Number(args.concurrency ?? 12);
  const client = liveArchiveClient();
  if (!client) { console.error('live-fetch-archive: no R2 keys in .env.local'); process.exit(1); }
  const store = s3ArchiveDayStore(client, BUCKET);
  // Each agency gets its own folder: route numbers repeat across agencies (Kingston has a 501 too), and the analysis reads
  // every file in the folder to find feed outages. The TTC keeps the folder it always used.
  const dir = args.out ? resolve(args.out) : resolve(process.env.LIVE_DATA ?? '../_live-data', agency === 'ttc' ? 'archive' : `archive-${agency}`);
  mkdirSync(dir, { recursive: true });
  const routeSetTag = only ? createHash('sha1').update([...only].sort().join(',')).digest('hex').slice(0, 8) : 'all';
  const todayUtc = new Date(now).toISOString().slice(0, 10);

  if (args.prune === 'true' && windowed) {
    const keepDays = new Set(days);
    for (const f of readdirSync(dir)) {
      const m = f.match(/(\d{4}-\d{2}-\d{2})(\.jsonl|\.[^.]+)$/);
      if (m && !keepDays.has(m[1])) { rmSync(resolve(dir, f)); console.log('prune', f); }
    }
  }

  const report: FetchDayReport[] = [];
  const gets = noArchiveGets();
  for (const { day, cutBefore } of folders) {
    // CIV-6350: a folder wholly before the recordings count holds nothing splitSnapshot keeps; reading it anyway cost GRT
    // 19 minutes (eleven empty days, one stuck 16 minutes).
    if (beforeRecordings(day, recordedFrom)) { console.log('skip', day, '(before recordings count)'); continue; }
    const allMarker = resolve(dir, `.${fileSafe(agency)}-${fileSafe(day)}.all`);
    const marker = resolve(dir, `.${fileSafe(agency)}-${fileSafe(day)}.${routeSetTag}`);
    if (dayIsDone({ force: args.force === 'true', cutBefore, markerExists: existsSync(allMarker) || existsSync(marker) })) {
      console.log('skip', day);
      report.push({ day, snapshots: 0, failed: 0, skipped: true, cut: false });
      continue;
    }
    const started = Date.now();
    // CIV-2217: the recorder's v2 snapshots for an agency on it, v1 only before them (shared/liveArchiveDay.ts).
    const read = await mapArchiveDay(agency, day, live.positionsPrefix(day), store, snap => splitSnapshot(snap, keep, cutBefore, only ?? [], recordedFrom), { concurrency, before: cutBefore ?? undefined });
    const parts = read.results;
    const snapshots = read.fromV2 + read.fromV1 + read.failed;
    const lines = new Map<string, string[]>();
    const failed = read.failed;
    for (const p of parts) {
      for (const [route, line] of p) { const l = lines.get(route) ?? []; l.push(line); lines.set(route, l); }
    }
    // Route ids and the day come from the feed and the command line: keep only safe characters in file names.
    for (const [route, l] of lines) { const safe = fileSafe(route); if (safe) writeFileSync(resolve(dir, `${safe}-${fileSafe(day)}.jsonl`), l.join('\n')); }
    // Only a finished UTC day is marked done; a cut or still-filling folder is fetched again next time.
    const complete = cutBefore == null && day < todayUtc && failed === 0;
    if (complete) writeFileSync(marker, new Date().toISOString());
    const note = failed ? `, ${failed} snapshots failed (day not marked done)` : cutBefore != null ? ` (cut at ${live.serviceDayEndHour}:00 ${live.timeZone}, not marked done)` : '';
    addArchiveGets(gets, read.gets);
    console.log(day, snapshots, 'snapshots,', read.fromV2 ? `(${read.fromV2} from the recorder)` : '', lines.size, 'routes', note, `${Math.round((Date.now() - started) / 1000)}s`, `R2 reads: ${archiveGetsText(read.gets)}`);
    report.push({ day, snapshots, failed, skipped: false, cut: cutBefore != null });
  }
  // CIV-6370: the run's R2 reads, counts only (#1811).
  console.log(`R2 reads this run: ${archiveGetsText(gets)}`);
  // CIV-6370: a workflow sums every fetch's reads (scripts/ci/sum-r2-reads.ts) from the file it names.
  if (process.env.LIVE_R2_READS_LOG) appendFileSync(process.env.LIVE_R2_READS_LOG, `${JSON.stringify(gets)}\n`);
  const maxFailedShare = args['max-failed-share'] != null ? Number(args['max-failed-share']) : MAX_FAILED_SHARE;
  const over = daysOverFailedShare(report, maxFailedShare);
  if (args.report && args.report !== 'true') writeFileSync(resolve(args.report), JSON.stringify({ schema: 1, maxFailedShare, days: report, gets, ok: over.length === 0 }, null, 2));
  if (over.length) {
    console.error(`live-fetch-archive: more than ${(maxFailedShare * 100).toFixed(0)}% of the snapshots could not be read on ${over.map(d => `${d.day} (${d.failed} of ${d.snapshots})`).join(', ')}. Run again; the days are not marked done.`);
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]).endsWith('live-fetch-archive.ts')) main();
