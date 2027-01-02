#!/usr/bin/env npx tsx
/**
 * Reprocess every production-visible agency from its archived GTFS snapshot.
 *
 * This is a local, non-publishing migration command for shared process-core
 * changes. It deliberately ignores feed identity skip logic so unchanged feeds
 * receive newly added derived fields. Use the resulting directory as
 * ATLAS_LOCAL_PREVIEW_DIR for a dry-run PMTiles build, then publish only after
 * reviewing the report.
 *
 * Run:
 *   npm run reprocess-derived-artifacts
 *   npm run reprocess-derived-artifacts -- --only-slug nfta --only-slug wmata
 *   npm run reprocess-derived-artifacts -- --only-slug sun-tran --include-hidden
 *   npm run reprocess-derived-artifacts -- --skip-slug uga --skip-slug winter-park
 *
 * --skip-slug <slug> (repeatable) leaves a named agency out of the run: it is
 * not processed, writes nothing, and keeps its live artifacts. Like a refused
 * agency it has no local output and is not a release diff gate candidate, so
 * the gate and a preview PMTiles build read its live data unchanged.
 *
 * Hidden (`shows` not public) agencies are skipped unless --include-hidden is
 * passed, which only applies to slugs named with --only-slug. The agency stays
 * hidden; only its R2 artifacts are corrected.
 *
 * Supplemental feeds (index.json `supplementalFeedUrls`, e.g. separate rail
 * zips) are read from ATLAS_LOCAL_ARCHIVE_DIR as <slug>--supplemental-<n>.zip
 * when present, then from the raw zip refresh archived for them
 * (`lastSupplementalFeeds`), otherwise downloaded from their configured URL.
 * A missing supplemental fails the agency (no main-only output).
 *
 * Fail-closed: an agency is refused (nothing written, live data and its stale
 * notice left as they are) when the newest archived zip cannot be identified,
 * when the source zip's service dates are expired or older than the live
 * feed's, or when the release diff gate (releaseDiff.ts) raises a red flag:
 * more than 20% of the live stops or routes lost, a lost mode, output
 * identical to another agency's, an emptied agency, or a broad headway shift.
 * Every agency is processed first and the gate runs over the whole batch
 * before any R2 write. Pass --allow-drop to accept reviewed drops, or
 * --allow <slug>:<flag> to accept one reviewed flag for one agency. The gate
 * report is written to tmp/release-diff/. Agencies with no archived zip and no
 * local recovery input are skipped.
 *
 * Sharded (CIV-1110): processing is CPU work on one core, so the cloud rebuild runs
 * `--shard 1/3`, `--shard 2/3` and `--shard 3/3` as separate processes (each processes every
 * third agency and saves tmp/derived-reprocess/shard-<i>.json, with no gate and no R2 write),
 * then `--merge-shards 3` (with --write when publishing) reads all three, runs the release diff
 * gate once over the whole batch and writes as an unsharded run. A missing shard fails the merge.
 * pipeline/reprocess-sharded.sh runs the whole sequence.
 *
 * With --write, each published agency's lastFeedExpiry/lastPeekedExpiry in
 * public/data/index.json and config/agencies/<slug>.json are set from the feed
 * it was rebuilt from (refresh's placeholder cap applies), so publish and the
 * expired notice read the right date (#837). Commit those files after the run.
 */
import { configNames } from './agencyIdentity.js';
import { logGateRun } from './gateHoldLog.js';
import { holdRun } from './heldRunFiles.js';
import { reprocessArchivePick } from './archivePick.js';
import { hidesRoute, readRouteCopy, shownElsewhere, shownOncePairs, shownOnceVerdict } from './shownOnce.js';
import { timetableUsed, type TimetableUsed } from './timetablesUsed.js';
import { invalidNewerArchiveReason } from './invalidArchiveRefusal.js';
import { archiveLister } from './archiveListingPin.js';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import './loadEnv.js';
import { downloadFeedBuffer, loadSupplementalFeeds, processAgencyFeeds, processConfigKey, supplementalArchiveStem, type AgencyProcessingOptions } from './agencyFeeds.js';
import { loadFareOverrides, manualBaseFareFor, type FareOverrides } from './fareOverrides.js';
import { putStoredJson } from './compressedFiles.js';
import { r2Get, r2GetArchiveBuffer, r2ListArchiveObjects, r2Put, rawFeedDigest } from './r2.js';
import { serviceWeekRead } from './serviceWeekKey.js';
import { keptWorkingCopies } from './releaseReadsOnDisk.js';
import { feedPeriodStart, rawArchiveKeyDigest, recordedFeedExpiry, stampReprocessedFeedExpiry } from './refreshMeta.js';
import { timetableContentKey, zipContentKey } from './feedPeek.js';
import { stampRebuiltFrom } from './feedRecord.js';
import { bumpPublicDataVersion } from './dataVersion.js';
import { runWithConcurrency } from './utils.js';
import { AGENCY_ARTIFACT_SUFFIXES, parseRunPrefixArg } from './runArtifacts.js';
import { parseMergeShardsArg, parseShardArg, readShardResults, shardResultPath, shardTargets, type ShardResult } from './reprocessShards.js';
import { feedDateRefusal, matchesExpiredFeedPin, type ExpiredFeedPin, liveExpiryToCompare } from './archiveSelection.js';
import { peekFeedDates, zipFileDate, feedWeekdayServicesWithoutTrips } from './feedDates.js';
import { outputDropRefusal, type ArtifactCounts } from './dropGuard.js';
import { includeHiddenArgError, includeUnrefreshedArgError, reprocessAllowsMissingLive, isReprocessTarget, parseSkipSlugs, partitionSkippedSlugs, skipSlugArgErrors, reprocessCountryLaunchSkip } from './reprocessArgs.js';
import {
  applyOverrides,
  blockReason,
  buildGateReport,
  cachedSummaryReader,
  acceptCalendarSwitch,
  acceptSameWeekDrop,
  carriedServiceOf,
  dropIsDayCountsOnly,
  evaluateRun,
  formatGateSummary,
  gateRunId,
  gateOverridesForRun,
  hasRedHeadwayShift,
  hiddenPeerReader,
  isSameFeedCalendarSwitch,
  liveReleaseAgencies,
  releaseBaselineReader,
  summarizeArtifact,
  unknownOverrideSlugs,
  withCarriedService,
  writeGateReport,
  type ArtifactSummary,
  type CalendarSwitchWeeks,
  type GateCandidate,
  type RecordedSameWeek,
  type SameWeekLive,
} from './releaseDiff.js';
import { sameWeekLiveCounts } from './refresh/sameWeekDrop.js';
import { isPastWeekRun, listLiveDifferences } from './pastWeekRun.js';
import { NOT_ON_SITE_REASON } from './reprocessArgs.js';
import type { AgencyEntry } from './refresh/types.js';
import { ROUTE_ARTIFACT_SCHEMA_VERSION } from '../shared/artifactSchema.js';
import { assessByCounts, type FeedQuality } from '../shared/feedQuality.js';
import { agencyTodayYmd } from '../shared/feedAvailability.js';
import { COUNTRY_LAUNCH_FLAG, assertCountryMayWriteToR2, resolveAgencyCountry, type AgencyCountrySource } from './countryLaunchGate.js';
import { pipelineRunDateYmd } from './pipelineTimeZone.js';
import { assertKnownFlags } from './cliFlags.js';
import { applyPublishFlags } from './publishFlags.js';
import { STUDIO_VEHICLES_PASS_DIR, buildStudioVehiclesFile, type ServiceDays } from './studioVehiclesFile.js';
import { studioVehiclesFileName } from '../shared/studioVehicles.js';
import type { ShowsSetting } from '../shared/agencyShows.js';
import { STRETCHES_SUFFIX } from '../shared/rules/paths.js';

interface Agency extends AgencyProcessingOptions {
  slug: string;
  name?: string;
  /** [lat, lon], for the gate's wrong-place check (CIV-3282). */
  center?: number[];
  timezone?: string | null;
  agencyName?: string;
  lastSupplementalFeeds?: Array<{ rawArchiveKey: string | null }>;
  feedUrl?: string | null;
  expiredFeedPin?: ExpiredFeedPin;
  lastFeedExpiry?: string | null;
  lastPeekedExpiry?: string | null;
  lastFeedStart?: string | null;
  lastRawArchiveKey?: string | null;
  endDateWithoutRoutes?: string[];
  /** CIV-7517: see pipeline/shownOnce.ts. */
  shownUnder?: Record<string, string>;
  /** CIV-5516 (a): the processing-settings key these files were built with (processConfigKey, CIV-5468). */
  lastProcessConfigKey?: string | null;
  sameWeekDrop?: RecordedSameWeek | null;
  /** The service week the live files were read for, and the timetable they hold (the refresh's keys, CIV-5547). */
  lastServiceWeek?: string | null;
  lastTimetableKey?: string | null;
  calendarSwitchMatch?: (CalendarSwitchWeeks & { refreshedAt: string }) | null;
  region?: string | null;
  nextServiceDatesSkipWeekendEvents?: boolean;
  lastRefreshedAt?: string | null;
  /** When Atlas first obtained the current main feed file (YYYYMMDD). */
  feedObtainedAt?: string | null;
  shows?: ShowsSetting;
  staged?: boolean;
  pmtilesPending?: boolean;
  feedQuality?: FeedQuality;
}

interface ReportRow {
  slug: string;
  sourceKey?: string;
  featureCount?: number;
  schemaVersion?: number;
  status: 'processed' | 'skipped' | 'refused' | 'failed';
  reason?: string;
  selection?: string;
  feedExpiry?: string | null;
  liveFeedExpiry?: string | null;
  liveCounts?: ArtifactCounts | null;
  outputCounts?: ArtifactCounts;
  /** The rating this feed gets (CIV-533), recorded when its artifacts are published. */
  feedQuality?: { status: FeedQuality['status']; score: number };
  /** The same feed under the count rules it replaced, and the metrics both read (CIV-533 audit; report only). */
  feedQualityCountRules?: { status: FeedQuality['status']; score: number };
  feedQualityMetrics?: FeedQuality['metrics'];
  /**
   * CIV-3176: Studio's buses-needed file, built in this same pass from the feed and week the map read. A failure here is
   * only a warning: it never changes `status`, so the agency's map files go ahead and Studio keeps its last file.
   */
  studioVehicles?: { status: 'built' | 'failed'; ms: number; reason?: string };
  /** CIV-7280: the exact version of every timetable this agency was built from, its extra feeds included. */
  timetables?: TimetableUsed[];
}

class Refusal extends Error {}

/** Gate inputs per processed agency, kept out of the JSON report. */
// sameWeek (CIV-4814): the live feed read on this run's week, where the live output's week made a day-count drop.
const gateInputs = new Map<string, { candidate: GateCandidate; live: ArtifactSummary | null; sameWeek?: SameWeekLive | null; calendarSwitch?: CalendarSwitchWeeks | null }>();
// Live data for the drop and gate checks: the public release first (CIV-522).
const readBaseline = releaseBaselineReader(r2Get);
/**
 * The processed feed's raw expiry dates (#837) and its quality rating (CIV-533) per agency, recorded in
 * index.json and the agency config once its artifacts are published.
 */
const processedExpiries = new Map<string, { feedExpiry: string | null; calendarExpiry: string | null; calendarOnlyEnd: string | null; blanketYearEnd?: boolean; listingEnd: string | null; feedStart: string | null; feedQuality: FeedQuality; timetableKey: string | null; contentKey: string | null; feedVersion: string | null; fileDate: string | null; runDate: string; blankStopTimes?: boolean }>();
let qualityUpdates = 0;
const expiryUpdates: string[] = [];

const indexPath = resolve('public/data/index.json');
const outputDir = resolve('tmp/derived-reprocess');
const studioVehiclesDir = resolve(STUDIO_VEHICLES_PASS_DIR);
const studioFailTest = new Set((process.env.ATLAS_STUDIO_VEHICLES_FAIL_TEST ?? '').split(/\s+/).filter(Boolean));
const localArchiveDir = process.env.ATLAS_LOCAL_ARCHIVE_DIR
  ? resolve(process.env.ATLAS_LOCAL_ARCHIVE_DIR)
  : null;
assertKnownFlags(process.argv.slice(2), { '--write': 'flag', '--include-hidden': 'flag', '--include-unrefreshed': 'flag', '--i-am-launching-country': 'flag', '--allow-drop': 'flag', '--allow': 'value', '--only-slug': 'value', '--skip-slug': 'value', '--run-prefix': 'value', '--hold-uploads': 'flag', '--shard': 'value', '--merge-shards': 'value' }); // CIV-3017: a mistyped flag must not turn into a real write
const writeToR2 = process.argv.includes('--write');
const readHiddenPeer = hiddenPeerReader(writeToR2 ? r2Get : keptWorkingCopies(r2Get));
const pastWeek = isPastWeekRun(); // CIV-7101: a dry run of a past week isn't held for being behind live
if (pastWeek && writeToR2) throw new Error('ATLAS_RUN_AT is in the past: a run of a past week is for dry runs only, never --write (CIV-7101).');
// CIV-522: with --run-prefix atlas/runs/<run id>, --write puts each agency's files under that prefix
// and leaves the top-level files alone; promote-run-artifacts copies them up once the release is public.
const runPrefix = parseRunPrefixArg(process.argv.slice(2), '--run-prefix');
// CIV-7610: with --hold-uploads the files stay in outputDir, for stage-run-artifacts.ts to send once the release has passed its checks.
const holdUploads = process.argv.includes('--hold-uploads');
if (holdUploads && !runPrefix) throw new Error('--hold-uploads needs --run-prefix: where the files go later.');
// CIV-5222: Ryan's approved holds (config/gate-approvals.json) count as --allow.
const overrides = gateOverridesForRun(process.argv.slice(2));
const todayYmd = pipelineRunDateYmd(); // #1523/#1537: the run's one Toronto date (ATLAS_RUN_AT pins it), not UTC
const onlySlugs = process.argv.flatMap((arg, i, all) => (arg === '--only-slug' && all[i + 1] ? [all[i + 1]] : []));
const concurrency = Math.max(1, Number(process.env.REPROCESS_CONCURRENCY ?? 2));
const includeHidden = process.argv.includes('--include-hidden');
// CIV-4317: a dry run's feed-switch step builds an agency the change adds, which has never been refreshed.
const includeUnrefreshed = process.argv.includes('--include-unrefreshed');
const skipArgs = parseSkipSlugs(process.argv.slice(2));
const forceCountryLaunch = process.argv.includes(COUNTRY_LAUNCH_FLAG);
// CIV-1110: --shard i/n processes every n-th target and saves its results; --merge-shards n gates and writes them.
const shard = parseShardArg(process.argv.slice(2));
const mergeShards = parseMergeShardsArg(process.argv.slice(2));

function shouldProcess(agency: Agency): boolean {
  return isReprocessTarget(agency, { includeHidden, includeUnrefreshed });
}

// CIV-5172: a dry run's sides pick from the plan job's one listing (ATLAS_ARCHIVE_LISTING), not the live archive.
const archiveListing = archiveLister(r2ListArchiveObjects);
if (archiveListing.pinnedAt) console.log(`Archive listing pinned at ${archiveListing.pinnedAt} (ATLAS_ARCHIVE_LISTING)`);

async function selectArchiveKey(agency: Agency): Promise<{ key: string; reason: string; uploaded?: string | null; body?: Buffer } | null> {
  // CIV-4870: the pick itself is in archivePick.ts, written once (the read-only probe uses it too).
  const objects = await archiveListing.list(`gtfs/archive/${agency.slug}/`);
  const pick = await reprocessArchivePick(objects, agency, agencyTodayYmd(agency), r2GetArchiveBuffer);
  if (pick && 'refuse' in pick) throw new Refusal(pick.refuse);
  return pick;
}

function localArchivePath(fileStem: string): string | null {
  if (!localArchiveDir) return null;
  const path = resolve(localArchiveDir, `${fileStem}.zip`);
  return existsSync(path) ? path : null;
}

async function readSupplementalFeed(agency: Agency, url: string, used: TimetableUsed[]): Promise<Buffer> {
  const index = (agency.supplementalFeedUrls ?? []).indexOf(url);
  const stem = supplementalArchiveStem(agency.slug, index);
  const localPath = localArchivePath(stem);
  const archiveKey = agency.lastSupplementalFeeds?.[index]?.rawArchiveKey;
  const key = !localPath && archiveKey ? `gtfs/archive/${stem}/${archiveKey}.zip` : null;
  const archived = key ? await r2GetArchiveBuffer(key) : null;
  const buf = localPath ? readFileSync(localPath) : archived ?? await downloadFeedBuffer(url);
  used.push(timetableUsed(stem, archived ? key : null, buf));
  return buf;
}

/**
 * The agency's last official feed, read from its feedUrl, when config approves rebuilding from it
 * after it ended (expiredFeedPin, #1036) and the URL still serves exactly that feed. Null otherwise,
 * and the archive is read as usual.
 */
async function pinnedExpiredFeed(agency: Agency): Promise<Buffer | null> {
  if (!agency.expiredFeedPin || !agency.feedUrl) return null;
  const buf = await downloadFeedBuffer(agency.feedUrl).catch(() => null);
  if (!buf) return null;
  const { feedVersion, feedExpiry: calendarEnd, feedInfoEnd, calendarOnlyEnd } = await peekFeedDates(buf, agency.excludeRouteShortNames);
  const feedExpiry = recordedFeedExpiry(feedInfoEnd, calendarEnd, todayYmd, calendarOnlyEnd);
  return matchesExpiredFeedPin(agency.expiredFeedPin, { feedVersion, feedExpiry }) ? buf : null;
}

async function processAgency(agency: Agency, fareOverrides: FareOverrides, registry: Agency[]): Promise<ReportRow> {
  const row: ReportRow = { slug: agency.slug, status: 'failed', liveFeedExpiry: agency.lastFeedExpiry ?? null };
  try {
    const localPath = localArchivePath(agency.slug);
    const pinned = localPath ? null : await pinnedExpiredFeed(agency);
    const selected = localPath || pinned ? null : await selectArchiveKey(agency);
    if (!selected && !localPath && !pinned) {
      return { ...row, status: 'skipped', reason: 'no archived GTFS zip or local recovery input; live data left as is' };
    }
    const sourceKey = selected?.key ?? null;
    row.sourceKey = sourceKey ?? (pinned ? `pinned:${agency.feedUrl}` : `local:${localPath}`);
    row.selection = selected?.reason ?? (pinned ? `expiredFeedPin ${agency.expiredFeedPin!.feedVersion} (#1036)` : 'local recovery input');
    const body = localPath
      ? readFileSync(localPath)
      : pinned ?? selected?.body ?? await r2GetArchiveBuffer(sourceKey!);
    if (!body) throw new Error(`could not read ${sourceKey ?? localPath}`);
    const timetables = row.timetables = [timetableUsed(agency.slug, sourceKey, body)];

    console.log(`\n${agency.slug}: ${row.sourceKey} (${row.selection})`);
    // The same expiry the publish step reads from index.json (#875): a placeholder calendar
    // never keeps an expired feed_info in service here while the release gate calls it expired.
    const processedDates = await peekFeedDates(body, agency.excludeRouteShortNames, { withoutRoutes: agency.endDateWithoutRoutes, todayYmd });
    const { feedStart, feedExpiry: calendarEnd, feedInfoEnd, calendarOnlyEnd, feedContact } = processedDates;
    const feedExpiry = recordedFeedExpiry(feedInfoEnd, calendarEnd, todayYmd, calendarOnlyEnd);
    row.feedExpiry = feedExpiry;
    const dateRefusal = feedDateRefusal(feedExpiry, pastWeek ? null : liveExpiryToCompare(sourceKey, agency), agencyTodayYmd(agency), pinned ? agency.expiredFeedPin!.feedExpiry : null, todayYmd);
    if (dateRefusal) throw new Refusal(dateRefusal);

    const supplementalFeeds = await loadSupplementalFeeds(agency, url => readSupplementalFeed(agency, url, timetables));
    // The safeguard's file date: the archive upload, or for a pinned or local file the agency's record,
    // else the zip's own date (#1253), never the last refresh.
    const fileDate = selected?.uploaded ?? agency.feedObtainedAt ?? await zipFileDate(body, todayYmd) ?? null;
    const serviceDays: { value: ServiceDays | null } = { value: null };
    const result = await processAgencyFeeds(body, supplementalFeeds, agency, {
      fileDate,
      onServiceDays: input => { serviceDays.value = input; },
      // Same rule as refresh (#1535): an override only fills routes whose feed has no fare.
      manualBaseFare: manualBaseFareFor(fareOverrides, agency.slug, agency.fare),
    }, message => process.stdout.write(`  ${message}`));
    for (const supp of result.supplementalFeatureCounts) console.log(`  + supplemental ${supp.url}: ${supp.featureCount} features`);
    if (result.featureCount === 0) throw new Error('processed feed produced 0 route features');

    // The release diff gate runs over the whole batch once every agency is processed.
    const next = summarizeArtifact(result.geojson, result.stopsJson, agency.slug);
    // The public release's copy, never a top-level file a failed run may have rewritten (CIV-522).
    const live = await readBaseline(agency.slug);
    row.outputCounts = next.counts;
    row.liveCounts = live?.counts ?? null;
    // CIV-4814: a drop only in a day's departures or stops served may be the live output's week, not the feed: read the
    // zip the live output came from on this run's week, so the gate refuses only a drop that holds there.
    const sameWeek = live && dropIsDayCountsOnly(live.counts, next.counts)
      ? await sameWeekLiveCounts(agency as AgencyEntry, agency.lastRawArchiveKey, result.serviceWeekStart, message => process.stdout.write(`  ${message}`))
      : null;
    gateInputs.set(agency.slug, { sameWeek, calendarSwitch: await calendarSwitchOf(agency, body), candidate: { slug: agency.slug, next, service: { start: feedStart, end: feedExpiry, calendarEnd, feedInfoEnd, liveFeedExpiry: agency.lastFeedExpiry, shownElsewhere: shownElsewhere(agency.slug, registry), pinnedExpiry: pinned ? agency.expiredFeedPin!.feedExpiry : null, contact: feedContact, weekdayWithoutTrips: await feedWeekdayServicesWithoutTrips(body, agencyTodayYmd(agency)) }, home: { center: agency.center, names: configNames(agency as unknown as Record<string, unknown>) } }, live });
    // CIV-3115: the timetable key travels with the dates, for timetableChangedAt.
    processedExpiries.set(agency.slug, { feedExpiry: result.feedExpiry, ...(agency.endDateWithoutRoutes?.length
      ? { calendarExpiry: calendarEnd, calendarOnlyEnd: calendarOnlyEnd ?? null, blanketYearEnd: processedDates.blanketYearEnd } // CIV-6256
      : { calendarExpiry: result.calendarExpiry, calendarOnlyEnd: result.calendarOnlyEnd, blanketYearEnd: result.blanketYearEnd }), listingEnd: result.listingEnd, feedStart: feedPeriodStart(processedDates), feedQuality: result.feedQuality, timetableKey: timetableContentKey(body), contentKey: zipContentKey(body), feedVersion: processedDates.feedVersion, fileDate, runDate: todayYmd, blankStopTimes: result.blankStopTimes });
    row.feedQuality = { status: result.feedQuality.status, score: result.feedQuality.score };
    const countRules = assessByCounts({ ...result.feedQuality.metrics, checkedAt: result.feedQuality.checkedAt });
    row.feedQualityCountRules = { status: countRules.status, score: countRules.score };
    row.feedQualityMetrics = result.feedQuality.metrics;

    const agencyDir = resolve(outputDir, agency.slug);
    mkdirSync(agencyDir, { recursive: true });
    // CIV-6050: with the lines out for a holiday or a break, so a later file without them is held.
    writeFileSync(resolve(agencyDir, `${agency.slug}.json`), withCarriedService(result.geojson, carriedServiceOf(live, next, gateInputs.get(agency.slug)!.candidate.service)));
    writeFileSync(resolve(agencyDir, `${agency.slug}-stops.json`), result.stopsJson);
    writeFileSync(resolve(agencyDir, `${agency.slug}-corridors.json`), result.corridorsGeojson);
    writeFileSync(resolve(agencyDir, `${agency.slug}-trips.json`), result.tripsJson);
    writeFileSync(resolve(agencyDir, `${agency.slug}-stops-meta.json`), result.stopsMetaJson);
    writeFileSync(resolve(agencyDir, `${agency.slug}-sections.json`), result.sectionsJson);
    writeFileSync(resolve(agencyDir, `${agency.slug}-stop-edges.json`), result.stopEdgesJson);
    writeFileSync(resolve(agencyDir, `${agency.slug}-timetable.json`), result.timetableJson);
    writeFileSync(resolve(agencyDir, `${agency.slug}${STRETCHES_SUFFIX}.json`), result.stretchesJson);
    row.studioVehicles = writeStudioVehicles(agency.slug, serviceDays.value, basename(row.sourceKey!));

    return {
      ...row,
      featureCount: result.featureCount,
      schemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION,
      status: 'processed',
    };
  } catch (error) {
    const invalidNewer = invalidNewerArchiveReason(error, row.sourceKey, agency.lastRawArchiveKey);
    const reason = invalidNewer ?? (error instanceof Error ? error.message : String(error));
    const status = error instanceof Refusal || invalidNewer ? 'refused' : 'failed';
    console.error(`  ${status.toUpperCase()} ${agency.slug}: ${reason}`);
    return { ...row, status, reason };
  }
}

/**
 * CIV-3176 (Ryan approved Strategy's option 1, 2026-11-28): Studio's buses-needed file, from the same read of the same
 * feed as the map's files. Isolated per agency: any error is caught here and logged as a warning, so it can never make
 * the agency "failed" or hold up the map; studio-builds.ts then builds that agency's file the old way, or Studio keeps
 * its last one.
 */
function writeStudioVehicles(slug: string, days: ServiceDays | null, feed: string): NonNullable<ReportRow['studioVehicles']> {
  // A duration, not a date: performance.now() keeps the run clock (#1523) the only date source.
  const started = performance.now();
  try {
    if (!days) throw new Error('the map read reported no service days');
    // The dry run's isolation check (rebuild-release.yml's studio_fail_test input; the publish job never sets it).
    if (studioFailTest.has(slug)) throw new Error('failed on purpose by the dry run\'s studio_fail_test input');
    const file = buildStudioVehiclesFile(days, slug, feed);
    mkdirSync(studioVehiclesDir, { recursive: true });
    writeFileSync(resolve(studioVehiclesDir, studioVehiclesFileName(slug)), `${JSON.stringify(file)}\n`);
    return { status: 'built', ms: Math.round(performance.now() - started) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.log(`${process.env.GITHUB_ACTIONS ? '::warning title=Studio buses needed::' : '  WARNING '}${slug}: buses needed not built in the reprocess (${reason}); the map files are unaffected.`);
    return { status: 'failed', ms: Math.round(performance.now() - started), reason };
  }
}

/**
 * CIV-5547's pass, as the refresh gives it (CIV-6050: without it a dry run held agencies no refresh would): the same file, or
 * the same timetable in a new one, read for a week with other services. With the services unmoved it is our code that changed
 * the figures, so it stays held.
 */
async function calendarSwitchOf(agency: Agency, body: Buffer): Promise<CalendarSwitchWeeks | null> {
  // The key alone: the refresh adds '+w...' for the files it watches.
  const live = agency.lastServiceWeek?.split('+')[0] ?? null;
  const next = (await serviceWeekRead(body, undefined, { region: agency.region, skipWeekendEvents: agency.nextServiceDatesSkipWeekendEvents }))?.key ?? null;
  return live && next && isSameFeedCalendarSwitch({
    liveDigest: rawArchiveKeyDigest(agency.lastRawArchiveKey), nextDigest: rawFeedDigest(body), liveWeek: live, nextWeek: next,
    liveTimetableKey: agency.lastTimetableKey, nextTimetableKey: timetableContentKey(body),
  }) ? { live, next } : null;
}

/**
 * Run the release diff gate over every processed agency before any R2 write.
 * Blocked agencies become refusals and their local output is removed, so a
 * preview build from outputDir matches what would be published.
 */
async function gateProcessedRows(rows: ReportRow[], registry: Agency[]): Promise<void> {
  const processed = rows.filter(row => row.status === 'processed');
  const getLive = cachedSummaryReader(async slug => (gateInputs.has(slug) ? gateInputs.get(slug)!.live : readBaseline(slug)));
  const flags = await evaluateRun({
    candidates: processed.map(row => gateInputs.get(row.slug)!.candidate),
    getLive,
    getHiddenLive: readHiddenPeer,
    registry: registry as Array<{ slug: string; center?: number[]; bbox?: number[] }>,
    todayYmd: slug => agencyTodayYmd(registry.find(a => a.slug === slug) ?? {}),
    allowMissingLive: reprocessAllowsMissingLive(includeUnrefreshed, writeToR2),
    liveListed: await liveReleaseAgencies(r2Get),
  });
  let sameWeekFlags = flags;
  for (const row of processed) {
    const input = gateInputs.get(row.slug)!;
    if (input.sameWeek) sameWeekFlags = acceptSameWeekDrop(sameWeekFlags, row.slug, input.sameWeek, input.candidate.next.counts);
    if (input.calendarSwitch && hasRedHeadwayShift(sameWeekFlags, row.slug)) sameWeekFlags = acceptCalendarSwitch(sameWeekFlags, row.slug, input.calendarSwitch);
    else delete input.calendarSwitch;
  }
  const result = applyOverrides(pastWeek ? listLiveDifferences(sameWeekFlags) : sameWeekFlags, overrides);
  const report = buildGateReport(gateRunId(writeToR2 ? 'reprocess' : 'reprocess-dry'), 'reprocess-derived-artifacts', processed.map(row => row.slug), overrides, result);
  console.log(`\n${formatGateSummary(report, writeGateReport(report))}`);
  // CIV-2312: a publish's holds go in the committed log its metadata pull request carries; a dry run's never do.
  if (writeToR2) logGateRun(report);
  for (const row of processed) {
    const reason = blockReason(row.slug, result);
    if (!reason) continue;
    row.status = 'refused';
    row.reason = reason;
    rmSync(resolve(outputDir, row.slug), { recursive: true, force: true });
    // A refused agency keeps its live data, so Studio keeps the file that matches it (CIV-3176).
    rmSync(resolve(studioVehiclesDir, studioVehiclesFileName(row.slug)), { force: true });
  }
}

/**
 * CIV-7517: a rebuild keeps each route shown once where the last refresh put it, and says so where the files it read give another
 * answer. A new build that would leave a route under neither agency is refused, so its live files, which have it, stay.
 */
async function checkShownOnce(rows: ReportRow[], registry: Agency[]): Promise<void> {
  const bySlug = new Map(registry.map(a => [a.slug, a]));
  const built = new Map(rows.filter(r => r.status === 'processed').map(r => [r.slug, r]));
  for (const pair of shownOncePairs(registry)) {
    const sides = [bySlug.get(pair.usual), bySlug.get(pair.other)];
    if (!sides[0] || !sides[1] || !sides.some(a => built.has(a!.slug))) continue;
    const label = `route ${pair.route} (${pair.usual} and ${pair.other})`;
    try {
      const copies = await Promise.all(sides.map(async a => {
        const key = built.get(a!.slug)?.sourceKey ?? `gtfs/archive/${a!.slug}/${a!.lastRawArchiveKey}.zip`;
        const buf = key.startsWith('local:') ? readFileSync(key.slice('local:'.length)) : await r2GetArchiveBuffer(key);
        if (!buf) throw new Error(`could not read ${key}`);
        return readRouteCopy(buf, pair.route, agencyTodayYmd(a!));
      }));
      const shown = sides.filter((a, i) => !hidesRoute(a!, pair.route) && copies[i].trips.length > 0).map(a => a!.slug);
      if (!shown.length && copies.some(c => c.trips.length > 0)) {
        for (const row of sides.flatMap(a => (!hidesRoute(a!, pair.route) && built.has(a!.slug) ? [built.get(a!.slug)!] : []))) {
          row.status = 'refused';
          row.reason = `${label} would be under neither agency`;
          rmSync(resolve(outputDir, row.slug), { recursive: true, force: true });
          rmSync(resolve(studioVehiclesDir, studioVehiclesFileName(row.slug)), { force: true });
        }
      }
      const { show, why } = shownOnceVerdict(copies[0], copies[1], sides.map(a => agencyTodayYmd(a!)).sort()[0]);
      const wanted = show === 'both' ? [pair.usual, pair.other] : [pair[show]];
      if (show === 'both' || wanted.join() !== shown.join()) console.warn(`::warning title=A route two agencies share needs a look (CIV-7517)::${label}: shown under ${shown.join(' and ') || 'neither'}, should be ${wanted.join(' and ')}; ${why}. The next refresh moves it.`);
    } catch (error) {
      console.warn(`::warning title=A route two agencies share needs a look (CIV-7517)::${label}: not checked (${error instanceof Error ? error.message : error})`);
    }
  }
}

async function publishRow(row: ReportRow, agency: Agency, registry: Agency[]): Promise<void> {
  // Same country-launch rule as process/refresh (#668); main() already skipped these.
  assertCountryMayWriteToR2({
    country: resolveAgencyCountry(agency as AgencyCountrySource),
    agencies: registry as AgencyCountrySource[],
    forceLaunch: forceCountryLaunch,
    slug: agency.slug,
    action: 'reprocess-derived-artifacts --write',
  });
  const agencyDir = resolve(outputDir, row.slug);
  if (!holdUploads) await Promise.all(AGENCY_ARTIFACT_SUFFIXES.map(suffix => {
    const name = `${row.slug}${suffix}.json`;
    return putStoredJson(`${runPrefix ?? 'atlas'}/${name}`, readFileSync(resolve(agencyDir, name), 'utf8'));
  }));
  console.log(holdUploads ? `  Kept ${row.slug} derived artifacts here, for ${runPrefix}/.` : runPrefix ? `  Staged ${row.slug} derived artifacts under ${runPrefix}/.` : `  Published ${row.slug} derived artifacts.`);
  // The live data now comes from this feed: record its expiry like a refresh does (#837), and its
  // quality rating on every rebuild, so a rating never outlives the code or feed it was made from (CIV-533).
  const dates = processedExpiries.get(row.slug);
  if (!dates) return;
  const expiryChanged = stampReprocessedFeedExpiry(agency, { ...dates, todayYmd });
  // CIV-5516 (a): the settings these files were built with, so the refresh's settings-key check (CIV-5468) has a baseline
  // for agencies no refresh has processed since (TTC was last processed by the 12-12 full rebuild).
  // CIV-7788: and the feed they were built from.
  const from = { feedQuality: dates.feedQuality, configKey: processConfigKey(agency), contentKey: dates.contentKey, mapFeed: gateInputs.get(row.slug)?.live?.builtFeed ?? null, feedVersion: dates.feedVersion, fileDate: dates.fileDate, blankStopTimes: dates.blankStopTimes };
  stampRebuiltFrom(agency, from);
  // CIV-4814: the same-week reading that let this output through, for publish-data-release's gate (acceptRecordedSameWeek).
  const input = gateInputs.get(row.slug);
  const sameWeek = input?.sameWeek && !outputDropRefusal(input.sameWeek.counts, input.candidate.next.counts)
    ? { ...input.sameWeek, forCounts: input.candidate.next.counts }
    : null;
  const calendarSwitch = input?.calendarSwitch && agency.lastRefreshedAt ? { ...input.calendarSwitch, refreshedAt: agency.lastRefreshedAt } : null;
  const recordSameWeek = (target: Agency) => {
    if (sameWeek) target.sameWeekDrop = sameWeek; else delete target.sameWeekDrop;
    if (calendarSwitch) target.calendarSwitchMatch = calendarSwitch; else delete target.calendarSwitchMatch;
  };
  recordSameWeek(agency);
  qualityUpdates++;
  const configPath = resolve('config/agencies', `${agency.slug}.json`);
  if (existsSync(configPath)) {
    const source = JSON.parse(readFileSync(configPath, 'utf8')) as Agency;
    if (expiryChanged) stampReprocessedFeedExpiry(source, { ...dates, todayYmd });
    stampRebuiltFrom(source, from);
    recordSameWeek(source);
    writeFileSync(configPath, `${JSON.stringify(source, null, 2)}\n`);
  }
  if (expiryChanged) expiryUpdates.push(`${agency.slug} ${row.liveFeedExpiry ?? 'none'} -> ${agency.lastFeedExpiry}`);
}

async function main(): Promise<void> {
  const argError = includeHiddenArgError(includeHidden, onlySlugs) ?? includeUnrefreshedArgError(includeUnrefreshed, onlySlugs, writeToR2);
  if (argError) throw new Error(argError);
  // CIV-3793: on a Mac, the publish job's switches from the repo variables; in a workflow, the job env's.
  applyPublishFlags();

  const index = JSON.parse(readFileSync(indexPath, 'utf8')) as { agencies: Agency[] };
  const knownSlugs = index.agencies.map(agency => agency.slug);
  const overrideErrors = [
    ...overrides.errors,
    ...unknownOverrideSlugs(overrides, knownSlugs),
    ...skipArgs.errors,
    ...skipSlugArgErrors(skipArgs.slugs, onlySlugs, knownSlugs),
  ];
  if (overrideErrors.length) throw new Error(overrideErrors.join('\n'));
  if (shard && (writeToR2 || mergeShards)) throw new Error('--shard only processes and saves its results: it never runs with --write or --merge-shards.');
  // Shards share the output directory and the merge reads it: only an unsharded run starts it clean.
  if (!shard && !mergeShards) {
    rmSync(outputDir, { recursive: true, force: true });
    rmSync(studioVehiclesDir, { recursive: true, force: true });
  }
  mkdirSync(outputDir, { recursive: true });

  const rows: ReportRow[] = [];
  const named = onlySlugs.length ? index.agencies.filter(agency => onlySlugs.includes(agency.slug)) : index.agencies;
  const { kept: selected, skipped: skipRows } = partitionSkippedSlugs(named, skipArgs.slugs);
  if (skipRows.length) {
    console.log(`Skipping ${skipRows.length} agencies named by --skip-slug (not reprocessed, live artifacts kept): ${skipRows.map(row => row.slug).join(', ')}`);
  }
  const countrySkips = new Map(selected.filter(shouldProcess).flatMap(agency => {
    const reason = reprocessCountryLaunchSkip(agency as AgencyCountrySource, index.agencies as AgencyCountrySource[], { write: writeToR2, forceLaunch: forceCountryLaunch });
    return reason ? [[agency.slug, reason] as const] : [];
  }));
  const targets = selected.filter(agency => shouldProcess(agency) && !countrySkips.has(agency.slug));
  // Fare overrides, read once and the same way as refresh: a failed read stops the run instead of
  // publishing routes with no fare (#1535). A shard merge reprocesses nothing, so it skips the read.
  const fareOverrides = mergeShards ? {} : await loadFareOverrides();
  if (shard) {
    const mine = shardTargets(targets, shard, agency => agency.slug);
    console.log(`Shard ${shard.index}/${shard.count}: reprocessing ${mine.length} of ${targets.length} ${includeHidden ? 'named (hidden included)' : 'production-visible'} agencies from archived GTFS (concurrency ${concurrency}).`);
    const shardRows = await runWithConcurrency(mine.map(agency => () => processAgency(agency, fareOverrides, index.agencies)), concurrency);
    const result: ShardResult<ReportRow, unknown, unknown> = {
      shard,
      slugs: mine.map(agency => agency.slug),
      rows: shardRows,
      gateInputs: [...gateInputs],
      processedExpiries: [...processedExpiries],
    };
    writeFileSync(shardResultPath(outputDir, shard.index), JSON.stringify(result));
    // Peak memory for sizing the shards: the OS maximum resident set size of this process (kB on Linux).
    const peakMb = Math.round(process.resourceUsage().maxRSS / 1024);
    const minutes = (process.uptime() / 60).toFixed(1);
    console.log(`\nShard ${shard.index}/${shard.count} done: ${shardRows.filter(row => row.status === 'processed').length} processed in ${minutes} min, peak memory ${peakMb} MB. The merge gates and writes them.`);
    return;
  }
  console.log(mergeShards
    ? `Merging ${mergeShards} shards for ${targets.length} ${includeHidden ? 'named (hidden included)' : 'production-visible'} agencies.`
    : `Reprocessing ${targets.length} ${includeHidden ? 'named (hidden included)' : 'production-visible'} agencies from archived GTFS (concurrency ${concurrency}).`);

  rows.push(...selected
    .filter(agency => !shouldProcess(agency))
    .map(agency => ({ slug: agency.slug, status: 'skipped' as const, reason: NOT_ON_SITE_REASON })));
  rows.push(...skipRows);
  rows.push(...[...countrySkips].map(([slug, reason]) => ({ slug, status: 'skipped' as const, reason })));
  if (mergeShards) {
    const merged = readShardResults<ReportRow, { candidate: GateCandidate; live: ArtifactSummary | null }, typeof processedExpiries extends Map<string, infer V> ? V : never>(
      outputDir, mergeShards, targets.map(agency => agency.slug));
    for (const [slug, input] of merged.gateInputs) gateInputs.set(slug, input);
    for (const [slug, dates] of merged.processedExpiries) processedExpiries.set(slug, dates);
    rows.push(...merged.rows);
  } else {
    const tasks = targets.map(agency => () => processAgency(agency, fareOverrides, index.agencies));
    rows.push(...await runWithConcurrency(tasks, concurrency));
  }

  // Fail closed: nothing reaches R2 until the whole batch has passed the gate.
  await gateProcessedRows(rows, index.agencies);
  await checkShownOnce(rows, index.agencies);
  if (writeToR2) {
    const bySlug = new Map(index.agencies.map(agency => [agency.slug, agency]));
    try {
      const written = rows.filter(row => row.status === 'processed');
      await runWithConcurrency(written.map(row => () => publishRow(row, bySlug.get(row.slug)!, index.agencies)), concurrency);
      if (holdUploads) await holdRun({ prefix: runPrefix!, slugs: written.map(row => row.slug), suffixes: [...AGENCY_ARTIFACT_SUFFIXES] }, r2Put, outputDir);
    } finally {
      // Also after a failed upload: the agencies published before it already serve the new feed.
      if (qualityUpdates) console.log(`\nRecorded a fresh quality rating for ${qualityUpdates} agencies (commit config/agencies).`);
      if (expiryUpdates.length || qualityUpdates) {
        writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`);
      }
      if (expiryUpdates.length) {
        console.log(`\nUpdated feed expiry in index.json for ${expiryUpdates.length} agencies (commit public/data/index.json and config/agencies):`);
        for (const line of expiryUpdates.sort()) console.log(`  ${line}`);
      }
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION,
    outputDir,
    writeToR2,
    totals: {
      targets: targets.length,
      processed: rows.filter(row => row.status === 'processed').length,
      skipped: rows.filter(row => row.status === 'skipped').length,
      refused: rows.filter(row => row.status === 'refused').length,
      failed: rows.filter(row => row.status === 'failed').length,
    },
    skipSlugs: skipRows.map(row => row.slug),
    agencies: rows,
  };
  writeFileSync(resolve(outputDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`\nWrote ${report.totals.processed} reprocessed agencies to ${outputDir}`);
  console.log(`Report: ${resolve(outputDir, 'report.json')}`);
  const studio = rows.flatMap(row => (row.status === 'processed' && row.studioVehicles ? [row.studioVehicles] : []));
  if (studio.length) {
    const failedStudio = studio.filter(s => s.status === 'failed').length;
    console.log(`Studio buses needed (CIV-3176): ${studio.length - failedStudio} built, ${failedStudio} not built (warnings only), ${(studio.reduce((sum, s) => sum + s.ms, 0) / 60000).toFixed(1)} min in total, in ${studioVehiclesDir}`);
  }
  // Staged files are not public yet: the publish and promote steps bump the version.
  if (writeToR2 && !runPrefix) await bumpPublicDataVersion(`derived artifact reprocess (${report.totals.processed})`);
  for (const row of skipRows) console.log(`  skipped ${row.slug}: ${row.reason}`);
  for (const row of rows.filter(r => r.status === 'refused')) console.log(`  refused ${row.slug}: ${row.reason}`);
  if (report.totals.failed > 0 || report.totals.refused > 0) process.exitCode = 1;
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
