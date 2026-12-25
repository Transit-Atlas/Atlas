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
import { configNames } from './agencyIdentity.js';
import fs from 'fs';
import { execFileSync, spawnSync } from 'child_process';
import path from 'path';
import { PMTiles } from 'pmtiles';
import './loadEnv.js';
import { r2DeleteKeys, r2Get, r2ListObjects, r2Put } from './r2.js';
import { pruneOldReleases } from './pruneReleases.js';
import { pruneSearchIndex } from './searchPrune.js';
import { RELEASE_HISTORY_KEY, appendReleaseHistory } from '../shared/releaseHistory.js';
import { bumpPublicDataVersion } from './dataVersion.js';
import { isBuiltIntoTiles, type TileInclusionAgency } from './pmtilesCoverage.js';
import { R2_PUBLIC_URL } from '../shared/config.js';
import { MCP_PILOT_ORIGIN } from '../shared/mcpTesters.js';
import { MCP_WORKERS_DEV_ORIGIN } from '../shared/rules/paths.js';
import { runWithConcurrency } from './utils.js';
import { agencyTodayYmd } from '../shared/feedAvailability.js';
import {
  applyOverrides,
  keepOnLive,
  publishServiceStart,
  buildGateReport,
  cachedSummaryReader,
  acceptRecordedCalendarSwitch,
  acceptRecordedNewPeriod,
  acceptRecordedSameSeason,
  acceptRecordedSameWeek,
  evaluateRun,
  formatGateSummary,
  gateOverridesForRun,
  publicBucketGetter,
  liveReleaseAgencies,
  readLiveSummary,
  summarizeArtifact,
  unknownOverrideSlugs,
  writeGateReport,
  type GateCandidate,
} from './releaseDiff.js';
import {
  currentCodeVersion,
  liveCodePublishError,
  manifestShapeError,
  MCP_HEALTH_RETRY_MS,
  readMcpHealth,
  askMcpHealth,
  publicAgenciesMissingFromRelease,
  releaseFileExists,
  publicCatalogSlugs,
  RELEASE_STAMP_FIELD,
  releasePrefixOf,
  releasePublishError,
  type ReleaseManifest,
} from './releaseGuard.js';
import { assertKnownFlags } from './cliFlags.js';
import { pinnedFeedExpiry, type ExpiredFeedPin } from './archiveSelection.js';
import { RELEASE_POINTER_KEY, STRETCHES_SUFFIX } from '../shared/rules/paths.js';
import { agencyFileKey, agencyHolder, agencyPrefixFor } from '../shared/agencyReuse.js';
import { agencyShowsPublicly, type ShowsEntry } from '../shared/agencyShows.js';

assertKnownFlags(process.argv.slice(2), { '--allow-drop': 'flag', '--prune-dry-run': 'flag', '--prune-search': 'flag', '--allow': 'value' }); // CIV-3017: a mistyped flag must not turn into a real write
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
  const response = await fetch(`${base}/${key}?${bust}`, { cache: 'no-store' });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Could not read ${key}: HTTP ${response.status}`);
  return await response.json() as Record<string, unknown>;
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

// Release diff gate: every agency in the new release against the public one.
const currentRelease = await fetchJson(RELEASE_POINTER_KEY) as Partial<ReleaseManifest> | null;
const getPublic = publicBucketGetter(base);
// CIV-6370: each agency from the release folder that holds it, on both sides.
const livePrefixes = (slug: string) => (currentRelease?.agencyPrefix && currentRelease.releaseId ? [agencyPrefixFor(currentRelease as ReleaseManifest, slug)] : ['atlas']);
const expiryBySlug = new Map(indexAgencies.map(a => [String(a.slug), (a.lastFeedExpiry as string | undefined) ?? null]));
// An expiredFeedPin covering the exact feed the agency was built from keeps its expiry yellow, as in the reprocess gate (CIV-3090, #1889).
const pinnedExpiryBySlug = new Map(indexAgencies.map(a => [String(a.slug), pinnedFeedExpiry(a.expiredFeedPin as ExpiredFeedPin | undefined, {
  feedVersion: (a.lastFeedVersion as string | undefined) ?? null,
  feedExpiry: (a.lastFeedExpiry as string | undefined) ?? null,
})]));
// CIV-6242: the refresh put an ended timetable's usual week back; its end passes here too, as that refresh recorded it.
const usualAfterEndBySlug = new Map(indexAgencies.map(a => [String(a.slug), (a.usualWeekAfterEnd as string | undefined) ?? null]));
// CIV-4307 at publish: the refresh's gate passes a line that ended with the live feed (Sonoma 66X) from this feed's start
// and the live feed's expiry. Publish reads the same two: the start from the refreshed config, the live expiry from the
// config at the commit the release was built from (the refresh's checkout, before it rewrote the configs). Either one
// unknown leaves the line held, as before.
// CIV-6671: the run's checkout is shallow, so an older commit (the live release's) is fetched once before it is read.
const fetchedRevs = new Set<string>();
function ensureRev(rev: string): void {
  if (fetchedRevs.has(rev)) return;
  fetchedRevs.add(rev);
  try { execFileSync('git', ['cat-file', '-e', `${rev}^{commit}`], { stdio: 'ignore' }); return; } catch { /* not here yet */ }
  try { execFileSync('git', ['fetch', '--no-tags', '--depth=1', 'origin', rev], { stdio: 'ignore', timeout: 30_000 }); } catch { /* read falls back; a stalled fetch never holds the publish */ }
}
function configField(slug: string, field: string, rev?: string): string | null {
  if (rev && rev !== 'HEAD') ensureRev(rev);
  try {
    const text = rev
      ? execFileSync('git', ['show', `${rev}:config/agencies/${slug}.json`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      : fs.readFileSync(`config/agencies/${slug}.json`, 'utf8');
    const value = (JSON.parse(text) as Record<string, unknown>)[field];
    return typeof value === 'string' && /^\d{8}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}
console.log(`Release diff gate: comparing ${includedSlugs.length} agencies in ${manifest.releaseId} with ${currentRelease?.releaseId ?? 'atlas/<slug>.json'}...`);
const homeOf = (entry: Record<string, unknown> | undefined) => ({ center: entry?.center, names: configNames(entry ?? {}) });
const candidates: GateCandidate[] = await runWithConcurrency(includedSlugs.map(slug => async () => ({
  slug,
  // A snapshot missing from the new release counts as empty output.
  next: await readLiveSummary(slug, getPublic, [agencyPrefixFor(manifest, slug)]) ?? summarizeArtifact('{"features":[]}', null),
  service: {
    // CIV-6671: the first calendar service date, as the refresh's hold and gate read it; feed_info's start where none is recorded.
    start: publishServiceStart(configField(slug, 'lastServiceStart'), configField(slug, 'lastFeedStart')),
    end: expiryBySlug.get(slug) ?? null,
    // CIV-6671: read at the live release's commit first. A refresh merges its configs before it publishes, so an earlier run
    // whose publish was refused leaves main ahead of the live data (exo, Dec 21: main 20270613, live 20270103).
    liveFeedExpiry: (currentRelease?.codeVersion ? configField(slug, 'lastFeedExpiry', currentRelease.codeVersion) : null)
      ?? configField(slug, 'lastFeedExpiry', manifest.codeVersion ?? 'HEAD'),
    pinnedExpiry: pinnedExpiryBySlug.get(slug) ?? null,
    usualAfterEnd: usualAfterEndBySlug.get(slug) ?? null,
  },
  // CIV-3282: another agency's stops under this slug are held (wrong-place).
  home: homeOf(indexAgencies.find(a => a.slug === slug)),
})), 6);
const gateFlags = acceptRecordedSameWeek(acceptRecordedCalendarSwitch(acceptRecordedNewPeriod(acceptRecordedSameSeason(await evaluateRun({
  candidates,
  getLive: cachedSummaryReader(slug => readLiveSummary(slug, getPublic, livePrefixes(slug))),
  // Visible peers are the release's own agencies; hidden and staged agencies
  // (read from atlas/<slug>.json) are peers whose matches only warn.
  registry: (indexAgencies as unknown as Array<ShowsEntry & { slug: string }>).filter(a => !agencyShowsPublicly(a)),
  getHiddenLive: cachedSummaryReader(slug => readLiveSummary(slug, getPublic, ['atlas'])),
  todayYmd: slug => agencyTodayYmd(indexAgencies.find(a => a.slug === slug) as { timezone?: string } ?? {}),
  allowMissingLive: true,
  liveListed: await liveReleaseAgencies(getPublic),
}), indexAgencies as Array<{ slug: string; lastRefreshedAt?: unknown; sameSeasonMatch?: unknown }>),
  // CIV-5219: a headway-shift the refresh let through as the agency's new schedule.
  indexAgencies as Array<{ slug: string; lastRefreshedAt?: unknown; newPeriodMatch?: unknown }>),
  // CIV-5547: one the refresh let through as the same file read for another week.
  indexAgencies as Array<{ slug: string; lastRefreshedAt?: unknown; calendarSwitchMatch?: unknown }>),
  // CIV-4814: a day-count drop the refresh answered by reading the live feed on the same week.
  indexAgencies as Array<{ slug: string; sameWeekDrop?: unknown }>,
  slug => candidates.find(c => c.slug === slug)?.next.counts ?? null);
const gateResult = applyOverrides(gateFlags, overrides);
const gateReport = buildGateReport(manifest.releaseId, 'publish-data-release', includedSlugs, overrides, gateResult);
console.log(formatGateSummary(gateReport, writeGateReport(gateReport)));
// CIV-6671: an agency held only by a future-start keeps its live files (the live release's, through agencyReuse) and the rest
// publish, as the refresh's own holds do. One with no live file to keep stays blocked.
const { keep, blocked: stillBlocked } = keepOnLive(gateResult);
const kept: string[] = [];
const keptFrom = currentRelease?.releaseId && currentRelease.agencyPrefix ? currentRelease as ReleaseManifest : null;
for (const slug of keep) {
  if (keptFrom && await releaseFileExists(`${base}/${agencyFileKey(keptFrom, slug, '')}?${bust}`)) kept.push(slug);
  else stillBlocked.push(slug);
}
if (kept.length) {
  manifest.agencyReuse = { ...(manifest.agencyReuse ?? {}), ...Object.fromEntries(kept.map(slug => [slug, agencyHolder(keptFrom!, slug)])) };
  console.log(`Kept on live files (future-start): ${kept.map(slug => `${slug} from ${manifest.agencyReuse![slug]}`).join(', ')}`);
}
if (stillBlocked.length) {
  throw new Error(`Refusing to publish data release ${manifest.releaseId}: the release diff gate blocked ${stillBlocked.sort().join(', ')}. `
    + 'Fix the data, or rerun publish-data-release with --allow <slug>:<flag> for each reviewed red flag.');
}

// CIV-7370: how many agencies' files each version of the code built. codeVersion only names the code that put the release together.
// Counted once the release's agencies are settled, each from the folder it is served from. Imported here, as pruneRuns below, for an
// older commit's tree without the module. A failure leaves the count out and never blocks the publish.
try {
  const { agenciesByCode, builtCommitOf, codeVersionLines, noFileLine, readsPastStamp, STAMP_BYTES } = await import('./releaseCodeVersions.js');
  const noFile: string[] = [];
  const commits = (await runWithConcurrency(includedSlugs.map(slug => async () => {
    const url = `${base}/${agencyFileKey(manifest, slug, '')}?${bust}`;
    for (const bytes of STAMP_BYTES) {
      const read = () => fetch(url, { headers: { Range: `bytes=0-${bytes - 1}` }, signal: AbortSignal.timeout(20_000) });
      // One busy, broken or stalled answer among hundreds of reads is asked again, so it doesn't leave the whole count out.
      let response = await read().catch(() => null);
      if (!response || response.status === 429 || response.status >= 500) response = await read();
      if (response.status === 404) { noFile.push(slug); return []; }
      if (!response.ok) throw new Error(`${slug}: HTTP ${response.status}`);
      const head = (await response.text()).slice(0, bytes);
      if (readsPastStamp(head)) return [builtCommitOf(head)];
    }
    throw new Error(`${slug}: no build stamp or routes in the first ${STAMP_BYTES[1]} bytes`);
  }), 12)).flat();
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
try {
  const history = await fetchJson(RELEASE_HISTORY_KEY);
  await r2Put(RELEASE_HISTORY_KEY, JSON.stringify(
    appendReleaseHistory(history, { releaseId: manifest.releaseId, generatedAt: manifest.generatedAt }), null, 2));
} catch (err) {
  console.warn(`Release published, but ${RELEASE_HISTORY_KEY} was not updated: ${err instanceof Error ? err.message : err}`);
}
// Retention: keep the live release plus the previous two. Like the history write, a failure
// here never undoes the publish.
try {
  await pruneOldReleases({ dryRun: process.argv.includes('--prune-dry-run') });
} catch (err) {
  console.warn(`Release published, but pruning old releases failed: ${err instanceof Error ? err.message : err}`);
}
// Old rebuild folders, atlas/runs/<run id>/ (CIV-6066): listed, then deleted, after every release, within
// the limits in runsPrune.ts. Imported here, not at the top: publish-built-release runs this file on an
// older commit's tree, which may not have the module.
try {
  const [{ pruneOldRuns }, { DELETE_OLD_RUNS_AFTER_RELEASE }] = await Promise.all([import('./pruneRuns.js'), import('./runsPrune.js')]);
  await pruneOldRuns({ dryRun: !DELETE_OLD_RUNS_AFTER_RELEASE || process.argv.includes('--prune-dry-run') });
} catch (err) {
  console.warn(`::warning::Release published, but old rebuild folders were not cleaned up: ${err instanceof Error ? err.message : err}`);
}
// Search index files no release names any more (CIV-1056): a dry run unless --prune-search, until
// the first real delete has been reviewed. Runs after the release prune, so it keeps exactly what the
// remaining releases name.
try {
  await pruneSearchIndex({ dryRun: !process.argv.includes('--prune-search') }, { getText: r2Get, listObjects: r2ListObjects, deleteKeys: r2DeleteKeys });
} catch (err) {
  console.warn(`Release published, but the search prune failed: ${err instanceof Error ? err.message : err}`);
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
