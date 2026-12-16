/**
 * Builds a data release's Atlas Studio MCP files and uploads them to atlas/releases/<releaseId>/mcp/ (CIV-1855), the
 * folder the hosted MCP Worker reads once the release pointer names that release. Runs in the release workflows after
 * the release's agency files are uploaded and History is rebuilt, before the pointer moves.
 *
 *   npx tsx mcp/releaseMcpFiles.ts                         # publish: the release in tmp/atlas-release-manifest.json
 *   npx tsx mcp/releaseMcpFiles.ts --dry-run --data-dir tmp/derived-reprocess
 *   npx tsx mcp/releaseMcpFiles.ts --dry-run --data-dir <folder> --only ttc,hamilton   # a quick local check
 *   npx tsx mcp/releaseMcpFiles.ts --live-release           # CIV-4852: the daily deploy rebuilds the live release's MCP files
 *
 * Steps: route files (the release's own agency files, downloaded, or a local folder with --data-dir), History
 * (--history-file, else atlas/history-config.json read from the bucket, which build-history has just written), then
 * splitRelease.ts with that release id (it also builds the ranking index from the summaries it makes), the Live reliability files for each agency Live publishes (CIV-1860), then the
 * upload of the files whose content differs from what the release's mcp/ folder already holds (CIV-6257). manifest.json goes up last: the Worker counts a release as
 * ready only once it exists. --dry-run builds everything and uploads nothing. A summary is written to
 * tmp/mcp-release/report.json.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { getR2Client, privateLiveBucketName, r2Get, r2ListObjects, r2PublicUrl, r2PutFile } from '../pipeline/r2';
import { MCP_FILE_CACHE_SECONDS, MCP_UPLOAD_CONCURRENCY, filesToSend, uploadProblems, type BuiltFile } from './uploadCheck';
import { createHash } from 'node:crypto';
import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { STUDIO_FILES_PREFIX, isStudioFileName } from '../shared/studioFiles';
import { runWithConcurrency } from '../pipeline/utils';
import { MCP_ROUTE_SIDECARS, splitPaths, type SplitManifest } from '../shared/mcpSplitStore';
import { assertKnownFlags } from '../pipeline/cliFlags';
import { agencyShows } from '../shared/agencyShows.js';
import type { ReleaseManifest } from '../pipeline/releaseGuard.js';
import { releaseAgenciesPrefix, releaseMcpPrefix } from '../shared/rules/paths.js';

assertKnownFlags(process.argv.slice(2), { '--dry-run': 'flag', '--data-dir': 'value', '--only': 'value', '--history-file': 'value', '--timetable-prefix': 'value', '--live-release': 'flag' }); // CIV-3017: a mistyped flag must not turn into a real write
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const dataDir = opt('--data-dir');
const only = opt('--only')?.split(',').filter(Boolean);
const timetablePrefix = opt('--timetable-prefix');
const liveRelease = args.includes('--live-release');
if (timetablePrefix && !/^atlas\/runs\/[A-Za-z0-9_-]+$/.test(timetablePrefix)) throw new Error(`--timetable-prefix must be atlas/runs/<run id>, got ${timetablePrefix}.`);
let timetables = 0;
let stopEdgeFiles = 0;
const work = resolve('tmp/mcp-release');
const routes = join(work, 'routes');
const out = join(work, 'out');

const manifestPath = resolve('tmp/atlas-release-manifest.json');
// CIV-4852 (Ryan, 2026-12-09, picked 1): --live-release names the release the public pointer (atlas/release.json) serves now,
// read from the public address with a cache-bust as publish-data-release reads it, instead of a local build's manifest. It
// writes only that release's mcp/ folder: no pointer, tiles or GeoJSON.
async function livePointer(): Promise<{ releaseId: string; agencyPrefix: string }> {
  const res = await fetch(`${r2PublicUrl('atlas/release.json')}?v=${Date.now().toString(36)}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Could not read atlas/release.json: HTTP ${res.status}.`);
  const live = await res.json() as Partial<ReleaseManifest>;
  if (!live.releaseId || !/^release-[a-z0-9]+$/.test(live.releaseId)) throw new Error('atlas/release.json has no valid releaseId.');
  const agencyPrefix = releaseAgenciesPrefix((live as ReleaseManifest).releaseId);
  if (live.agencyPrefix !== agencyPrefix) throw new Error(`atlas/release.json's agencyPrefix is not ${agencyPrefix}.`);
  return { releaseId: live.releaseId, agencyPrefix };
}
const release = liveRelease ? await livePointer() : existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) as { releaseId: string; agencyPrefix: string } : null;
if (!release && !dryRun) throw new Error('No tmp/atlas-release-manifest.json: run build-pmtiles first (or use --dry-run).');
const releaseId = release?.releaseId ?? `dry-run-${process.env.GITHUB_RUN_ID ?? 'local'}`;

const catalog = (JSON.parse(readFileSync(resolve('public/data/catalog-public.json'), 'utf8')) as { agencies: Array<{ slug: string }> }).agencies
  .filter(a => agencyShows(a.slug, 'map', 'public') && (!only || only.includes(a.slug))).map(a => a.slug);

rmSync(work, { recursive: true, force: true });
mkdirSync(routes, { recursive: true });

// 0. CIV-3236 (#1964): Studio's buses-needed and schedule-change files, from where Studio reads them (the private bucket's
// studio/files/), for each one this run didn't build. The daily refresh builds none, so its releases had no comparison
// or buses-needed file while Studio showed them. A file this run built (tmp/studio) wins: it is uploaded there too.
if (process.env.MCP_LIVE_BUCKET) {
  const bucket = privateLiveBucketName(), s3 = getR2Client(), dir = resolve('tmp/studio');
  mkdirSync(dir, { recursive: true });
  let fetched = 0, token: string | undefined;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: STUDIO_FILES_PREFIX, ContinuationToken: token }));
    for (const o of page.Contents ?? []) {
      const name = o.Key!.slice(STUDIO_FILES_PREFIX.length);
      if (!isStudioFileName(name) || existsSync(join(dir, name))) continue;
      const body = await (await s3.send(new GetObjectCommand({ Bucket: bucket, Key: o.Key! }))).Body!.transformToString();
      JSON.parse(body); // never pass on a broken file
      writeFileSync(join(dir, name), body); fetched++;
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  console.log(`Studio files: ${fetched} from the private bucket.`);
} else console.log('Studio files: MCP_LIVE_BUCKET not set, so only those this run built (tmp/studio).');

// 1. Route files, one flat folder of <slug>.json (the layout the disk store reads with ATLAS_MCP_DATA_DIR).
const missing: string[] = [];
if (dataDir) {
  for (const slug of catalog) {
    const file = [join(dataDir, slug, `${slug}.json`), join(dataDir, `${slug}.json`)].find(f => existsSync(f));
    if (file) symlinkSync(resolve(file), join(routes, `${slug}.json`)); else missing.push(slug);
    // CIV-3205 timetables; CIV-5390 stop edges (stop_frequency's own trips and from / until words at each stop).
    for (const sidecar of MCP_ROUTE_SIDECARS) {
      const side = file?.replace(/\.json$/, `-${sidecar}.json`);
      if (side && existsSync(side)) symlinkSync(resolve(side), join(routes, `${slug}-${sidecar}.json`));
    }
  }
} else {
  await runWithConcurrency(catalog.map(slug => async () => {
    const body = await r2Get(`${release!.agencyPrefix}/${slug}.json`);
    if (body == null) { missing.push(slug); return; }
    writeFileSync(join(routes, `${slug}.json`), body);
    // CIV-3205: the timetable this run staged (--timetable-prefix, the run prefix), else the published one; none is fine.
    const tt = (timetablePrefix ? await r2Get(`${timetablePrefix}/${slug}-timetable.json`) : null) ?? await r2Get(`atlas/${slug}-timetable.json`);
    if (tt != null) { writeFileSync(join(routes, `${slug}-timetable.json`), tt); timetables++; }
    // CIV-5390: the stop-edges file the app reads beside the agency file; without it stop_frequency read each row's trips
    // at its measuring stop (YRT 85 at Rutherford GO Platform 5, Evening: "5 trips" where 2 leave).
    const edges = await r2Get(`${release!.agencyPrefix}/${slug}-stop-edges.json`);
    if (edges != null) { writeFileSync(join(routes, `${slug}-stop-edges.json`), edges); stopEdgeFiles++; }
  }), 6);
}
console.log(`Route files: ${catalog.length - missing.length} of ${catalog.length} public agencies${missing.length ? ` (none for ${missing.sort().join(', ')})` : ''}.${dataDir ? '' : ` Timetables: ${timetables}. Stop edges: ${stopEdgeFiles}.`}`);

// 2. History: the file this run built, else the public one.
let historyFile = opt('--history-file');
if (!historyFile || !existsSync(historyFile)) {
  historyFile = join(work, 'history-config.json');
  // Read from the bucket, not the cached public URL: build-history has only just written it.
  const body = await r2Get('atlas/history-config.json');
  if (body == null) throw new Error('atlas/history-config.json is missing.');
  writeFileSync(historyFile, body);
}

// 3. The split files (with the ranking index, from the same summaries), with the script the local server uses.
const env = { ...process.env, ATLAS_ROOT: process.cwd(), ATLAS_MCP_DATA_DIR: routes, ATLAS_MCP_HISTORY_FILE: resolve(historyFile), ATLAS_MCP_RELEASE: releaseId };
const run = spawnSync(process.execPath, [resolve('node_modules/tsx/dist/cli.mjs'), 'mcp/splitRelease.ts', out, ...(only ?? [])], { env, stdio: 'inherit' });
if (run.status !== 0) throw new Error(`mcp/splitRelease.ts failed (exit ${run.status}).`);

// Live figures (CIV-1860) are not in the release: they go to a private bucket (mcp/releaseLivePrivate.ts).

// 4. Upload what changed, manifest last.
// CIV-6257: the morning rebuild leaves unchanged files as the publish wrote them, so both write the same 5-minute cache (a
// publish used to say "never changes", and a file skipped one morning and changed on a later one could then stay stale).
const manifestFile = join(out, splitPaths.manifest);
writeFileSync(manifestFile, JSON.stringify({ ...JSON.parse(readFileSync(manifestFile, 'utf8')) as SplitManifest, cacheSeconds: MCP_FILE_CACHE_SECONDS } satisfies SplitManifest));
const files: string[] = [];
const walk = (dir: string) => { for (const name of readdirSync(dir)) { const p = join(dir, name); if (statSync(p).isDirectory()) walk(p); else files.push(relative(out, p)); } };
walk(out);
const bytes = files.reduce((n, f) => n + statSync(join(out, f)).size, 0);
const prefix = releaseMcpPrefix(releaseId);
// CIV-4852: a live release's files are rewritten in place, so the public address (the local server, the Worker without its
// binding) must show them soon.
const cacheControl = `public, max-age=${MCP_FILE_CACHE_SECONDS}`;
/** What the folder holds in R2 now, by key. */
const inR2 = async () => new Map((await r2ListObjects(`${prefix}/`)).map(o => [o.key, o]));
/** The built files to send: all of them when the folder's manifest doesn't say they were sent with this cache time. */
async function changedFiles(built: ReadonlyMap<string, BuiltFile>): Promise<string[]> {
  const published = await r2Get(`${prefix}/${splitPaths.manifest}`);
  const sameCache = published != null && (JSON.parse(published) as SplitManifest).cacheSeconds === MCP_FILE_CACHE_SECONDS;
  return sameCache ? filesToSend(built, await inR2()) : [...built.keys()];
}
const body = files.filter(f => f !== splitPaths.manifest);
const builtFiles = () => new Map(body.map(f => {
  const bytes = readFileSync(join(out, f));
  return [`${prefix}/${f}`, { size: bytes.length, md5: createHash('md5').update(bytes).digest('hex') }];
}));
const report = { releaseId, dryRun, prefix, files: files.length, megabytes: Math.round(bytes / 1e5) / 10, agencies: catalog.length - missing.length, missing: missing.sort() };
writeFileSync(join(work, 'report.json'), JSON.stringify(report, null, 2));
if (dryRun) {
  console.log(`Dry run: ${files.length} MCP files (${report.megabytes} MB) built for ${releaseId}; would upload to ${prefix}/. Nothing uploaded.`);
  // With --live-release and read-only keys: what the morning run would send.
  if (liveRelease) console.log(`Dry run: ${(await changedFiles(builtFiles())).length} of ${body.length} files would be sent.`);
  console.log(`Dry run: ${files.length} files, ${bytes} bytes. Keys:\n${files.map(f => `  ${prefix}/${f}`).join('\n')}`);
} else {
  const built = builtFiles();
  const send = await changedFiles(built);
  console.log(`Sending ${send.length} of ${body.length} MCP files; the other ${body.length - send.length} are in R2 with the same content.`);
  await runWithConcurrency(send.map(key => async () => { await r2PutFile(key, join(out, key.slice(prefix.length + 1)), 'application/json', { cacheControl }); }), MCP_UPLOAD_CONCURRENCY);
  // CIV-5857: every file, sent or skipped, is in R2 as built before the manifest (which publish requires) goes up.
  const problems = uploadProblems(built, await inR2());
  if (problems.length) throw new Error(`${problems.length} MCP files are not in R2 as built; no manifest written:\n${problems.slice(0, 50).join('\n')}`);
  console.log(`Checked: all ${body.length} MCP files are in R2 with their built content.`);
  await r2PutFile(`${prefix}/${splitPaths.manifest}`, manifestFile, 'application/json', { cacheControl });
  console.log(`${prefix}/ holds this build's ${files.length} MCP files (${report.megabytes} MB).`);
}
