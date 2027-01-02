/**
 * Builds a data release's Atlas Studio MCP files and uploads them to atlas/releases/<releaseId>/mcp/ (CIV-1855), the
 * folder the hosted MCP Worker reads once the release pointer names that release. Runs in the release workflows after
 * the release's agency files are uploaded and History is rebuilt, before the pointer moves.
 *
 *   npx tsx mcp/releaseMcpFiles.ts                         # publish: the release in tmp/atlas-release-manifest.json
 *   npx tsx mcp/releaseMcpFiles.ts --dry-run --data-dir tmp/derived-reprocess
 *   npx tsx mcp/releaseMcpFiles.ts --dry-run --data-dir <folder> --only ttc,hamilton   # a quick local check
 *   npx tsx mcp/releaseMcpFiles.ts --build-only             # CIV-7610: built from build-pmtiles --build-only's folder; nothing uploaded
 *   npx tsx mcp/releaseMcpFiles.ts --upload-built           # then uploaded, or an upload that broke off finished
 *   npx tsx mcp/releaseMcpFiles.ts --live-release           # CIV-4852: the daily deploy rebuilds the live release's MCP files
 *
 * Steps: route files (the release's own agency files, downloaded, or a local folder with --data-dir), History
 * (--history-file, else atlas/history-config.json read from the bucket, which build-history has just written), then
 * splitRelease.ts with that release id (it also builds the ranking index from the summaries it makes), the Live reliability files for each agency Live publishes (CIV-1860), then the
 * upload of the files the live release doesn't already serve with the same content (CIV-6257, CIV-6370: unchanged groups stay
 * where they are and the manifest's `reuse` names their release). manifest.json goes up last: the Worker counts a release as
 * ready only once it exists. --dry-run builds everything and uploads nothing; with --count-writes it also says how many files
 * a publish would write, which lists the live release's whole folder in R2 (CIV-7619: billed, so not on every dry run). A summary is written to
 * tmp/mcp-release/report.json.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { getR2Client, privateLiveBucketName, r2Get, r2ListObjects, r2PublicUrl, r2PutFile } from '../pipeline/r2';
import { MCP_FILE_CACHE_SECONDS, MCP_UPLOAD_CONCURRENCY, type BuiltFile, type ListedFile } from './uploadCheck';
import { type ReusePlan, planReuse, reuseHolders, servedFiles, servedManifest, servedProblems, uploadBatches, type HeldFile } from './releaseReuse';
import { hostedReads } from './hostedReads';
import { createHash } from 'node:crypto';
import { s3Text } from '../shared/storedText';
import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { STUDIO_FILES_PREFIX, isStudioFileName } from '../shared/studioFiles';
import { runWithConcurrency } from '../pipeline/utils';
import { MCP_READS_COMPRESSED_PACKS, MCP_READS_OWN_FILES, MCP_READS_PACKS, MCP_READS_REUSE, MCP_ROUTE_SIDECARS, mcpHolderOf, splitPaths, type SplitManifest } from '../shared/mcpSplitStore';
import { compressed, compressPacks } from '../pipeline/compressedFiles';
import { packFolder } from './packFolder';
import { carryServiceDates } from './serviceDatesFile';
import type { ServiceDateTable } from '../shared/serviceDates';
import { assertKnownFlags } from '../pipeline/cliFlags';
import { agencyShows } from '../shared/agencyShows.js';
import type { ReleaseManifest } from '../pipeline/releaseGuard.js';
import { releaseAgenciesPrefix, releaseMcpPrefix } from '../shared/rules/paths.js';
import { agencyFileKey, agencyHolder, TIMETABLE_SUFFIX } from '../shared/agencyReuse.js';
import { readReleaseTimetable, sharedTimetableLine, type TimetablePointer } from '../shared/releaseTimetable.js';
import { BUILD_DIR, BUILT_RELEASE_FILE, RELEASE_AGENCIES_DIR } from '../pipeline/builtRelease.js';
import { cutList } from './listCut.js';

assertKnownFlags(process.argv.slice(2), { '--dry-run': 'flag', '--data-dir': 'value', '--only': 'value', '--history-file': 'value', '--live-release': 'flag', '--build-only': 'flag', '--upload-built': 'flag', '--count-writes': 'flag' }); // CIV-3017: a mistyped flag must not turn into a real write
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const dataDir = opt('--data-dir');
const only = opt('--only')?.split(',').filter(Boolean);
const liveRelease = args.includes('--live-release');
// CIV-7610: the release workflows build every file first and upload only once nothing can fail but the upload itself.
const buildOnly = args.includes('--build-only'), uploadBuilt = args.includes('--upload-built');
if ((buildOnly && (uploadBuilt || dryRun)) || (liveRelease && (buildOnly || uploadBuilt))) throw new Error('--build-only and --upload-built go alone, and never with --live-release.');
const work = resolve('tmp/mcp-release');
const routes = join(work, 'routes');
const out = join(work, 'out');

const manifestPath = resolve('tmp/atlas-release-manifest.json');
// CIV-4852 (Ryan, 2026-12-09, picked 1): --live-release names the release the public pointer (atlas/release.json) serves now,
// read from the public address with a cache-bust as publish-data-release reads it, instead of a local build's manifest. It
// writes only that release's mcp/ folder: no pointer, tiles or GeoJSON.
async function livePointer(): Promise<TimetablePointer> {
  const res = await fetch(`${r2PublicUrl('atlas/release.json')}?v=${Date.now().toString(36)}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Could not read atlas/release.json: HTTP ${res.status}.`);
  const live = await res.json() as Partial<ReleaseManifest>;
  if (!live.releaseId || !/^release-[a-z0-9]+$/.test(live.releaseId)) throw new Error('atlas/release.json has no valid releaseId.');
  const agencyPrefix = releaseAgenciesPrefix((live as ReleaseManifest).releaseId);
  if (live.agencyPrefix !== agencyPrefix) throw new Error(`atlas/release.json's agencyPrefix is not ${agencyPrefix}.`);
  return { releaseId: live.releaseId, agencyPrefix, agencyReuse: live.agencyReuse, agencyTimetables: live.agencyTimetables, sourcePrefix: live.sourcePrefix };
}
// CIV-7610: with --build-only the release isn't uploaded yet: its manifest and agency files are in build-pmtiles' folder. A resumed
// rebuild has no such folder: its release is already in R2, named by the local manifest.
const builtReleaseFile = resolve(BUILD_DIR, BUILT_RELEASE_FILE);
const localBuild = buildOnly && existsSync(builtReleaseFile) ? (JSON.parse(readFileSync(builtReleaseFile, 'utf8')) as { manifest: TimetablePointer }).manifest : null;
/** Is this file of the agency's still in the build's folder? */
const builtHere = (slug: string, suffix: string): boolean => !!localBuild && agencyHolder(localBuild, slug, suffix) === localBuild.releaseId;
/** One of the release's agency files: from the build's folder, or from the release that holds it in R2. */
const agencyFile = async (slug: string, suffix = ''): Promise<string | null> => {
  if (!builtHere(slug, suffix)) return r2Get(agencyFileKey(release!, slug, suffix)); // CIV-6370: where the release holds it
  const file = resolve(BUILD_DIR, RELEASE_AGENCIES_DIR, `${slug}${suffix}.json`);
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
};
const release = localBuild ? localBuild : liveRelease ? await livePointer() : existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) as TimetablePointer : null;
if (!release && !dryRun) throw new Error('No tmp/atlas-release-manifest.json: run build-pmtiles first (or use --dry-run).');
const releaseId = release?.releaseId ?? `dry-run-${process.env.GITHUB_RUN_ID ?? 'local'}`;

const catalog = (JSON.parse(readFileSync(resolve('public/data/catalog-public.json'), 'utf8')) as { agencies: Array<{ slug: string }> }).agencies
  .filter(a => agencyShows(a.slug, 'map', 'public') && (!only || only.includes(a.slug))).map(a => a.slug);

const missing: string[] = [];
let unpackedCount = 0;
let datesKept: Awaited<ReturnType<typeof carryServiceDates>> = null;
const hosted = await hostedReads();
const cannotPack = hosted.cannot(MCP_READS_PACKS, 'packs'), cannotReuse = hosted.cannot(MCP_READS_REUSE, 'reused files'), cannotShare = hosted.cannot(MCP_READS_OWN_FILES, 'a partly reused folder');
const cannotCompress = hosted.cannot(MCP_READS_COMPRESSED_PACKS, 'compressed packs');

/** Steps 0 to 3b: every file of the release's mcp/ folder, built in `out`. */
async function buildFiles(): Promise<void> {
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
        const body = await s3Text(await s3.send(new GetObjectCommand({ Bucket: bucket, Key: o.Key! })));
        JSON.parse(body); // never pass on a broken file
        writeFileSync(join(dir, name), body); fetched++;
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    console.log(`Studio files: ${fetched} from the private bucket.`);
  } else console.log('Studio files: MCP_LIVE_BUCKET not set, so only those this run built (tmp/studio).');

  let timetables = 0;
  const sharedTimetables: string[] = [];
  let stopEdgeFiles = 0;
  // 1. Route files, one flat folder of <slug>.json (the layout the disk store reads with ATLAS_MCP_DATA_DIR).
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
      const body = await agencyFile(slug);
      if (body == null) { missing.push(slug); return; }
      writeFileSync(join(routes, `${slug}.json`), body);
      // CIV-7775: the release's own timetable; the shared one only for a release that has none. None at all is fine.
      const tt = builtHere(slug, TIMETABLE_SUFFIX) ? await agencyFile(slug, TIMETABLE_SUFFIX) : await readReleaseTimetable(release!, slug, r2Get, s => sharedTimetables.push(s));
      if (tt != null) { writeFileSync(join(routes, `${slug}-timetable.json`), tt); timetables++; }
      // CIV-5390: the stop-edges file the app reads beside the agency file; without it stop_frequency read each row's trips
      // at its measuring stop (YRT 85 at Rutherford GO Platform 5, Evening: "5 trips" where 2 leave).
      const edges = await agencyFile(slug, '-stop-edges');
      if (edges != null) { writeFileSync(join(routes, `${slug}-stop-edges.json`), edges); stopEdgeFiles++; }
    }), 6);
    if (sharedTimetables.length) console.log(sharedTimetableLine(releaseId, sharedTimetables));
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

  // 3a. CIV-7507: what each of the next weeks' dates runs. Only the live table's entries that still hold are carried over here; the rest are
  // made after this by mcp/releaseServiceDates.ts, a step of its own, so the table can never hold a release.
  datesKept = await carryServiceDates(out, routes, catalog, releaseId, async () => {
    const live = dataDir ? null : await r2Get(`${releaseMcpPrefix((await livePointer()).releaseId)}/${splitPaths.serviceDates}`);
    return live ? JSON.parse(live) as ServiceDateTable : null;
  });

  // Live figures (CIV-1860) are not in the release: they go to a private bucket (mcp/releaseLivePrivate.ts).

  // 3b. CIV-6370 fix 3: each agency's per-route files (rows, timetable shards, History routes) go into one pack file per
  // agency, so a release writes about 2 objects an agency where it wrote one a route. Only once the hosted MCP reads packs
  // (its /health `reads`), since a manifest it can't follow would break every route answer; a dry run always packs, to count.
  // Every packed file is read back through the same reader the local server uses and must equal the file as built.
  unpackedCount = (() => { let n = 0; const count = (dir: string) => { for (const name of readdirSync(dir)) { const p = join(dir, name); if (statSync(p).isDirectory()) count(p); else n++; } }; count(out); return n; })();
  // CIV-6257: said as a warning on the run, since a release that can't pack or reuse writes every file and costs money.
  if (!dryRun) for (const why of new Set([cannotPack, cannotReuse, cannotShare])) if (why) console.log(`::warning::This release writes more MCP files than it needs to: ${why}.`);
  const packReason = dryRun ? null : cannotPack;
  if (packReason) console.log(`Packs: not used (${packReason}); ${unpackedCount} files.`);
  else {
    // CIV-7969: the files in the packs compressed, which takes about a sixth of the room.
    const compress = compressPacks(cannotCompress, dryRun);
    if (compressPacks(null, dryRun) && cannotCompress) console.log(`::warning::The MCP packs ${dryRun ? 'would go up' : 'go up'} uncompressed: ${cannotCompress}.`);
    const p = await packFolder(out, compress ? compressed : null);
    console.log(`Packs: ${p.before} files became ${p.after}; all ${p.packed} packed files read back as built. The packs take ${Math.round(p.packBytes / 1e6)} MB${compress ? `, ${Math.round(p.plainBytes / 1e6)} MB before compression` : ''}.`);
  }
}

/** CIV-7610: what --build-only leaves beside the files for --upload-built. */
interface BuiltMcp { releaseId: string; missing: string[]; unpackedCount: number; datesKept: typeof datesKept }
const builtMcpFile = join(work, 'built.json');
if (uploadBuilt) {
  if (!existsSync(builtMcpFile)) throw new Error(`No ${builtMcpFile}: run releaseMcpFiles.ts --build-only first.`);
  const was = JSON.parse(readFileSync(builtMcpFile, 'utf8')) as BuiltMcp;
  if (was.releaseId !== releaseId) throw new Error(`The MCP files were built for ${was.releaseId}, not for ${releaseId}.`);
  missing.push(...was.missing);
  unpackedCount = was.unpackedCount;
  datesKept = was.datesKept;
} else await buildFiles();

// 4. Upload what changed, manifest last.
// CIV-6257: the morning rebuild leaves unchanged files as the publish wrote them, so both write the same 5-minute cache (a
// publish used to say "never changes", and a file skipped one morning and changed on a later one could then stay stale).
// CIV-6370: a new release no longer uploads the file groups the live release already serves with the same content: its
// manifest names the release that holds each such group (`reuse`), and readers fetch it there (urlReader).
const manifestFile = join(out, splitPaths.manifest);
const files: string[] = [];
const walk = (dir: string) => { for (const name of readdirSync(dir)) { const p = join(dir, name); if (statSync(p).isDirectory()) walk(p); else files.push(relative(out, p)); } };
walk(out);
const bytes = files.reduce((n, f) => n + statSync(join(out, f)).size, 0);
const prefix = releaseMcpPrefix(releaseId);
// CIV-4852: a live release's files are rewritten in place, so the public address (the local server, the Worker without its
// binding) must show them soon.
const cacheControl = `public, max-age=${MCP_FILE_CACHE_SECONDS}`;
const body = files.filter(f => f !== splitPaths.manifest);
const built: Map<string, BuiltFile> = new Map(body.map(f => {
  const content = readFileSync(join(out, f));
  return [f, { size: content.length, md5: createHash('md5').update(content).digest('hex') }];
}));
/** A release's mcp/ folder as R2 lists it now, by path under mcp/ (listed once per id; `fresh` lists again). */
const listings = new Map<string, Map<string, ListedFile>>();
async function listFolder(id: string, fresh = false): Promise<Map<string, ListedFile>> {
  if (!fresh && listings.has(id)) return listings.get(id)!;
  const base = `${releaseMcpPrefix(id)}/`;
  const listed = new Map((await r2ListObjects(base)).map(o => [o.key.slice(base.length), { size: o.size, etag: o.etag }] as const));
  listings.set(id, listed);
  return listed;
}
const readManifest = async (id: string) => { const m = await r2Get(`${releaseMcpPrefix(id)}/${splitPaths.manifest}`); return m == null ? null : JSON.parse(m) as SplitManifest; };
/** Why this run can't take files from the live release (so it uploads every changed file), or null when it can. */
async function noReuseReason(liveId: string, liveManifest: SplitManifest | null, checkReader: boolean): Promise<string | null> {
  if (!liveManifest) return `the live release ${liveId} has no MCP manifest`;
  if (liveManifest.cacheSeconds !== MCP_FILE_CACHE_SECONDS) return `the live release's MCP files were not sent with the ${MCP_FILE_CACHE_SECONDS}-second cache`;
  // Readers fetch a reused group from its holder only from this code on: never write a manifest the hosted MCP can't follow.
  return checkReader ? cannotReuse : null;
}
/** What to upload: files the live release (or, with --live-release, this release itself) doesn't already serve as built. */
async function plan(checkReader = true): Promise<ReusePlan & { why: string | null; /** The live release's manifest. */ now: SplitManifest | null }> {
  const liveId = liveRelease ? releaseId : await livePointer().then(r => r.releaseId);
  const liveManifest = await readManifest(liveId);
  const why = await noReuseReason(liveId, liveManifest, checkReader);
  const own = await listFolder(releaseId);
  // CIV-6257: a folder whose files went up with another cache time is sent whole once. CIV-6370: a new release's folder
  // with no manifest yet holds only what an earlier try of this same upload sent (a rerun after a failure, the publish
  // retried), all with this cache time, so those files are not sent again: each key is written at most once per content.
  const ownManifest = liveRelease ? liveManifest : await readManifest(releaseId);
  const ownTrusted = ownManifest ? ownManifest.cacheSeconds === MCP_FILE_CACHE_SECONDS : !liveRelease && releaseId !== liveId;
  const ownUsable = ownTrusted ? own : new Map<string, ListedFile>();
  let earlier = new Map<string, HeldFile>();
  if (!why) {
    for (const id of [liveId, ...reuseHolders(liveManifest)]) await listFolder(id);
    earlier = servedFiles(liveId, liveManifest, id => listings.get(id) ?? new Map());
  }
  const share = !(checkReader && cannotShare);
  return { ...planReuse(releaseId, built, earlier, ownUsable, id => listings.get(id) ?? new Map<string, ListedFile>(), share), why, now: liveManifest };
}
const report = { releaseId, dryRun, prefix, files: files.length, megabytes: Math.round(bytes / 1e5) / 10, agencies: catalog.length - missing.length, missing: missing.sort(), serviceDates: datesKept } as Record<string, unknown>;
const say = (p: Awaited<ReturnType<typeof plan>>) => {
  const groups = Object.keys(p.reuse).length;
  const reused = [...built.keys()].filter(f => mcpHolderOf(p, f)).length;
  Object.assign(report, { writes: p.send.length + 1, writesBefore: files.length, reusedGroups: groups, reusedFiles: reused, noReuse: p.why });
  return `${p.send.length + 1} of ${files.length} MCP files to write (the manifest included); ${reused} files in ${groups} groups served from earlier releases, ${p.kept - reused} already in ${prefix}/ as built.${p.why ? ` No reuse: ${p.why}.` : ''}`;
};
if (dryRun) {
  console.log(`Dry run: ${files.length} MCP files (${report.megabytes} MB) built for ${releaseId}; would upload to ${prefix}/. Nothing uploaded.`);
  // CIV-6370 fix 3: the object count with packs against the count without them.
  report.unpackedFiles = unpackedCount;
  console.log(`Dry run: packs make ${files.length} files of ${unpackedCount}.`);
  if (cannotPack) console.log(`Dry run: ${cannotPack}, so a publish now would not pack (${unpackedCount} files).`);
  // CIV-6370: with read-only keys, what a publish (or with --live-release, the morning run) would write.
  // The count leaves out the hosted-MCP check, which is said apart: a dry run shows what the change saves before it deploys.
  if (args.includes('--count-writes')) try {
    console.log(`Dry run: ${say(await plan(false))}`);
    if (cannotReuse) console.log(`Dry run: ${cannotReuse}, so a publish now would write all ${files.length}.`);
  } catch (e) { console.log(`Dry run: no write count (${(e as Error).message}).`); }
  writeFileSync(join(work, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`Dry run: ${files.length} files, ${bytes} bytes. Keys:\n${files.map(f => `  ${prefix}/${f}`).join('\n')}`);
} else if (buildOnly) {
  writeFileSync(builtMcpFile, JSON.stringify({ releaseId, missing: missing.sort(), unpackedCount, datesKept } satisfies BuiltMcp));
  console.log(`Built ${files.length} MCP files (${report.megabytes} MB) for ${releaseId}; nothing uploaded. Upload them with --upload-built.`);
} else {
  const p = await plan();
  console.log(say(p));
  writeFileSync(join(work, 'report.json'), JSON.stringify(report, null, 2));
  // A live release's folder is being read while it is rewritten: uploadBatches gives the order.
  const upload = (batch: readonly string[]) => runWithConcurrency(batch.map(f => async () => { await r2PutFile(`${prefix}/${f}`, join(out, f), 'application/json', { cacheControl }); }), MCP_UPLOAD_CONCURRENCY);
  const { first, last } = uploadBatches(releaseId, p.send, p.now);
  for (const batch of first) await upload(batch);
  // CIV-5857: every built file, sent, skipped or reused, is in R2 as built before the manifest (which publish requires) goes up.
  for (const id of new Set(Object.values(p.reuse))) if (id !== releaseId) await listFolder(id, true);
  await upload(last);
  await listFolder(releaseId, true);
  const problems = servedProblems(releaseId, built, p, id => listings.get(id) ?? new Map());
  if (problems.length) throw new Error(`${problems.length} MCP files are not in R2 as built; no manifest written:\n${cutList(problems, 50).rows.join('\n')}`);
  console.log(`Checked: all ${body.length} MCP files are served as built.`);
  writeFileSync(manifestFile, JSON.stringify(servedManifest(JSON.parse(readFileSync(manifestFile, 'utf8')) as SplitManifest, p, MCP_FILE_CACHE_SECONDS)));
  await r2PutFile(`${prefix}/${splitPaths.manifest}`, manifestFile, 'application/json', { cacheControl });
  console.log(`${prefix}/ serves this build's ${files.length} MCP files (${report.megabytes} MB).`);
}
