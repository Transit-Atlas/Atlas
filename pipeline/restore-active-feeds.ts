#!/usr/bin/env npx tsx
/**
 * Restore the newest available snapshot for active agencies whose public
 * processed artifacts were removed by the old "current-only" cleanup.
 *
 * Archive snapshots are inspected by their actual GTFS service dates, then
 * processed and published as atlas/{slug}*.json. Raw zips live only in the
 * private archive bucket (no public gtfs/{slug}.zip any more); the archive
 * object is left in place, and a feed downloaded because no archive existed
 * is archived under its stamped key.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import './loadEnv.js';
import { peekFeedDates } from './feedDates.js';
import { reprocessArchivePick, type ArchivePickAgency } from './archivePick.js';
import { downloadFeedBuffer, loadSupplementalFeeds, processAgencyFeeds, type AgencyProcessingOptions } from './agencyFeeds.js';
import { resolveFeedUrl } from './feedUrl.js';
import {
  rawFeedArchiveKey,
  r2Get,
  r2GetArchiveBuffer,
  r2ListArchive,
  r2ListArchiveObjects,
  r2Put,
  r2PutArchive,
} from './r2.js';
import { putStoredJson } from './compressedFiles.js';
import { buildAgencyIndex } from './agencyIndex.js';
import { buildHiddenRoutesForAgency, mergeHiddenRoutes, type HiddenRoutesFile } from './hiddenRoutes.js';
import { recordedFeedExpiry } from './refreshMeta.js';
import { agencyTodayYmd, isActiveProductionFeed, isStalePrimaryProductionFeed, type FeedAvailabilityEntry, todayUtcYmd } from '../shared/feedAvailability.js';
import { bumpPublicDataVersion } from './dataVersion.js';
import { resolveAgencyTimezone } from '../shared/agencyTimezone.js';
import { configFromIndexEntry } from '../shared/agencyRegistryName.js';
import { assertKnownFlags } from './cliFlags.js';
import { agencyUploadList } from './runArtifacts.js';
import { releaseBaselineReader, withCarriedFromLive } from './releaseDiffBaseline.js';
import { STRETCHES_SUFFIX } from '../shared/rules/paths.js';
import { HIDDEN_ROUTES_KEY } from './hiddenRoutesWrite.js';

interface Agency extends FeedAvailabilityEntry, AgencyProcessingOptions {
  slug: string;
  name: string;
  center?: [number, number];
  timezone?: string | null;
  timezoneOverride?: string;
  feedUrl?: string | null;
  feedApiKeyEnvVar?: string;
  feedApiKeyParam?: string;
  lastFeedVersion?: string | null;
  lastRawArchiveKey?: string | null;
  [key: string]: unknown;
}

interface FeedInfo {
  expiry: string | null;
  version: string | null;
}

interface Candidate {
  key: string;
  stem: string;
  body: Buffer;
  info: FeedInfo;
}

const indexPath = resolve('public/data/index.json');
const today = todayUtcYmd().replace(/-/g, '');

/** CIV-4870: the archive's service end and feed_version, read the one way every archive pick reads them (feedDates peekFeedDates). */
async function readFeedInfo(body: Buffer): Promise<FeedInfo> {
  const dates = await peekFeedDates(body);
  return { expiry: dates.feedExpiry, version: dates.feedVersion };
}

/**
 * CIV-4870: the archived zip to restore from is the one reprocess builds from (reprocessArchivePick: newest upload, the
 * #859 date fallback, and #1144: a zip whose timetable hasn't started never replaces one in service). The probe run
 * 48377604010 found 142 of 707 archived agencies where restore's own rule (latest service end) picked another zip, 5 of
 * them not yet started (Burlington: its in-service zip ends 2027-01-09, restore took the one starting 2027-01-10).
 */
async function newestArchiveCandidate(agency: Agency): Promise<Candidate | null> {
  const prefix = `gtfs/archive/${agency.slug}/`;
  const objects = await r2ListArchiveObjects(prefix);
  const pick = await reprocessArchivePick(objects, agency as ArchivePickAgency, agencyTodayYmd(agency as never), r2GetArchiveBuffer);
  if (pick && 'refuse' in pick) throw new Error(pick.refuse);
  if (!pick) return null;
  const body = pick.body ?? await r2GetArchiveBuffer(pick.key);
  if (!body) return null;
  return { key: pick.key, stem: pick.key.slice(prefix.length, -'.zip'.length), body, info: await readFeedInfo(body) };
}

async function restoreAgency(agency: Agency, candidate: Candidate): Promise<{ agency: Agency; hiddenRoutes: ReturnType<typeof buildHiddenRoutesForAgency> }> {
  console.log(`\n${agency.slug}: ${candidate.stem} (service through ${candidate.info.expiry ?? 'unknown'})`);
  // Supplementals (e.g. a separate rail zip) are not archived, so they come from
  // their configured URLs; any failure fails this agency instead of restoring main-only data.
  const supplementalFeeds = await loadSupplementalFeeds(agency, downloadFeedBuffer);
  const result = await processAgencyFeeds(candidate.body, supplementalFeeds, agency, {}, message => console.log(`  ${message}`));
  if (result.featureCount === 0) throw new Error('processed feed produced 0 route features');

  const rawArchiveKey = candidate.stem || rawFeedArchiveKey(result.feedExpiry, result.feedVersion, candidate.body);
  // A feed fetched from its URL has no archive copy yet; keep it so the data can be rebuilt.
  if (!candidate.stem) {
    await r2PutArchive(`gtfs/archive/${agency.slug}/${rawArchiveKey}.zip`, candidate.body, 'application/zip');
  }
  // CIV-6050: the lines live has out for a holiday or a break stay remembered.
  result.geojson = await withCarriedFromLive(releaseBaselineReader(r2Get), agency.slug, result.geojson, result.stopsJson);
  // CIV-5599: the one upload list (runArtifacts.ts), shared with process-gtfs and refreshAgency (CIV-3205, CIV-5095: the
  // timetable unless ATLAS_TIMETABLE_UPLOAD=0).
  await Promise.all(agencyUploadList(agency.slug, {
    '': result.geojson, '-stops': result.stopsJson, '-corridors': result.corridorsGeojson, '-trips': result.tripsJson,
    '-stops-meta': result.stopsMetaJson, '-sections': result.sectionsJson, '-stop-edges': result.stopEdgesJson,
    '-timetable': result.timetableJson, [STRETCHES_SUFFIX]: result.stretchesJson,
  }).map(([key, body]) => putStoredJson(key, body)));

  // Same rule as refresh: the later of feed_info's end and the capped calendar end (#687).
  const lastFeedExpiry = recordedFeedExpiry(result.feedExpiry, result.calendarExpiry, today, result.calendarOnlyEnd);
  const updated: Agency = {
    ...agency,
    center: result.center ?? agency.center,
    timezone: resolveAgencyTimezone(result.timezone, agency),
    lastFeedExpiry,
    lastPeekedExpiry: result.calendarExpiry,
    lastFeedVersion: result.feedVersion,
    lastRawArchiveKey: rawArchiveKey,
    lastRefreshedAt: todayUtcYmd(),
  };
  return {
    agency: updated,
    hiddenRoutes: buildHiddenRoutesForAgency(updated, result.geojson),
  };
}

async function main(): Promise<void> {
  assertKnownFlags(process.argv.slice(2), {}); // CIV-3017: a mistyped flag must not turn into a real write
  const index = JSON.parse(readFileSync(indexPath, 'utf8')) as { agencies: Agency[] };
  // Stale in each agency's own local date (agencyTodayYmd, the default).
  const targets = index.agencies.filter(agency => isStalePrimaryProductionFeed(agency));
  const archiveKeys = await r2ListArchive('gtfs/archive/');
  console.log(`Restoring ${targets.length} stale active agencies from ${archiveKeys.length} archive objects.`);

  const restored: string[] = [];
  const failed: string[] = [];
  const hiddenUpdates: Array<{ agencySlug: string; routes: ReturnType<typeof buildHiddenRoutesForAgency> }> = [];
  for (const agency of targets) {
    try {
      let candidate = await newestArchiveCandidate(agency);
      if (!candidate && agency.feedUrl) {
        console.log(`\n${agency.slug}: no archived ZIP; trying ${agency.feedUrl}`);
        const body = await downloadFeedBuffer(resolveFeedUrl(agency.feedUrl, agency.feedApiKeyEnvVar, agency.feedApiKeyParam)!);
        const info = await readFeedInfo(body);
        candidate = { key: '', stem: '', body, info };
      }
      if (!candidate) throw new Error('no archived ZIP and no feed URL');

      const result = await restoreAgency(agency, candidate);
      const updated = result.agency;
      const position = index.agencies.findIndex(item => item.slug === agency.slug);
      index.agencies[position] = updated;
      const configPath = resolve('config/agencies', `${agency.slug}.json`);
      if (existsSync(configPath)) writeFileSync(configPath, `${JSON.stringify(configFromIndexEntry(updated as unknown as Record<string, unknown>), null, 2)}\n`);
      hiddenUpdates.push({ agencySlug: agency.slug, routes: result.hiddenRoutes });
      restored.push(agency.slug);
    } catch (error) {
      failed.push(`${agency.slug}: ${error instanceof Error ? error.message : String(error)}`);
      console.error(`  FAILED ${agency.slug}: ${failed.at(-1)}`);
    }
  }

  writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`);

  const agencyIndex = buildAgencyIndex(index.agencies);
  await r2Put('atlas/agencies.json', JSON.stringify(agencyIndex));
  let hiddenRoutes: HiddenRoutesFile | null = null;
  const hiddenRaw = await r2Get(HIDDEN_ROUTES_KEY);
  if (hiddenRaw) hiddenRoutes = JSON.parse(hiddenRaw) as HiddenRoutesFile;
  const mergedHiddenRoutes = mergeHiddenRoutes(
    hiddenRoutes,
    hiddenUpdates,
    new Set(index.agencies.filter(agency => isActiveProductionFeed(agency)).map(agency => agency.slug)),
  );
  await r2Put(HIDDEN_ROUTES_KEY, JSON.stringify(mergedHiddenRoutes));
  await bumpPublicDataVersion(`restore active feeds (${restored.length})`);

  console.log(`\nRestored ${restored.length}/${targets.length} agencies.`);
  if (failed.length) {
    console.error(`Failed ${failed.length}:`);
    for (const message of failed) console.error(`  ${message}`);
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
