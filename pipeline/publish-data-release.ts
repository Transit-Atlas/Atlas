/**
 * Make a built data release public by pointing atlas/release.json at it.
 *
 * Fails closed: the pointer only moves when the uploaded map tiles and the
 * uploaded agency snapshots carry the same release stamp, the upload finished,
 * the release was built under this code's tile rules, and it is newer than the
 * release already public. Showing the previous consistent release beats
 * showing a mismatched one.
 *
 * It also holds a release the live code can't serve (CIV-3988, #2163): its
 * Atlas Studio MCP files must be up, and the hosted MCP's /health must say the
 * deployed code reads its route schema and tile rules. A new tile rules version
 * goes live only after the daily deploy ships code that reads it.
 *
 * Before the pointer moves, the release diff gate (releaseDiff.ts) compares
 * every agency snapshot in the new release with the public release and refuses
 * on any red flag (drops, lost modes, identical agencies, emptied agencies,
 * broad headway shifts, expired service). Accept a reviewed flag with
 * `--allow <slug>:<flag>` (or reviewed drops with `--allow-drop`). The report
 * is written to tmp/release-diff/<releaseId>.md and .json.
 */
import fs from 'fs';
import { execFileSync, spawnSync } from 'child_process';
import path from 'path';
import { PMTiles } from 'pmtiles';
import './loadEnv.js';
import { r2DeleteKeys, r2Get, r2ListObjects, r2Put } from './r2.js';
import { pruneOldReleases } from './pruneReleases.js';
import { RELEASE_HISTORY_KEY, appendReleaseHistory, markWentBackPast, releaseHistoryFromText } from '../shared/releaseHistory.js';
import { bumpPublicDataVersion } from './dataVersion.js';
import { isBuiltIntoTiles, type TileInclusionAgency } from './pmtilesCoverage.js';
import { R2_PUBLIC_URL } from '../shared/config.js';
import { MCP_PILOT_ORIGIN } from '../shared/mcpTesters.js';
import { MCP_WORKERS_DEV_ORIGIN } from '../shared/rules/paths.js';
import { runWithConcurrency } from './utils.js';
import { gateOverridesForRun, publicBucketGetter, unknownOverrideSlugs } from './releaseDiff.js';
import { ensureRev, runReleaseGate } from './releaseGateRun.js';
import {
  currentCodeVersion,
  liveCodePublishError,
  manifestShapeError,
  MCP_HEALTH_RETRY_MS,
  readMcpHealth,
  askMcpHealth,
  askReleaseFile,
  publicAgenciesMissingFromRelease,
  releaseFileExists,
  publicCatalogSlugs,
  RELEASE_STAMP_FIELD,
  releasePrefixOf,
  releasePublishError,
  type ReleaseManifest,
} from './releaseGuard.js';
import { assertKnownFlags } from './cliFlags.js';
import { RELEASE_POINTER_KEY, STRETCHES_SUFFIX } from '../shared/rules/paths.js';
import { agencyFileKey, agencyHolder } from '../shared/agencyReuse.js';

assertKnownFlags(process.argv.slice(2), { '--allow-drop': 'flag', '--prune-dry-run': 'flag', '--allow': 'value' }); // CIV-3017: a mistyped flag must not turn into a real write
// CIV-5222: Ryan's approved holds (config/gate-approvals.json) count as --allow.
const overrides = gateOverridesForRun(process.argv.slice(2));
const indexAgencies = (JSON.parse(fs.readFileSync('public/data/index.json', 'utf8')) as { agencies?: Array<Record<string, unknown>> }).agencies ?? [];
const overrideErrors = [...overrides.errors, ...unknownOverrideSlugs(overrides, indexAgencies.map(a => String(a.slug)))];
if (overrideErrors.length) throw new Error(overrideErrors.join('\n'));

const manifestPath = path.resolve('tmp/atlas-release-manifest.json');
if (!fs.existsSync(manifestPath)) {
  throw new Error(`Missing ${manifestPath}; run build-pmtiles and verify coverage first.`);
}
const local = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Partial<ReleaseManifest>;
const shapeError = manifestShapeError(local);
if (shapeError) throw new Error(`Refusing to publish: ${shapeError}`);
const manifest = local as ReleaseManifest;

const base = R2_PUBLIC_URL.replace(/\/$/, '');
const bust = `v=${Date.now().toString(36)}`;

async function fetchJson(key: string): Promise<Record<string, unknown> | null> {
  // CIV-7851: tried again after a 429 or a 5xx, as the file checks below are: one such answer stopped the whole publish.
  const response = await askReleaseFile(`${base}/${key}?${bust}`, 'GET');
  return response && await response.json() as Record<string, unknown>;
}

async function pmtilesName(key: string): Promise<unknown> {
  const metadata = await new PMTiles(`${base}/${key}?${bust}`).getMetadata() as { name?: unknown };
  return metadata?.name;
}

/** Agencies build-pmtiles includes; sample a few plus any just-refreshed ones. */
const includedSlugs = indexAgencies
  .filter(a => isBuiltIntoTiles(a as TileInclusionAgency))
  .map(a => String(a.slug));

function sampleAgencySlugs(): string[] {
  const included = includedSlugs;
  const requested = (process.env.PMTILES_REMOTE_SMOKE_SLUGS ?? '').split(',').map(s => s.trim()).filter(s => included.includes(s));
  const stride = Math.max(1, Math.floor(included.length / 4));
  const spread = included.filter((_, i) => i % stride === 0).slice(0, 4);
  return [...new Set([...requested, ...spread])];
}

const agencyStamps: Record<string, unknown> = {};
// CIV-6370: an agency the manifest takes from an earlier release is read there and carries that release's stamp.
const agencyStampHolders: Record<string, string> = {};
for (const slug of sampleAgencySlugs()) {
  const holder = agencyHolder(manifest, slug);
  const sample = async (suffix: string, optional: boolean) => {
    const file = await fetchJson(agencyFileKey(manifest, slug, suffix));
    if (!file && optional) return;
    agencyStamps[`${slug}${suffix}`] = file ? file[RELEASE_STAMP_FIELD] : 'missing';
    if (holder !== manifest.releaseId) agencyStampHolders[`${slug}${suffix}`] = holder;
  };
  await sample('', false);
  // CIV-321: the beta sections file is optional, but one copied into the release must be this release's.
  await sample('-sections', true);
  // CIV-4437: the per-stop edges file, likewise this release's when copied in.
  await sample('-stop-edges', true);
  // CIV-1092: the stretch lines, likewise.
  await sample(STRETCHES_SUFFIX, true);
}

const error = releasePublishError({
  local: manifest,
  remote: await fetchJson(`${releasePrefixOf(manifest)}/manifest.json`) as Partial<ReleaseManifest> | null,
  current: await fetchJson(RELEASE_POINTER_KEY) as Partial<ReleaseManifest> | null,
  pmtilesName: await pmtilesName(manifest.pmtilesKey),
  overviewPmtilesName: await pmtilesName(manifest.overviewPmtilesKey),
  agencyStamps,
  agencyStampHolders,
  codeVersion: currentCodeVersion(),
});
if (error) throw new Error(`Refusing to publish data release: ${error}`);

// CIV-3988 (#2163): the live code must read this release and its MCP files must be up, or the map and the hosted MCP
// go dark the moment the pointer moves (a tile-rules-6 release went live while the deployed code read only 4 and 5).
const healthUnreachable: string[] = [];
async function mcpHealthOnce(): Promise<unknown> {
  healthUnreachable.length = 0;
  return askMcpHealth([MCP_PILOT_ORIGIN, MCP_WORKERS_DEV_ORIGIN], healthUnreachable);
}
// Tests set ATLAS_MCP_HEALTH_RETRY_MS=0 so a refused answer doesn't wait a minute.
const healthRetryMs = Number(process.env.ATLAS_MCP_HEALTH_RETRY_MS ?? MCP_HEALTH_RETRY_MS);
const health = await readMcpHealth(mcpHealthOnce, undefined, healthRetryMs);
const liveCodeError = liveCodePublishError(manifest, health, await fetchJson(`${releasePrefixOf(manifest)}/mcp/manifest.json`), healthUnreachable);
if (liveCodeError) throw new Error(`Refusing to publish data release: ${liveCodeError}`);

// Every agency in the public catalog must have a route file in this release,
// or production shows "Couldn't load" for it (#757, #759). Existence only: an
// agency that wasn't refreshed still has its older file copied into the release.
const publicSlugs = publicCatalogSlugs(indexAgencies);
const presentSlugs = new Set((await runWithConcurrency(
  publicSlugs.map(slug => async () => (await releaseFileExists(`${base}/${agencyFileKey(manifest, slug, '')}?${bust}`)) ? slug : null),
  6,
)).filter((slug): slug is string => slug !== null));
const missingPublic = publicAgenciesMissingFromRelease(indexAgencies, slug => presentSlugs.has(slug));
if (missingPublic.length) {
  throw new Error(`Refusing to publish data release ${manifest.releaseId}: ${missingPublic.length} public agencies have no route file in it: ${missingPublic.join(', ')}. `
    + 'Hide each one (shows + issueUrl) or refresh it into a release first.');
}
console.log(`All ${publicSlugs.length} public agencies have a route file in ${manifest.releaseId}.`);
// CIV-5881: and its stretch lines (CIV-1092), every public agency, not only the 4 sampled for stamps above: the map's
// "Combine shared stretches" reads `<slug>-stretches.json` from the release for every agency in view.
const stretchSlugs = new Set((await runWithConcurrency(
  publicSlugs.map(slug => async () => (await releaseFileExists(`${base}/${agencyFileKey(manifest, slug, STRETCHES_SUFFIX)}?${bust}`)) ? slug : null),
  6,
)).filter((slug): slug is string => slug !== null));
const missingStretches = publicAgenciesMissingFromRelease(indexAgencies, slug => stretchSlugs.has(slug));
if (missingStretches.length) {
  throw new Error(`Refusing to publish data release ${manifest.releaseId}: ${missingStretches.length} public agencies have no stretches file in it: ${missingStretches.join(', ')}. `
    + 'Refresh or reprocess each one into a release first.');
}
console.log(`All ${publicSlugs.length} public agencies have a stretches file in ${manifest.releaseId}.`);

// Release diff gate: every agency in the new release against the public one, as uploaded. The build ran the same gate before
// its first upload (releasePreflight.ts, CIV-6370); it runs again here because the live release may have changed since.
const currentRelease = await fetchJson(RELEASE_POINTER_KEY) as Partial<ReleaseManifest> | null;
const getPublic = publicBucketGetter(base);
const { kept, keptFrom, blocked: stillBlocked } = await runReleaseGate({
  manifest, currentRelease, indexAgencies, includedSlugs, overrides, base, getPublic, getNext: getPublic, source: 'publish-data-release',
});
if (kept.length) {
  manifest.agencyReuse = { ...(manifest.agencyReuse ?? {}), ...Object.fromEntries(kept.map(slug => [slug, agencyHolder(keptFrom!, slug)])) };
  console.log(`Kept on live files (future-start): ${kept.map(slug => `${slug} from ${manifest.agencyReuse![slug]}`).join(', ')}`);
}
if (stillBlocked.length) {
  throw new Error(`Refusing to publish data release ${manifest.releaseId}: the release diff gate blocked ${stillBlocked.join(', ')}. `
    + 'Fix the data, or rerun publish-data-release with --allow <slug>:<flag> for each reviewed red flag.');
}

// CIV-7370: how many agencies' files each version of the code built. codeVersion only names the code that put the release together.
// Counted once the release's agencies are settled, each from the folder it is served from. Imported here, as pruneRuns below, for an
// older commit's tree without the module. A failure leaves the count out and never blocks the publish.
try {
  const { keptOnDisk } = await import('./releaseReadsOnDisk.js');
  const { agenciesByCode, builtCommitOf, codeVersionLines, noFileLine, readsPastStamp } = await import('./releaseCodeVersions.js');
  // CIV-7838: the release check just above read each of these files, and a run that keeps its reads (ATLAS_RELEASE_READS) finds them on
  // disk. Any other is read from storage, where a refused read stops the count instead of passing for a missing file.
  const readFile = keptOnDisk(r2Get);
  const noFile: string[] = [];
  const commits = (await runWithConcurrency(includedSlugs.map(slug => async () => {
    const text = await readFile(agencyFileKey(manifest, slug, ''));
    if (text === null) { noFile.push(slug); return []; }
    if (!readsPastStamp(text)) throw new Error(`${slug}: no build stamp or routes in its file`);
    return [builtCommitOf(text)];
  }), 6)).flat();
  // A minute for the dates in all: the commits after that are listed with no date.
  const datesBy = Date.now() + 60_000;
  manifest.agenciesByCode = agenciesByCode(commits, commit => {
    if (Date.now() < datesBy) ensureRev(commit);
    try {
      return execFileSync('git', ['show', '-s', '--format=%cI', commit], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
    } catch {
      return null;
    }
  });
  const lines = [...codeVersionLines(manifest.agenciesByCode), ...noFileLine(noFile)];
  const title = `The code that built each agency's file in ${manifest.releaseId} (${commits.length} of ${includedSlugs.length} agencies)`;
  console.log(`${title}:\n  ${lines.join('\n  ')}`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### ${title}\n\n${lines.map(line => `- ${line}`).join('\n')}\n`);
} catch (err) {
  console.warn(`::warning::The release's count of agencies by code version was left out: ${err instanceof Error ? err.message : err}`);
}

await r2Put(RELEASE_POINTER_KEY, JSON.stringify(manifest, null, 2));
await bumpPublicDataVersion(`release ${manifest.releaseId}`);
// Public list of every release, read by the changelog page. A failure here must not undo or
// hide the publish above, and an unreadable existing file is never overwritten.
// CIV-7815: read straight from storage (the public address refuses GitHub's machines when busy). The release this one
// replaces is added too, so one an earlier publish couldn't add gets on the list here.
let listProblem = '';
try {
  const history = releaseHistoryFromText(await r2Get(RELEASE_HISTORY_KEY));
  const replaced = { releaseId: currentRelease?.releaseId, generatedAt: currentRelease?.generatedAt };
  await r2Put(RELEASE_HISTORY_KEY, JSON.stringify(
    markWentBackPast(appendReleaseHistory(history, replaced, { releaseId: manifest.releaseId, generatedAt: manifest.generatedAt }), replaced.releaseId, manifest.releaseId), null, 2));
} catch (err) {
  listProblem = `The list of past releases (${RELEASE_HISTORY_KEY}) was not updated: ${err instanceof Error ? err.message : err}`;
}
// Retention: keep the live release plus the previous two. Like the history write, a failure
// here never undoes the publish. The clean-up decides by that list, so without it nothing is deleted.
let pruneProblem = '';
if (!listProblem) {
  try {
    await pruneOldReleases({ dryRun: process.argv.includes('--prune-dry-run') });
  } catch (err) {
    pruneProblem = `Pruning old releases failed: ${err instanceof Error ? err.message : err}`;
  }
}
const cleanupNeedsLook = (said: string) => {
  console.error(`::error title=Release published, clean-up needs a look::${said.replace(/\s+/g, ' ')}`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### Release published, clean-up needs a look\n\n${said}\n`);
};
if (listProblem || pruneProblem) cleanupNeedsLook(listProblem ? `${listProblem}. No old release was deleted, and none will be until the list names the live one.` : pruneProblem);
// Old rebuild folders, atlas/runs/<run id>/ (CIV-6066): listed, then deleted, after every release, within
// the limits in runsPrune.ts. Imported here, not at the top: publish-built-release runs this file on an
// older commit's tree, which may not have the module.
try {
  const [{ pruneOldRuns }, { DELETE_OLD_RUNS_AFTER_RELEASE }] = await Promise.all([import('./pruneRuns.js'), import('./runsPrune.js')]);
  await pruneOldRuns({ dryRun: !DELETE_OLD_RUNS_AFTER_RELEASE || process.argv.includes('--prune-dry-run') });
} catch (err) {
  console.warn(`::warning::Release published, but old rebuild folders were not cleaned up: ${err instanceof Error ? err.message : err}`);
}
// Search index files no release names any more (CIV-1056) are deleted after every release: Ryan, 2026-12-28, "now and from here on"
// (CIV-7193), once the first delete's list had been read. After the release prune, so it keeps exactly what the remaining
// releases name; when that prune didn't finish, it only lists. Imported here for the same reason as pruneRuns.
try {
  const [{ pruneSearchIndex }, { r2ListOneLevel }] = await Promise.all([import('./searchPrune.js'), import('./r2.js')]);
  await pruneSearchIndex({ dryRun: Boolean(listProblem || pruneProblem) || process.argv.includes('--prune-dry-run') }, { getText: r2Get, listObjects: r2ListObjects, listLevel: r2ListOneLevel, deleteKeys: r2DeleteKeys });
} catch (err) {
  // An error, not a warning: it can mean a file a release needs is gone.
  cleanupNeedsLook(`Cleaning up unused search files failed: ${err instanceof Error ? err.message : err}`);
}
// A published manifest must not be publishable again from a later run.
fs.rmSync(manifestPath);
console.log(`Published Atlas data release ${manifest.releaseId} (${Object.keys(agencyStamps).length} agency snapshots and both tile archives verified).`);

// Refresh the agency page summaries (shared/data/agency-pages*.json) from the release that just
// went public. Read-only against R2. Strictly after the publish: a failure here, however it
// fails, must not undo or block the release, so it only logs. The generator writes its files
// atomically and leaves them untouched when most agencies fail. Commit the changed files afterwards.
try {
  const result = spawnSync('npx', ['tsx', 'scripts/build/build-agency-page-summaries.ts'], { stdio: 'inherit', timeout: 30 * 60 * 1000 });
  if (result.status !== 0) throw new Error(result.error?.message ?? `exited with ${result.status ?? result.signal}`);
  console.log('Agency page summaries refreshed from the new release; commit shared/data/agency-pages.json and agency-page-slugs.json.');
} catch (err) {
  console.error('\n!!! RELEASE PUBLISHED, BUT THE AGENCY PAGE SUMMARIES WERE NOT REFRESHED !!!');
  console.error(`    ${err instanceof Error ? err.message : err}`);
  console.error('    Run: npx tsx scripts/build/build-agency-page-summaries.ts\n');
}
