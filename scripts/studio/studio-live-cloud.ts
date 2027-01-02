/**
 * Studio's Live files, rebuilt in the cloud every day for every Studio city (CIV-2077; Ryan picked "Add those two checks
 * and switch on a daily automatic run for every Studio city, matching TTC"). The workflow is studio-live-refresh.yml.
 * The Mac's dev server reads them straight from the bucket (local-api/liveFiles.ts, CIV-2186): nothing is copied to or
 * built on the Mac.
 *
 * For every agency Live records, the TTC included (every route its weekly analysis covers: the timetable routes with
 * archived positions, with the same steps as live-report-refresh.yml; CIV-2186, CIV-6170), it runs Live's route
 * analysis (scripts/live/liveArchiveAnalysis.ts) and uploads the
 * files Studio's Live page reads (`<slug>-<route>-segments.json`, `-gaps.json`, `<slug>-agency.json`) to the PRIVATE
 * Live bucket (MCP_LIVE_BUCKET, which the Mac's read-only key can read; CIV-2186). Timetables are read from the private
 * archive bucket. Studio is private and this
 * repository is public, so the log prints counts only: no agency, route or figure (#1811). Each agency's reason
 * (CIV-2910: rebuilt / kept: <why> / failed: <stage>) and all child output go to --log (default <work>/private.log),
 * which is never uploaded.
 *
 * The two checks from docs/operations/LIVE_ANALYSIS.md:
 * - **No half-finished upload.** Each run writes under its own prefix (`studio-live/runs/<run id>/`) and then switches
 *   `studio-live/current.json` to it in one write. Until that write, Studio keeps reading the previous run. A failed
 *   upload deletes its own prefix and leaves the pointer alone.
 * - **No thin weeks.** An agency's new files replace its old ones only when each of its two weeks has at least
 *   LIVE_MIN_HEALTHY_DAYS_PER_WEEK good days (on any of its routes). A first build needs only this week. Otherwise the
 *   pointer keeps the agency's previous run.
 *
 *   npx tsx scripts/studio/studio-live-cloud.ts [--dry-run] [--days 15] [--work <dir>] [--only <slug,...>] [--run-id <id>]
 * Env: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_ARCHIVE_BUCKET_NAME (timetables), MCP_LIVE_BUCKET (the
 * private bucket the files go to), R2_BUCKET_NAME (the public bucket, only to refuse writing there).
 */
import { spawn } from 'child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { basename, join, resolve } from 'path';
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3';
import { LIVE_ARCHIVE_SLUGS, isRecordingNow, MAC_ONLY_ANALYSIS_SLUGS, RECORDER_SLUGS } from '../../shared/liveAccess';
import { LIVE_V2_BUCKET } from '../../shared/liveArchiveDay';
import { recordedSlots, wholeInSlotFiles } from '../../shared/liveSlotFiles';
import { s3ArchiveDayStore } from '../live/liveArchiveStore';
import { healthKey, healthRows, lastServiceDay, listedDays, matchRateCollapsed, matchSharesOf, savedMinutes, serviceDayMinutes, staleAgencies, thinRecorderDays, watchFolders, watchNamesKey, watchReport, withSavedMinutes, type WatchNames, type HealthRow } from '../studioLiveWatch';
import { loadLiveAgencyConfig } from '../live/live-agency-config';
import { localDate } from '../../shared/liveAgencyConfig';
import type { LiveV3 } from '../../shared/liveDashboard';
import { getR2Client, privateLiveBucketName, requireEnv } from '../../pipeline/r2';
import { analyseArchivedAgency, matchReportFile, LiveBuildFailed, LiveNotRecordedYet } from '../live/liveArchiveAnalysis';
import { STUDIO_LIVE_POINTER, packStudioFiles, studioFilePlaces, studioLiveRunPrefix, type StudioLivePack, acceptStudioLiveBuild, cannotReachGoodDays, goodDaysCeiling, readTtcLaneResult, studioAnalysedEntry, type StudioAnalysed, failedBuiltBefore, failedStageWord, goodDaysByWeek, keptCountsLine, withoutSecrets, nextStudioLivePointer, runsToPrune, type StudioLivePointer } from '../studioLiveRun';
import { liveRunOptions, liveStepRunner } from '../lib/liveStepRunner';
import { SPEED_FILE_SUFFIX, isSpeedFileName, speedNetworkFile, speedNetworkFileName, type SpeedFile } from '../../shared/liveSpeed';
import type { AgencySummary } from '../../shared/liveAgency';
import { daysToNote } from '../live/tripRecordFailure';
import type { WindowDayMatch } from '../live/live-gtfs-for-window';
import { LIVE_FILE_LIMITS } from '../../shared/rules/live';
import { liveFileOverLimit } from '../lib/liveFileLimits';
import { LIVE_GAPS_FILE_PERIODS, liveGapsFileName, packRouteGaps, type LiveGapsFile } from '../../shared/liveGapsFile';
import { storedBody } from '../../pipeline/compressedFiles';
import { partText, s3Text } from '../../shared/storedText';
import { LIVE_NETWORK_BANDS, liveNetworkBandFileName, liveNetworkFigures, liveNetworkLines, liveNetworkLinesFileName } from '../../shared/liveNetworkFile';

const { opt, dryRun, days, work, log, only } = liveRunOptions(process.argv.slice(2), 'studio-live', { '--run-id': 'value' });
const runId = opt('--run-id') ?? process.env.GITHUB_RUN_ID ?? new Date().toISOString().replace(/\D/g, '').slice(0, 14);
if (!/^[A-Za-z0-9-]+$/.test(runId)) throw new Error('--run-id: letters, digits and dashes only.');

const s3 = getR2Client();
// CIV-2186: the files go to the private Live bucket the Mac's read-only key reads; timetables still come from the archive.
requireEnv('R2_ARCHIVE_BUCKET_NAME');
const PRIVATE = privateLiveBucketName();

async function getText(key: string): Promise<string | null> {
  try { return await s3Text(await s3.send(new GetObjectCommand({ Bucket: PRIVATE, Key: key }))); }
  catch (e) { if ((e as { name?: string }).name === 'NoSuchKey') return null; throw e; }
}
async function listKeys(prefix: string, bucket = PRIVATE): Promise<string[]> {
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const r = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
    for (const o of r.Contents ?? []) keys.push(o.Key!);
    token = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);
  return keys;
}
/** Deletes keys under studio-live/ only: the bucket also holds the hosted MCP's Live files. */
async function deleteKeys(keys: string[]): Promise<void> {
  for (const Key of keys) {
    if (!Key.startsWith('studio-live/runs/')) throw new Error('Refusing to delete outside studio-live/runs/.');
    await s3.send(new DeleteObjectCommand({ Bucket: PRIVATE, Key }));
  }
}

/** #1789 (CIV-2907): per agency, runs that started partway along their trip and the trip starts rated (counts only, for the public log). */
const partway = new Map<string, { runs: number; starts: number }>();
let currentSlug = '';
function countPartway(stdout: string | null): void {
  for (const m of (stdout ?? '').matchAll(/^#1789: (\d+) runs in the window started partway .*?of (\d+) rated trip starts/gm)) {
    const c = partway.get(currentSlug) ?? { runs: 0, starts: 0 };
    c.runs += Number(m[1]); c.starts += Number(m[2]);
    partway.set(currentSlug, c);
  }
}

const { run, lastError } = liveStepRunner({ work, log, onStdout: countPartway });

/**
 * CIV-6170: the small whole-agency files, so no page or reader opens every route's own: the gaps file for each part of the day
 * (local-api/live-gaps-now.ts) and the network page's lines and figures (local-api/live-network.ts). One route is read at a time.
 */
function networkFiles(slug: string, outDir: string, routes: ReadonlyMap<string, { file: string; v3?: LiveV3 }>): string[] {
  const gaps = new Map(LIVE_GAPS_FILE_PERIODS.map(p => [p, { v: 1, routes: {} } as LiveGapsFile]));
  const v3s = new Map<string, LiveV3>();
  for (const [route, r] of routes) {
    const analysis = JSON.parse(readFileSync(r.file, 'utf8')) as Parameters<typeof packRouteGaps>[0] & { v3?: LiveV3 };
    for (const [period, file] of gaps) file.routes[route] = packRouteGaps(analysis, period);
    if (analysis.v3) v3s.set(route, analysis.v3);
  }
  const write = (kind: keyof typeof LIVE_FILE_LIMITS, name: string, body: unknown) => {
    const text = JSON.stringify(body), over = liveFileOverLimit(kind, text);
    if (over) throw new LiveBuildFailed(`size: ${name} ${over}`);
    const f = join(outDir, name);
    writeFileSync(f, text);
    return f;
  };
  return [
    ...[...gaps].map(([period, file]) => write('gaps', liveGapsFileName(slug, period), file)),
    write('lines', liveNetworkLinesFileName(slug), liveNetworkLines(slug, v3s)),
    ...LIVE_NETWORK_BANDS.map(band => write('figures', liveNetworkBandFileName(slug, band), liveNetworkFigures(slug, v3s, band))),
  ];
}

/**
 * CIV-2033: every route's trip-times file (`<slug>-<route>-trips.json`) from the timetables the analysis downloaded, for
 * the Live cloud reader's measured lateness. Built for every route in the timetable, not only the analysed ones. A
 * failure here costs only the trip files (the card then shows no measured row); the analysis files still go up.
 */
function tripTimeFiles(slug: string, feedDirs: string[], outDir: string): string[] {
  if (!feedDirs.length) return [];
  const dir = join(outDir, 'trips');
  if (!run('scripts/live/live-trip-times.ts', ['--agency', slug, '--gtfs', feedDirs.join(','), '--out', dir])) return [];
  return readdirSync(dir).filter(f => f.startsWith(`${slug}-`) && f.endsWith('-trips.json')).map(f => join(dir, f));
}

// A dry run may run with read-only keys that can't read the private Live bucket: it then builds as a first run would.
const previous = JSON.parse(await getText(STUDIO_LIVE_POINTER).catch(e => { if (dryRun) return null; throw e; }) ?? 'null') as StudioLivePointer | null;
const built: Record<string, { files: string[]; thisWeek: number; lastWeek: number }> = {};
let failed = 0, thin = 0;
const failedSlugs: string[] = [];
// CIV-3866: why agencies kept their last files, as counts only (#1811: no names or per-agency figures in the public log),
// so a run shows which side of the good-days rule held them back without the private log, which the job does not keep.
let keptNoRoutes = 0, keptThisWeek = 0, keptLastWeek = 0, keptNotRecordedYet = 0;
// CIV-5681: each thin-week agency's good days (this week / last week) and each failure's stage, as counts only, so a kept
// agency (TTC, 2026-12-14) shows how far it is from LIVE_MIN_HEALTHY_DAYS_PER_WEEK without the private log.
const keptGoodDays: string[] = [];
const failedStages = new Map<string, number>();
// CIV-4070: Speed files built, and stretches with a figure in them (counts only, #1811).
const speedCounts = { routes: 0, measured: 0 };
// CIV-2910: why each agency was rebuilt or not goes to the private log, with the minutes it took (#1811: agency names
// never reach the public log). The public log shows only how many agencies are done, so a slow run still shows progress.
let agencyStart = Date.now(), agenciesDone = 0;
const minutes = (from = agencyStart) => Math.round((Date.now() - from) / 60000);
const reasons = { push: (r: string) => appendFileSync(log, `\n${r} [${minutes()} min]\n`) };
// #1810: only agencies recorded now; a paused one (Halifax, Montréal) has no new positions and keeps its last files.
// CIV-4212: plus the agencies whose Live analysis shows on the Mac only (Spokane): built here into the private bucket like
// the rest, read only by the Mac's readers (MAC_ONLY_ANALYSIS_SLUGS); their names stay in the private log as every agency's do.
const building = [...LIVE_ARCHIVE_SLUGS.filter(isRecordingNow), ...MAC_ONLY_ANALYSIS_SLUGS].filter(s => !only || only.includes(s));

/** What one agency's analysis gave (or why it gave nothing): the files kept or rebuilt, and why, in the private log. */
function finishAgency(slug: string, analysed: () => { outDir: string; feedDirs: string[]; routes: ReadonlyMap<string, { file: string; v3?: LiveV3 }> }): void {
  currentSlug = slug;
  try {
    const a = analysed();
    const weeks = goodDaysByWeek([...a.routes.values()].map(r => r.v3));
    const had = !!previous?.agencies[slug];
    if (!a.routes.size || !acceptStudioLiveBuild(weeks, previous?.agencies[slug])) {
      thin++;
      if (!a.routes.size) keptNoRoutes++;
      else if (!acceptStudioLiveBuild(weeks, null)) keptThisWeek++;
      else keptLastWeek++;
      if (a.routes.size) keptGoodDays.push(`${weeks.thisWeek}/${weeks.lastWeek}`);
      reasons.push(`${slug}: kept its last files: ${a.routes.size ? `too few good days (this week ${weeks.thisWeek}, last week ${weeks.lastWeek})` : 'no route analysed'}${had ? '' : ' (none before)'}`);
      return;
    }
    reasons.push(`${slug}: rebuilt (${a.routes.size} routes; good days this week ${weeks.thisWeek}, last week ${weeks.lastWeek})`);
    const agencyFile = join(a.outDir, `${slug}-agency.json`);
    // Each route's analysis and, where written, its gaps file (the gaps chart; CIV-2186) and its Speed file (CIV-4070),
    // then the agency summary.
    const beside = (f: string, suffix: string) => f.replace(/-segments\.json$/, suffix);
    const files = [...[...a.routes.values()].flatMap(r => [r.file, ...['-gaps.json', SPEED_FILE_SUFFIX].map(s => beside(r.file, s)).filter(f => existsSync(f))]), ...(existsSync(agencyFile) ? [agencyFile] : []), ...tripTimeFiles(slug, a.feedDirs, a.outDir)];
    const speed = files.filter(f => isSpeedFileName(f)).map(f => JSON.parse(readFileSync(f, 'utf8')) as SpeedFile);
    speedCounts.routes += speed.length;
    for (const f of speed) speedCounts.measured += f.stretches.filter(s => !s.notMeasured).length;
    // CIV-4070: the agency's network Speed file, every measured stretch in one file (the MCP's network_slow_spots).
    if (speed.length) {
      const summary = existsSync(agencyFile) ? JSON.parse(readFileSync(agencyFile, 'utf8')) as AgencySummary : null;
      const network = join(a.outDir, speedNetworkFileName(slug));
      writeFileSync(network, JSON.stringify(speedNetworkFile(slug, speed, route => summary?.routes.find(x => x.route === route)?.titleLabel)));
      files.push(network);
    }
    files.push(...networkFiles(slug, a.outDir, a.routes));
    built[slug] = { files, ...weeks };
  } catch (e) {
    // CIV-5256: an agency recorded for under a day (just added) keeps its last files, if any; it hasn't failed.
    if (e instanceof LiveNotRecordedYet) {
      thin++;
      keptNotRecordedYet++;
      reasons.push(`${slug}: kept its last files: not enough recording yet${previous?.agencies[slug] ? '' : ' (none before)'}`);
      return;
    }
    failed++;
    failedSlugs.push(slug);
    const stage = e instanceof LiveBuildFailed ? e.message : 'analysis';
    failedStages.set(failedStageWord(stage), (failedStages.get(failedStageWord(stage)) ?? 0) + 1);
    reasons.push(`${slug}: failed: ${stage}`);
    appendFileSync(log, `\n${slug}: ${(e as Error).stack ?? e}\n`);
  } finally {
    console.log(`  ${++agenciesDone} agencies done [${minutes()} min]`);
  }
}

// CIV-6350: the TTC (three routes at a time) builds in its own process beside the other agencies (one at a time), so the
// runner's four cores both work; it took 40 of the run's 109 minutes on its own. Its output goes to its own private log,
// added to this one when it ends.
const ttcLog = join(work, 'private-ttc.log'), ttcResult = join(work, 'ttc-result.json');
const ttcStart = Date.now();
const ttcLane = building.includes('ttc')
  ? new Promise<void>(done => {
    rmSync(ttcResult, { force: true });
    const child = spawn(process.execPath, [resolve('node_modules/tsx/dist/cli.mjs'), 'scripts/studio/studio-live-ttc.ts', '--days', String(days), '--work', work, '--log', ttcLog, '--result', ttcResult], { stdio: 'ignore' });
    child.on('exit', () => done());
    child.on('error', () => done());
  })
  : null;

// CIV-6363: what each agency's full analysis gave, for the hosted MCP's Live build that runs next on this runner.
const analysed: StudioAnalysed = {};
for (const slug of building.filter(s => s !== 'ttc')) {
  agencyStart = Date.now();
  // CIV-6350: an agency whose newest week can't reach the good-days bar (its recordings count only from a recent date)
  // keeps its last files whatever the analysis finds: fetch its days and timetables for the daily health row, analyse nothing.
  // A config that can't be read fails in the fetch step below, as before.
  let recordedFrom: string | null = null, ceiling: number | null = null;
  try { const live = loadLiveAgencyConfig(slug); recordedFrom = live.recordedFrom; ceiling = goodDaysCeiling(recordedFrom, localDate(Date.now(), live.timeZone)); } catch { /* analysed as before */ }
  if (cannotReachGoodDays(ceiling)) {
    currentSlug = slug;
    try { analyseArchivedAgency(slug, { work, days, run, lastError, analyse: false }); } catch { /* the health row goes without a match share */ }
    thin++;
    keptThisWeek++;
    keptGoodDays.push(`<=${ceiling}/-`);
    reasons.push(`${slug}: kept its last files: too few good days (at most ${ceiling} this week: its recordings count from ${recordedFrom}; not analysed)${previous?.agencies[slug] ? '' : ' (none before)'}`);
    console.log(`  ${++agenciesDone} agencies done [${minutes()} min]`);
    continue;
  }
  finishAgency(slug, () => {
    const a = analyseArchivedAgency(slug, { work, days, run, lastError });
    analysed[slug] = studioAnalysedEntry(a);
    return a;
  });
}

writeFileSync(join(work, 'analysed.json'), JSON.stringify(analysed));

// CIV-6543: the days left out of every figure because they don't match the timetable, for the same private note the trip record opens (CIV-8098).
const daysOut = building.filter(s => s !== 'ttc').flatMap(slug => {
  const file = matchReportFile(work, slug);
  return existsSync(file) ? daysToNote(slug, (JSON.parse(readFileSync(file, 'utf8')) as { days: WindowDayMatch[] }).days) : [];
});
writeFileSync(join(work, 'days-not-matched.txt'), daysOut.map(l => `${l}\n`).join(''));
console.log(`Studio Live: ${daysOut.length} days don't match a timetable and count nowhere (named in the private note).`);

if (ttcLane) {
  await ttcLane;
  if (existsSync(ttcLog)) {
    const text = readFileSync(ttcLog, 'utf8');
    appendFileSync(log, `\n--- ttc (its own process, CIV-6350) ---\n${text}`);
    currentSlug = 'ttc';
    countPartway(text);
  }
  agencyStart = ttcStart;
  finishAgency('ttc', () => {
    const r = readTtcLaneResult(existsSync(ttcResult) ? readFileSync(ttcResult, 'utf8') : null);
    if ('failed' in r) throw Object.assign(new LiveBuildFailed(r.failed), { stack: r.stack });
    return { outDir: r.outDir, feedDirs: r.feedDirs, routes: new Map(r.routes.map(([route, file]) => [route, { file, v3: (JSON.parse(readFileSync(file, 'utf8')) as { v3?: LiveV3 }).v3 }])) };
  });
}

const pointer = nextStudioLivePointer(previous, runId, new Date().toISOString(),
  Object.fromEntries(Object.entries(built).map(([slug, b]) => [slug, { files: b.files.map(f => basename(f)), thisWeekGoodDays: b.thisWeek, lastWeekGoodDays: b.lastWeek }])));
const fileCount = Object.values(built).reduce((n, b) => n + b.files.length, 0);
console.log(`Studio Live: Speed files for ${speedCounts.routes} routes, ${speedCounts.measured} stretches with a figure.`);
console.log(`Studio Live: of those kept, ${keptNoRoutes} had no route analysed, ${keptThisWeek} too few good days this week, ${keptLastWeek} too few last week, ${keptNotRecordedYet} not enough recording yet.`);
console.log(keptCountsLine(keptGoodDays, failedStages));
console.log(`Studio Live: ${Object.keys(built).length} agencies rebuilt (${fileCount} files), ${thin} kept their last files (thin week or no routes), ${failed} could not be built (see the private log); ${Object.keys(pointer.agencies).length} agencies in the new pointer.`);

// CIV-5681: a run that could not build every agency says so in files the workflow reads (counts only, #1811): how many failed
// (CIV-6311: all of them), and how many of those built before, for which the day's later scheduled runs try again instead of skipping as "already refreshed today" (TTC stale from Dec 13 while the 06:24 UTC
// run succeeded and the 08:46 one skipped).
writeFileSync(join(work, 'not-built'), String(failedSlugs.length));
writeFileSync(join(work, 'retry-today'), String(failedBuiltBefore(failedSlugs, previous)));

// #1811: agency names stay in the private log; the public log gets only the totals.
for (const [slug, c] of [...partway].sort((a, b) => b[1].runs - a[1].runs)) appendFileSync(log, `\n#1789 ${slug}: ${c.runs} runs started partway, of ${c.starts} rated trip starts\n`);
const partwayTotal = [...partway.values()].reduce((t, c) => ({ runs: t.runs + c.runs, starts: t.starts + c.starts }), { runs: 0, starts: 0 });
if (partway.size) console.log(`#1789: ${partwayTotal.runs} runs started partway, of ${partwayTotal.starts} rated trip starts, in ${partway.size} agencies (per agency in the private log)`);

// CIV-3866: the daily watch (scripts/studioLiveWatch.ts), publish runs only: the workflow opens or updates one GitHub issue
// from watch.md when watch-problem is 1. Counts only in public (#1811): the names go to the private log, (CIV-5064) to
// watchNamesKey in the private bucket, and (CIV-6490) to the issue itself, which is in the private Atlas-Internal repo. Each recorder is judged on its last full service day.
// CIV-5463: plus a daily health row per recorder feed (healthKey, private bucket) and the feeds whose trip-match rate fell
// under half its 7-day level. A dry run computes all of it and writes nothing to R2 or the watch files.
{
  const now = new Date();
  const recording = LIVE_ARCHIVE_SLUGS.filter(s => isRecordingNow(s) && (!only || only.includes(s)));
  const recorders = RECORDER_SLUGS.filter(s => recording.includes(s));
  const minutesBySlug = new Map<string, Map<string, number>>();
  const lastDays = new Map<string, string>();
  const healthBySlug = new Map<string, HealthRow[]>();
  const listFailed: string[] = [];
  const dayLists: Parameters<typeof recordedSlots>[4] = new Map();
  let daysSaved = 0, daysListed = 0, feedsRelisted = 0, savedChecked = 0, savedWrong = 0, feedsCorrected = 0;
  const WATCH_FEEDS_RELISTED = 4;
  /** A feed's saved health file, or null when it is missing or can't be read. */
  const savedHealth = async (slug: string): Promise<unknown> => {
    try { return JSON.parse(await getText(healthKey(slug)) ?? 'null'); }
    catch (e) { appendFileSync(log, `\nwatch saved health ${slug}: ${(e as Error).stack ?? e}\n`); return null; }
  };
  for (const slug of recorders) {
    try {
      const { timeZone, serviceDayEndHour } = loadLiveAgencyConfig(slug);
      const lastDay = lastServiceDay(now, timeZone, serviceDayEndHour);
      // CIV-7607: a day only a listing can answer comes from the minutes an earlier run saved; without those it is listed.
      const old = listedDays(lastDay, d => !wholeInSlotFiles(d));
      const saved = old.length ? savedMinutes(await savedHealth(slug), slug, old) : new Map<string, number>();
      daysSaved += saved.size;
      daysListed += old.length - saved.size;
      const minutesIn = async (folders: string[]) => serviceDayMinutes((await Promise.all(folders.map(d => recordedSlots(slug, d, async prefix => (await listKeys(prefix, LIVE_V2_BUCKET)).map(key => ({ key, size: 0 })), s3ArchiveDayStore(s3, PRIVATE).getV2, dayLists)))).flat().map(o => o.key), timeZone, serviceDayEndHour, lastDay);
      minutesBySlug.set(slug, withSavedMinutes(await minutesIn(watchFolders(lastDay, saved)), saved));
      // A few feeds' saved days are listed after all, to show the saved minutes are what a listing gives. Not only in a dry run: its keys
      // can't read the private bucket, so it finds none saved. From January 11, 2027 no day needs a listing and this does nothing.
      if (saved.size && feedsRelisted < WATCH_FEEDS_RELISTED) {
        feedsRelisted++;
        const listed = await minutesIn(watchFolders(lastDay));
        const wrong = [...saved].filter(([day, minutes]) => (listed.get(day) ?? 0) !== minutes).length;
        savedChecked += saved.size;
        savedWrong += wrong;
        if (wrong) { feedsCorrected++; minutesBySlug.set(slug, listed); }
      }
      lastDays.set(slug, lastDay);
      const matchFile = matchReportFile(work, slug);
      const shares = existsSync(matchFile) ? matchSharesOf(JSON.parse(readFileSync(matchFile, 'utf8'))) : new Map<string, number>();
      healthBySlug.set(slug, healthRows(minutesBySlug.get(slug)!, shares, lastDay));
    } catch (e) { listFailed.push(slug); appendFileSync(log, `\nwatch ${slug}: ${(e as Error).stack ?? e}\n`); }
  }
  const staleBuilds = staleAgencies(pointer, recording, now);
  const thinRecorders = thinRecorderDays(minutesBySlug, s => lastDays.get(s)!);
  const collapsedFeeds = matchRateCollapsed(healthBySlug, s => lastDays.get(s)!);
  appendFileSync(log, `\nwatch: stale ${staleBuilds.join(',') || 'none'}; thin ${thinRecorders.join(',') || 'none'}; match rate collapsed ${collapsedFeeds.join(',') || 'none'}; listing failed ${listFailed.join(',') || 'none'}\n`);
  // CIV-6311: one that has never built has no old build to go stale, so it failed for days with nobody told.
  const neverBuilt = failedSlugs.filter(s => !previous?.agencies[s]);
  const neverBuiltCount = neverBuilt.length, staleCount = staleBuilds.length, thinCount = thinRecorders.length + listFailed.length, collapsedCount = collapsedFeeds.length;
  const runUrl = process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  const days = [...new Set(lastDays.values())].sort();
  const day = days.length > 1 ? `${days[0]} to ${days.at(-1)}` : days[0] ?? 'none';
  let namesKey: string | undefined;
  const watchNames: WatchNames = {
    stale: staleBuilds.map(slug => ({ slug, builtAt: pointer.agencies[slug]?.builtAt })),
    neverBuilt,
    thin: thinRecorders.map(slug => ({ slug, serviceDay: lastDays.get(slug), minutes: minutesBySlug.get(slug)?.get(lastDays.get(slug)!) ?? 0 })),
    collapsed: collapsedFeeds.map(slug => ({ slug, serviceDay: lastDays.get(slug) })),
    listFailed,
  };
  if (!dryRun && (staleCount || neverBuiltCount || thinCount || collapsedCount)) {
    const names = {
      runUrl,
      stale: staleBuilds.map(slug => ({ slug, builtAt: pointer.agencies[slug]?.builtAt })),
      neverBuilt,
      thin: thinRecorders.map(slug => ({ slug, serviceDay: lastDays.get(slug), minutes: minutesBySlug.get(slug)?.get(lastDays.get(slug)!) ?? 0 })),
      collapsed: collapsedFeeds.map(slug => ({ slug, serviceDay: lastDays.get(slug), rows: healthBySlug.get(slug)?.slice(-8) })),
      listFailed,
    };
    try {
      const key = watchNamesKey(now.toISOString().slice(0, 10));
      await s3.send(new PutObjectCommand({ Bucket: PRIVATE, Key: key, Body: JSON.stringify(names, null, 2), ContentType: 'application/json' }));
      namesKey = key;
    } catch (e) { appendFileSync(log, `\nwatch names: ${(e as Error).stack ?? e}\n`); }
  }
  // CIV-5463: each feed's rows, one private file per feed (names in the key, never in the public log).
  let healthWritten = 0;
  if (!dryRun) for (const [slug, rows] of healthBySlug) {
    try {
      await s3.send(new PutObjectCommand({ Bucket: PRIVATE, Key: healthKey(slug), Body: JSON.stringify({ slug, rows }), ContentType: 'application/json' }));
      healthWritten++;
    } catch (e) { appendFileSync(log, `\nwatch health ${slug}: ${(e as Error).stack ?? e}\n`); }
  }
  const report = watchReport({ stale: staleCount, neverBuilt: neverBuiltCount, recording: recording.length, thin: thinCount, collapsed: collapsedCount, recorders: recorders.length, day, runUrl, namesKey, names: watchNames });
  if (!dryRun) {
    writeFileSync(join(work, 'watch.md'), report.body);
    writeFileSync(join(work, 'watch-problem'), report.problem ? '1' : '0');
  }
  console.log(`Watch: ${staleCount} stale builds, ${neverBuiltCount} never built, ${thinCount} thin recorder days, ${collapsedCount} collapsed trip-match rates, ${healthWritten} health files. Days before slot files: ${daysSaved} from saved minutes, ${daysListed} listed.`);
  console.log(`Saved minutes checked: ${savedChecked} saved days listed again for ${feedsRelisted} feeds; ${savedWrong} differ, so ${feedsCorrected} feeds use the listing.`);
}

/** An agency's files as the joined ones hold them: compressed one by one when the switch says so (CIV-7760). */
function* joinable(files: readonly string[]): Generator<{ body: Buffer; br?: boolean }> {
  for (const f of files) { const { Body, ContentEncoding } = storedBody(readFileSync(f)); yield { body: Buffer.from(Body as Buffer), br: ContentEncoding === 'br' }; }
}

if (dryRun) {
  const dir = join(work, 'dry-run');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'current.json'), JSON.stringify(pointer, null, 2));
  console.log('Dry run: nothing uploaded.');
  // CIV-7705: the joined files on the day's real ones, whatever the switch says: each must read back as it was written.
  let packs = 0, wrong = 0;
  for (const b of Object.values(built)) {
    const bodies = [...packStudioFiles(joinable(b.files))];
    packs += bodies.length;
    const places = studioFilePlaces({ files: b.files.map(f => basename(f)), packs: bodies.map(p => p.pack) });
    const byFile = new Map(bodies.map(p => [p.pack.file, p.body]));
    for (const f of b.files) {
      const { file, part } = places.get(basename(f))!;
      if (partText(byFile.get(file)!.subarray(part!.offset, part!.offset + part!.length), part!) !== readFileSync(f, 'utf8')) wrong++;
    }
  }
  console.log(`Dry run: ${fileCount} files would go up as ${packs} joined ones; ${wrong} of them read back differently.`);
  if (wrong) process.exit(1);
} else if (!Object.keys(built).length) {
  console.log('Nothing new to upload; the pointer is unchanged.');
} else {
  const prefix = studioLiveRunPrefix(runId);
  let objects = 0;
  try {
    // CIV-7705: joined, about 12 to 20 objects a day in place of about 3,000. On only once every reader can open them.
    if (process.env.STUDIO_LIVE_PACKED === '1') for (const [slug, b] of Object.entries(built)) {
      const packs: StudioLivePack[] = [];
      for (const { pack, body } of packStudioFiles(joinable(b.files))) {
        await s3.send(new PutObjectCommand({ Bucket: PRIVATE, Key: `${prefix}${slug}/${pack.file}`, Body: body, ContentType: 'application/octet-stream' }));
        packs.push(pack);
        objects++;
      }
      pointer.agencies[slug].packs = packs;
    } else for (const [slug, b] of Object.entries(built)) for (const f of b.files) {
      objects++;
      await s3.send(new PutObjectCommand({ Bucket: PRIVATE, Key: `${prefix}${slug}/${basename(f)}`, ...storedBody(readFileSync(f)), ContentType: 'application/json' }));
    }
  } catch (e) {
    appendFileSync(log, `\nupload: ${(e as Error).stack ?? e}\n`);
    console.error('Uploading the Studio Live files failed part-way; removing them. Studio keeps the previous run.');
    try { await deleteKeys(await listKeys(prefix)); } catch (e2) { appendFileSync(log, `\ncleanup: ${(e2 as Error).stack ?? e2}\n`); console.error('Could not remove the partial run (see the private log); the pointer still names the previous run.'); }
    process.exit(1);
  }
  // The switch: one write. Before it Studio reads the previous run, after it this one.
  try {
    await s3.send(new PutObjectCommand({ Bucket: PRIVATE, Key: STUDIO_LIVE_POINTER, Body: JSON.stringify(pointer), ContentType: 'application/json', CacheControl: 'no-cache' }));
  } catch (e) {
    appendFileSync(log, `\npointer: ${(e as Error).stack ?? e}\n`);
    console.error('Writing the pointer failed; Studio keeps the previous run.');
    process.exit(1);
  }
  // Runs no agency points at any more go, except the newest few (a manual undo can point back at one).
  const stale = runsToPrune(await listKeys('studio-live/runs/'), pointer);
  await deleteKeys(stale);
  console.log(`Uploaded ${fileCount} files in ${objects} writes and switched the pointer; removed ${stale.length} old files.`);
}
// CIV-5681: the private log (agency names, reasons, stacks) is kept in the private bucket with its run, so a kept or failed
// agency can be traced afterwards; the job's work dir is gone when it ends. Publish runs only; never in the public log.
if (!dryRun) {
  try {
    await s3.send(new PutObjectCommand({ Bucket: PRIVATE, Key: `${studioLiveRunPrefix(runId)}private.log`, Body: withoutSecrets(readFileSync(log, 'utf8'), process.env), ContentType: 'text/plain' }));
  } catch { console.error('Keeping the private log in the private bucket failed.'); }
}
