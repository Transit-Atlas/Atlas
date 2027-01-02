/**
 * The hosted Atlas Studio MCP's Live files (CIV-1860), written to a PRIVATE bucket that only the hosted Worker binds.
 * Ryan approved this route on 2026-11-18 (CIV-1716 still holds: nothing Kingston-related goes public).
 *
 * For every agency Live records (LIVE_ARCHIVE_SLUGS):
 *   - coverage.json: what is recorded and for how many days (shared/liveCoverage.ts), always.
 *   - manifest.json, ranking.json, routes/<route>.json: the figures, only for routes with enough good days
 *     (liveFiguresReady). Figures switch on, and off again, by themselves.
 * The TTC's figures come from Live's published summaries; every other agency is analysed here with Live's own scripts.
 * live/index.json goes up last and names what each agency has. With --only, agencies this run did not build keep
 * their previous entry and files, and the run refuses when the previous index cannot be read; files of built
 * agencies that this run did not write are deleted.
 *
 * Runs in a public repo's Actions logs, so it prints counts only: how many agencies had each outcome (#1801: built / too few days / no
 * route ready / failed: <stage>), never which (CIV-6543). Each agency's own line and the child output go
 * to --log (default <work>/private.log), which is never uploaded.
 *
 *   npx tsx mcp/releaseLivePrivate.ts [--dry-run] [--days 15] [--work <dir>] [--only <slug,...> | --except <slug,...>] [--analysed <file>]
 * Env: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY (reads the Live archives and atlas-archive, writes the
 * private bucket), R2_BUCKET_NAME (Live's published TTC files), R2_ARCHIVE_BUCKET_NAME, MCP_LIVE_BUCKET (the private bucket).
 */
import { storedBody } from '../pipeline/compressedFiles';
import { s3Text } from '../shared/storedText';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3';
import { LIVE_ARCHIVE_SLUGS, MAC_ONLY_ANALYSIS_SLUGS } from '../shared/liveAccess';
import { liveCoverage, liveFiguresReady } from '../shared/liveCoverage';
import { LIVE_ARCHIVE_BUCKET_BY_SLUG, DEFAULT_LIVE_ARCHIVE_BUCKET, LIVE_MIN_DAYS_TO_SHOW } from '../shared/rules/live';
import { analyseArchivedAgency, LiveBuildFailed } from '../scripts/live/liveArchiveAnalysis';
import { LIVE_V2_BUCKET, onRecorder } from '../shared/liveArchiveDay';
import { agencyDayCounts, daysToSave, usableSavedDays, type DayRecords } from './liveDayCounts';
import { liveReliabilityFile } from '../shared/liveReliability';
import { liveRouteKey, type LiveV3 } from '../shared/liveDashboard';
import { getR2Client, privateLiveBucketName, requireEnv } from '../pipeline/r2';
import { liveRouteMode, type AgencySummary } from '../shared/liveAgency';
import { liveIndexPath, liveIndexWithKeptAgencies, liveSplitPaths, manifestWeeks, onlyLiveRunBlocked, slimRanking, staleLiveKeys, type LiveIndex, type LiveManifest } from './liveData';
import { liveRunOptions, liveStepRunner } from '../scripts/lib/liveStepRunner';
import { outcomeCounts, readStudioAnalysed } from '../scripts/studioLiveRun';

const { opt, dryRun, days, work, log, only: onlyFlag } = liveRunOptions(process.argv.slice(2), 'mcp-live-private', { '--analysed': 'value', '--except': 'value' });
// CIV-5878: with the Mac-only agencies (Spokane), into this private bucket only: the readers take them only on the Mac and for
// the one tester link opened for them (shared/liveAccess.ts liveAnalysisReadable).
const PUBLISHED_SLUGS = [...LIVE_ARCHIVE_SLUGS, ...MAC_ONLY_ANALYSIS_SLUGS.filter(s => !LIVE_ARCHIVE_SLUGS.includes(s))];
// CIV-6363: --except ttc builds every agency but those (Studio's run, which has just analysed them); the TTC's own run is
// --only ttc, right after Live's report publishes. Each keeps the other's entries in the index.
const except = opt('--except')?.split(',');
const only = except ? (onlyFlag ?? PUBLISHED_SLUGS).filter(s => !except.includes(s)) : onlyFlag;
/**
 * CIV-6363: the analysis Studio's Live run (scripts/studio/studio-live-cloud.ts) has just done on this runner, with the same
 * scripts, window and timetables, so an agency it analysed is not analysed again here (41-49 minutes a day). An agency it
 * did not analyse (paused, too few good days for Studio, failed) is analysed here as before.
 */
const analysedFile = opt('--analysed');
const analysedBy = analysedFile && existsSync(analysedFile) ? readStudioAnalysed(readFileSync(analysedFile, 'utf8')) : {};

const s3 = getR2Client();
const PRIVATE = dryRun ? process.env.MCP_LIVE_BUCKET ?? '' : privateLiveBucketName();
const PUBLIC = requireEnv('R2_BUCKET_NAME');
if (PRIVATE && PRIVATE === PUBLIC) throw new Error('MCP_LIVE_BUCKET is the public bucket; refusing.');

async function getText(bucket: string, key: string): Promise<string | null> {
  try { return await s3Text(await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }))); }
  catch (e) { if ((e as { name?: string }).name === 'NoSuchKey') return null; throw e; }
}
/** Billed listings this run, 1,000 keys each. */
let listings = 0;
async function listKeys(bucket: string, prefix: string, startAfter?: string): Promise<string[]> {
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const r = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, StartAfter: startAfter, ContinuationToken: token }));
    listings++;
    for (const o of r.Contents ?? []) keys.push(o.Key!);
    token = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

const { run, lastError } = liveStepRunner({ work, log });

const dayLists: Parameters<typeof agencyDayCounts>[0]['dayLists'] = new Map(), dayRecords: DayRecords = { list: null, days: new Map() };
/**
 * Minutes recorded per service date (UTC folder) the agency's archive holds; the recorder writes only snapshots that carry
 * vehicles. An agency on the cloud recorder counts its v2 snapshots and, on each day, the v1 ones before them (CIV-2217,
 * shared/liveArchiveDay.ts), as the analysis reads them. Finished days come from the last run's coverage (CIV-6370).
 */
async function archiveDates(slug: string): Promise<Map<string, number> | null> {
  try {
    const last = PRIVATE ? await getText(PRIVATE, liveSplitPaths.coverage(slug)).then(t => JSON.parse(t ?? 'null') as unknown).catch(() => null) : null;
    const bucket = LIVE_ARCHIVE_BUCKET_BY_SLUG[slug] ?? DEFAULT_LIVE_ARCHIVE_BUCKET;
    return await agencyDayCounts({
      slug, onRecorder: onRecorder(slug), today, saved: usableSavedDays(last, today), dayLists, dayRecords,
      store: { listV1: (prefix, after) => listKeys(bucket, prefix, after), listV2: (prefix, after) => listKeys(LIVE_V2_BUCKET, prefix, after), getV2: key => getText(LIVE_V2_BUCKET, key) },
    });
  } catch { return null; }
}

interface Built { files: Map<string, unknown>; routes: string[]; manifest: LiveManifest | null }

/** The TTC: Live's own published summaries (live-report-refresh builds them daily). */
async function fromPublished(slug: string): Promise<Built> {
  const files = new Map<string, unknown>();
  const text = await getText(PUBLIC, `atlas/live/${slug}/manifest.json`);
  if (!text) return { files, routes: [], manifest: null };
  const manifest = JSON.parse(text) as LiveManifest;
  // Read before the routes: each route's mode (CIV-5991's vehicle word) and, after them, the ranking come from it.
  const agency = await getText(PUBLIC, `atlas/live/${slug}/agency.json`);
  const summary = agency ? (JSON.parse(agency) as { summary?: AgencySummary }).summary : undefined;
  const routes: string[] = [];
  for (const route of manifest.routes) {
    const r = await getText(PUBLIC, `atlas/live/${slug}/${route}.json`);
    const f = r ? JSON.parse(r) as { route: string; routeTitle: string; generatedAt: string; v3?: LiveV3 } : null;
    if (f?.v3 && liveFiguresReady(f.v3, liveRouteKey(slug, route))) { files.set(liveSplitPaths.route(slug, route), liveReliabilityFile(slug, f.route, f.routeTitle, f.generatedAt, f.v3, liveRouteMode(summary, f.route))); routes.push(route); }
  }
  if (summary && routes.length) files.set(liveSplitPaths.ranking(slug), slimRanking({ ...summary, routes: summary.routes.filter(x => routes.includes(x.route)) }));
  return { files, routes, manifest: routes.length ? { ...manifest, routes } : null };
}

/** Any other agency: fetch its archive and timetables, run Live's analysis per route, keep the routes with enough good days. */
function fromArchive(slug: string): Built {
  const files = new Map<string, unknown>();
  const done = analysedBy[slug];
  const { outDir: out, shortOf, routes: analysed } = done
    ? { outDir: done.outDir, shortOf: new Map(done.shortOf), routes: new Map(done.routes.map(([route, file, generatedAt]) => [route, { file, generatedAt, v3: (JSON.parse(readFileSync(file, 'utf8')) as { v3?: LiveV3 }).v3 }])) }
    : analyseArchivedAgency(slug, { work, days, run, lastError });
  const short = (id: string) => shortOf.get(id) ?? id;
  const ready = new Map<string, { generatedAt: string; v3: LiveV3 }>();
  for (const [route, r] of analysed) if (r.v3 && liveFiguresReady(r.v3, liveRouteKey(slug, short(route)))) ready.set(route, { generatedAt: r.generatedAt ?? new Date().toISOString(), v3: r.v3 });
  const routes = [...ready.keys()].map(short);
  // CIV-6543: with too few good days left once those that don't match the timetable are out, the last build stays.
  if (!routes.length && [...analysed.values()].some(r => r.v3?.weekly?.notMatched?.length)) throw new LiveBuildFailed("too few days that match the timetable");
  if (!routes.length) return { files, routes, manifest: null };
  // Titles and the ranking come from the agency summary analyseArchivedAgency builds after the last route.
  const agencyFile = join(out, `${slug}-agency.json`);
  const summary = existsSync(agencyFile) ? JSON.parse(readFileSync(agencyFile, 'utf8')) as AgencySummary : null;
  const title = (route: string) => summary?.routes.find(x => x.route === route)?.titleLabel ?? `Route ${route}`;
  for (const [route, { generatedAt, v3 }] of ready) files.set(liveSplitPaths.route(slug, short(route)), liveReliabilityFile(slug, short(route), title(route), generatedAt, v3, liveRouteMode(summary, route)));
  if (summary) {
    const ranking = slimRanking({ ...summary, routes: summary.routes.filter(x => ready.has(x.route)) });
    files.set(liveSplitPaths.ranking(slug), { ...ranking, covered: ranking.covered.map(short), held: ranking.held.map(h => ({ ...h, route: short(h.route) })), routes: ranking.routes.map(x => ({ ...x, route: short(x.route) })) });
  }
  // CIV-5688: the agency's combined week, not whichever route was ready first.
  const manifest: LiveManifest = { agency: slug, generatedAt: [...ready.values()][0].generatedAt, ...manifestWeeks(summary, [...ready.values()][0].v3.weekly), routes };
  return { files, routes, manifest };
}

const today = new Date().toISOString().slice(0, 10);
// The last index, so an agency whose build fails keeps serving what it had instead of losing it.
// A dry run may run with read-only keys that can't read the private bucket (Studio's dry run, CIV-6363): it then starts from no index.
const previous = PRIVATE ? JSON.parse(await getText(PRIVATE, liveIndexPath).catch(e => { if (dryRun) return null; throw e; }) ?? 'null') as LiveIndex | null : null;
// A --only run keeps the other agencies from the previous index; with none read, it would unlist and delete them all.
if (onlyLiveRunBlocked(only, dryRun, previous)) throw new Error('Refusing a single-agency Live update: the previous Live index could not be read, so the other agencies cannot be kept.');
const index: LiveIndex = { generatedAt: new Date().toISOString(), agencies: {} };
const written = new Map<string, unknown>();
const kept: string[] = []; // agencies whose old files stay (build failed)
let failed = 0;
// #1801: why each agency has figures or not. Each agency's line goes to the private log; the public one gets how many had each outcome (CIV-6543).
const reasons: string[] = [];
// Agencies this --only run did not build keep their previous entry; built and failed agencies are set in the loop below.
Object.assign(index.agencies, liveIndexWithKeptAgencies(previous, PUBLISHED_SLUGS, only));
for (const slug of PUBLISHED_SLUGS.filter(s => !only || only.includes(s))) {
  try {
    const dates = await archiveDates(slug);
    const coverage = liveCoverage(slug, dates, today);
    if (coverage.daysRecorded == null) throw new LiveBuildFailed('archive');
    // Too few days for any route to qualify (the first may be partial): skip the analysis.
    const built = slug === 'ttc' ? await fromPublished(slug)
      : coverage.daysRecorded > LIVE_MIN_DAYS_TO_SHOW ? fromArchive(slug) : { files: new Map(), routes: [], manifest: null } as Built;
    written.set(liveSplitPaths.coverage(slug), { ...coverage, savedDays: daysToSave(dates!, today) });
    if (built.manifest) { written.set(liveSplitPaths.manifest(slug), built.manifest); for (const [k, v] of built.files) written.set(k, v); }
    index.agencies[slug] = { figures: built.routes.length > 0, routes: built.routes.length };
    reasons.push(`${slug}: ${slug !== 'ttc' && coverage.daysRecorded <= LIVE_MIN_DAYS_TO_SHOW ? `too few days (${coverage.daysRecorded} good)` : built.routes.length ? `built (${built.routes.length} routes)` : `analysed, no route with enough good days (${coverage.daysRecorded} good days recorded)`}`);
  } catch (e) {
    failed++;
    reasons.push(`${slug}: failed: ${e instanceof LiveBuildFailed ? e.message : 'analysis'}`);
    appendFileSync(log, `\n${slug}: ${(e as Error).stack ?? e}\n`);
    kept.push(slug);
    if (previous?.agencies[slug]) index.agencies[slug] = { ...previous.agencies[slug], refreshFailed: true };
  }
}

const withFigures = Object.values(index.agencies).filter(a => a.figures).length;
const routeFiles = Object.values(index.agencies).reduce((n, a) => n + a.routes, 0);
appendFileSync(log, `\n${reasons.join('\n')}\n`);
for (const line of outcomeCounts(reasons)) console.log(`  ${line}`);
console.log(`Live MCP files: ${Object.keys(index.agencies).length} agencies, ${withFigures} with figures, ${routeFiles} route files${failed ? `, ${failed} could not be built (see the private log)` : ''}.`);

console.log(`Recordings and files listed with ${listings} billed listings.`);

if (dryRun) {
  const dir = join(work, 'dry-run');
  for (const [k, v] of [...written, [liveIndexPath, index] as const]) { const f = join(dir, k); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, JSON.stringify(v)); }
  console.log('Dry run: nothing uploaded.');
} else try {
  const put = (Key: string, v: unknown) => s3.send(new PutObjectCommand({ Bucket: PRIVATE, Key, ...storedBody(JSON.stringify(v)), ContentType: 'application/json', CacheControl: 'no-cache' }));
  for (const [k, v] of written) await put(k, v);
  // CIV-6363: two runs write this index (the TTC's and Studio's), so the agencies this run left alone are taken from the index
  // as it is now, not as it was when the run started.
  if (only?.length) {
    const latest = JSON.parse(await getText(PRIVATE, liveIndexPath) ?? 'null') as LiveIndex | null;
    if (latest) Object.assign(index.agencies, liveIndexWithKeptAgencies(latest, PUBLISHED_SLUGS, only));
  }
  await put(liveIndexPath, index);
  // A route or agency that dropped out stops being served: the index no longer lists it, and its old files go.
  // Agencies a --only run left alone are protected with the failed ones: their entries stay in the index above.
  const keys = await listKeys(PRIVATE, 'live/');
  const stale = staleLiveKeys(keys, new Set(written.keys()), [...kept, ...(only?.length ? PUBLISHED_SLUGS.filter(s => !only.includes(s)) : [])]);
  for (const Key of stale) await s3.send(new DeleteObjectCommand({ Bucket: PRIVATE, Key }));
  console.log(`Uploaded ${written.size + 1} files; removed ${stale.length} old ones.`);
} catch (e) {
  // The SDK's error can quote request details: keep it in the private log.
  appendFileSync(log, `\nupload: ${(e as Error).stack ?? e}\n`);
  console.error('Uploading the Live MCP files failed (see the private log).');
  process.exit(1);
}
