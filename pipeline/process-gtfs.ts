#!/usr/bin/env npx tsx
/**
 * process-gtfs.ts — add or update one agency from a local GTFS zip or remote URL.
 * Usage: npm run process -- <path/to/feed.zip | https://.../feed.zip> <slug> [Display Name] [lat,lon] [--dry-run] [--i-am-launching-country]
 * Uploads the processed GeoJSON artifacts to R2.
 * Updates public/data/index.json with name/center + preserves feed source config.
 * Artifact URLs are derived (no longer stored per-agency in the index).
 * Requires R2_* creds in .env.local.
 *
 * --dry-run: process the feed exactly as normal, but write the resulting
 * artifacts to tmp/process-preview/<slug>/ on local disk instead of
 * uploading to R2, and don't touch public/data/index.json or
 * config/agencies/<slug>.json. Lets you inspect real processed output
 * (shapes, tiers, route counts) before committing to a live publish — no
 * R2 credentials needed for this mode.
 *
 * --i-am-launching-country: required (with explicit maintainer approval) to
 * write R2 artifacts for a country that still has zero production-visible
 * agencies (France, Mexico, …). Without it, real (non-dry-run) process for
 * those countries hard-refuses — see AGENTS.md § Production Data Rules.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { resolve } from 'path';
// loadEnv first so shared/config sees staging/prod R2_PUBLIC_URL
import { DRY_RUN_ENV_LABEL, LOADED_ENV_FILE, isProductionPublicR2Bucket } from './loadEnv.js';
import { loadSupplementalFeeds, processAgencyFeeds, type AgencyFeedConfig } from './agencyFeeds.js';
import { downloadFeedBuffer } from './downloadFeed.js';
import { r2Put, r2Get, r2PutArchive, rawFeedArchiveKey } from './r2.js';
import { loadFareOverrides, manualBaseFareFor } from './fareOverrides.js';
import { bumpPublicDataVersion } from './dataVersion.js';
import {
  formatOverrideResolvedLog,
  formatOverrideUserFacingClearedLog,
  issueBacksCorrectionNotices,
  reconcileExcludeRouteShortNames,
  routeShortNamesInGtfsZip,
  upstreamFeedChanged,
} from './overrideAudit.js';
import { readFeedReviewHistory, reviewStatusForNewFeed } from './feedReview.js';
import { todayUtcIsoDate } from './utils.js';
import { agencyTodayYmd } from '../shared/feedAvailability.js';
import { configFromIndexEntry, withRegistryName } from '../shared/agencyRegistryName.js';
import { readConfigAgencyName, resolveAgencyName } from './agencyName.js';
import { pipelineRunDateYmd } from './pipelineTimeZone.js';
import { candidateIsOlderThanActive, recordedFeedExpiry, routeLineCount, stampListingEnd } from './refreshMeta.js';
import {
  COUNTRY_LAUNCH_FLAG,
  assertCountryMayWriteToR2,
  resolveAgencyCountry,
  type AgencyCountrySource,
} from './countryLaunchGate.js';
import { buildHiddenRoutesForAgency, mergeHiddenRoutes, type HiddenRoutesFile } from './hiddenRoutes.js';
import { clearDataRefreshHandoff, writeDataRefreshMarker } from './dataRefreshMarker.js';
import { resolveAgencyTimezone } from '../shared/agencyTimezone.js';
import { assertKnownFlags } from './cliFlags.js';
import { agencyUploadList } from './runArtifacts.js';
import { applyPublishFlags } from '../scripts/lib/publishFlags.js';
import { agencyShowsPublicly } from '../shared/agencyShows.js';

console.log(LOADED_ENV_FILE === DRY_RUN_ENV_LABEL
  ? `  env: ${DRY_RUN_ENV_LABEL}`
  : `  env: ${LOADED_ENV_FILE} (bucket=${process.env.R2_BUCKET_NAME ?? '?'}${isProductionPublicR2Bucket() ? ' [PRODUCTION]' : ' [non-prod]'})`);

const FLAG_ARGS = new Set(['--dry-run', COUNTRY_LAUNCH_FLAG]);
assertKnownFlags(process.argv.slice(2), { '--dry-run': 'flag', '--force': 'flag', '--i-am-launching-country': 'flag' }); // CIV-3017: a mistyped flag must not turn into a real write
const rawArgs = process.argv.slice(2);
const dryRun = rawArgs.includes('--dry-run');
const force = rawArgs.includes('--force');
const forceCountryLaunch = rawArgs.includes(COUNTRY_LAUNCH_FLAG);
const positional = rawArgs.filter(a => !FLAG_ARGS.has(a) && a !== '--force');

const input = positional[0];
const slug = positional[1];
const agencyName = resolveAgencyName(positional[2], slug, positional[2] ? null : readConfigAgencyName(slug));
const centerArg = positional[3];

if (!input || !slug) {
  console.error(
    `Usage: npm run process -- <gtfs.zip | https://feed.zip> <slug> [name] [lat,lon] [--dry-run] [--force] [${COUNTRY_LAUNCH_FLAG}]`,
  );
  process.exit(1);
}

function writeAgencySource(agency: Record<string, unknown>): void {
  const sourcePath = resolve('config/agencies', `${String(agency.slug)}.json`);
  // The config keeps the name fields; index.json's `name` is built from them (#1245).
  writeFileSync(sourcePath, JSON.stringify(configFromIndexEntry(agency), null, 2) + '\n');
}

if (!dryRun && !process.env.R2_ACCESS_KEY_ID) {
  console.error('Missing R2 credentials. Add R2_* vars to .env.local');
  process.exit(1);
}

const argCenter = centerArg
  ? (centerArg.split(',').map(Number) as [number, number])
  : null;

async function downloadToBuffer(url: string): Promise<Buffer> {
  console.log(`  Downloading ${url} ...`);
  return downloadFeedBuffer(url);
}

function loadAgencyRegistry(): AgencyCountrySource[] {
  const indexPath = resolve('public/data/index.json');
  if (!existsSync(indexPath)) return [];
  const index = JSON.parse(readFileSync(indexPath, 'utf8')) as { agencies?: AgencyCountrySource[] };
  return index.agencies ?? [];
}

/** Region/center for the slug from index.json or config/agencies/<slug>.json. */
function loadAgencyCountryHints(slugToLoad: string): { region?: string | null; center?: [number, number] | null } {
  const indexPath = resolve('public/data/index.json');
  if (existsSync(indexPath)) {
    const index = JSON.parse(readFileSync(indexPath, 'utf8')) as { agencies?: AgencyCountrySource[] };
    const entry = index.agencies?.find(a => a.slug === slugToLoad);
    if (entry) return { region: entry.region, center: entry.center };
  }
  const sourcePath = resolve('config/agencies', `${slugToLoad}.json`);
  if (existsSync(sourcePath)) {
    const entry = JSON.parse(readFileSync(sourcePath, 'utf8')) as AgencyCountrySource;
    return { region: entry.region, center: entry.center };
  }
  return {};
}

async function main() {
  // CIV-3793: build with the publish job's switches, so a local run reads routes as the live map does.
  applyPublishFlags();
  if (!dryRun) clearDataRefreshHandoff();
  // Fail fast on unlaunched countries before any download / parse work.
  // --dry-run is always fine (local disk only).
  if (!dryRun) {
    const hints = loadAgencyCountryHints(slug);
    const country = resolveAgencyCountry({
      region: hints.region,
      center: argCenter ?? hints.center ?? null,
    });
    assertCountryMayWriteToR2({
      country,
      agencies: loadAgencyRegistry(),
      forceLaunch: forceCountryLaunch,
      slug,
      action: 'R2 process upload',
    });
  }

  let zipPath = input;
  let buf: Buffer;

  if (/^https?:\/\//i.test(input)) {
    buf = await downloadToBuffer(input);
    // Save a copy to tmp/ for reference / re-runs
    const tmpDir = resolve('tmp');
    if (!existsSync(tmpDir)) mkdirSync(tmpDir, { recursive: true });
    const tmpZip = resolve(tmpDir, `${slug}.zip`);
    writeFileSync(tmpZip, buf);
    zipPath = tmpZip;
    console.log(`  Saved to ${tmpZip}`);
  } else {
    buf = readFileSync(input);
  }

  console.log(`\nAtlas — processing ${zipPath}`);

  const indexPath = resolve('public/data/index.json');
  let agencyConfig: AgencyFeedConfig = { slug };
  let previousFeedExpiry: string | null = null;
  let previousPeekedExpiry: string | null = null;
  let previousRefreshedAt: string | null = null;
  let issueUrl: string | undefined;
  let manualBaseFare: number | undefined;
  if (existsSync(indexPath)) {
    const index = JSON.parse(readFileSync(indexPath, 'utf8')) as {
      agencies: Array<AgencyFeedConfig & { issueUrl?: string; lastFeedExpiry?: string | null; lastPeekedExpiry?: string | null; lastRefreshedAt?: string | null }>;
    };
    const entry = index.agencies.find(a => a.slug === slug);
    if (entry) agencyConfig = entry;
    previousFeedExpiry = entry?.lastFeedExpiry ?? null;
    previousPeekedExpiry = entry?.lastPeekedExpiry ?? null;
    previousRefreshedAt = entry?.lastRefreshedAt ?? null;
    issueUrl = entry?.issueUrl;
    if (entry?.fare != null) manualBaseFare = entry.fare; // legacy fallback
  }
  const { excludeRouteShortNames } = agencyConfig;

  if (excludeRouteShortNames?.length) {
    const present = await routeShortNamesInGtfsZip(buf);
    const { resolved } = reconcileExcludeRouteShortNames(present, excludeRouteShortNames);
    if (resolved.length > 0) {
      console.log(`  ${formatOverrideResolvedLog(slug, resolved, issueUrl)}`);
    }
  }
  // fare-overrides.json takes precedence over legacy index.json fare field; a failed read
  // throws instead of silently publishing the legacy fare (#1367).
  const fareOverrides = await loadFareOverrides();
  manualBaseFare = manualBaseFareFor(fareOverrides, slug, manualBaseFare);

  // Supplemental feeds (e.g. a separate rail zip) always come from the agency's
  // configured URLs; any failure aborts rather than publishing a main-only artifact.
  const supplementalFeeds = await loadSupplementalFeeds(agencyConfig, downloadToBuffer);
  const { geojson, corridorsGeojson, stopsJson, tripsJson, stopsMetaJson, timetableJson, sectionsJson, stopEdgesJson, featureCount, center: computedCenter, timezone, livePollingSidecar, feedExpiry: feedInfoExpiry, calendarExpiry, calendarOnlyEnd, listingEnd, feedVersion, shapeAnomalies, feedQuality, supplementalFeatureCounts } = await processAgencyFeeds(buf, supplementalFeeds, agencyConfig, { manualBaseFare, force, fileDate: pipelineRunDateYmd() }, msg => {
    process.stdout.write(`  ${msg.padEnd(60, ' ')}\r`);
  });
  for (const supp of supplementalFeatureCounts) {
    console.log(`\n  + supplemental ${supp.url}: ${supp.featureCount} features`);
  }
  const center = argCenter ?? computedCenter ?? [0, 0];

  const todayYmd = todayUtcIsoDate().replace(/-/g, '');
  // Same rule as refresh: the later of feed_info's end and the capped calendar end (#687).
  const feedExpiry = recordedFeedExpiry(feedInfoExpiry, calendarExpiry, todayYmd, calendarOnlyEnd);
  // --force is the explicit maintainer override for a known-current source that omits or
  // misstates feed_info metadata; validation and the zero-feature guard still apply below.
  if (!dryRun && !force && candidateIsOlderThanActive({
    candidateExpiry: feedExpiry, existingExpiry: previousFeedExpiry,
    existingPeekedExpiry: previousPeekedExpiry, recordedAt: previousRefreshedAt, todayYmd,
  })) {
    throw new Error(`Refusing to replace ${slug}: downloaded feed ends ${feedExpiry ?? 'unknown'}, older than active snapshot ${previousFeedExpiry}`);
  }
  if (!dryRun && (featureCount === 0 || routeLineCount(geojson) === 0)) {
    throw new Error(`Refusing to replace ${slug}: processed feed produced 0 route lines; active snapshot unchanged`);
  }
  if (!dryRun && (!feedExpiry || feedExpiry < agencyTodayYmd({ timezone: resolveAgencyTimezone(timezone, agencyConfig) }))) {
    console.log(`  [warn] publishing ${slug} as the latest available schedule; feed service ends ${feedExpiry ?? 'unknown'}`);
  }

  const kb = Math.round(Buffer.byteLength(geojson) / 1024);

  if (dryRun) {
    const previewDir = resolve('tmp/process-preview', slug);
    mkdirSync(previewDir, { recursive: true });
    const files: Record<string, string> = {
      [`${slug}.json`]: geojson,
      [`${slug}-stops.json`]: stopsJson,
      [`${slug}-corridors.json`]: corridorsGeojson,
      [`${slug}-trips.json`]: tripsJson,
      [`${slug}-stops-meta.json`]: stopsMetaJson,
      [`${slug}-sections.json`]: sectionsJson,
      [`${slug}-stop-edges.json`]: stopEdgesJson,
      [`${slug}-timetable.json`]: timetableJson,
    };
    if (livePollingSidecar) {
      files[`live-polling-${slug}.json`] = JSON.stringify(livePollingSidecar, null, 2);
    }
    // Always written (even empty) so its mere presence distinguishes "generated with
    // anomaly-tracking support, zero found" from "preview predates this check".
    files[`${slug}-shape-anomalies.json`] = JSON.stringify(shapeAnomalies ?? [], null, 2);
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(resolve(previewDir, name), content);
    }
    console.log(`\n  DRY RUN — wrote ${Object.keys(files).length} artifact(s) to ${previewDir}/ (${kb} KB main geojson, ${featureCount} features)`);
    console.log(`  Nothing uploaded to R2. public/data/index.json and config/agencies/${slug}.json NOT modified.`);
    console.log(`  Resulting agency record would be: name="${agencyName}", center=${JSON.stringify(argCenter ?? computedCenter ?? [0, 0])}, timezone=${timezone ?? 'null'}, feedExpiry=${feedExpiry ?? 'null'}, feedVersion=${feedVersion ?? 'null'}`);
    if (shapeAnomalies?.length) {
      console.log(`  ${shapeAnomalies.length} shape(s) needed correction during parsing (truncated jump, de-interleaved duplicate sequences, and/or a repaired/flagged interleaved sub-path) — see ${slug}-shape-anomalies.json.`);
    }
    console.log(`  Feed quality: ${feedQuality.status} (${feedQuality.score}/100)${feedQuality.reasons.length ? ` — ${feedQuality.reasons.join(' ')}` : ''}`);
    console.log(`  Run "npm run route-report -- ${slug}" to check for anomaly patterns (mismatched headways, near-duplicate headsigns, shape corrections) before publishing.`);
    console.log(`  Re-run without --dry-run once you're satisfied to actually publish.\n`);
    return;
  }

  // CIV-5043: the one upload list, shared with refreshAgency (CIV-3205, CIV-5095: the timetable unless ATLAS_TIMETABLE_UPLOAD=0).
  const uploads = agencyUploadList(slug, {
    '': geojson, '-stops': stopsJson, '-corridors': corridorsGeojson, '-trips': tripsJson, '-stops-meta': stopsMetaJson,
    '-sections': sectionsJson, '-stop-edges': stopEdgesJson, '-timetable': timetableJson,
  }, livePollingSidecar).map(([key, body]) => r2Put(key, body));
  const [url] = await Promise.all(uploads);
  console.log(`  Uploaded → ${url}`);
  await bumpPublicDataVersion(`process ${slug}`);

  const archiveKey = rawFeedArchiveKey(feedExpiry, feedVersion, buf);
  await r2PutArchive(`gtfs/archive/${slug}/${archiveKey}.zip`, buf, 'application/zip');
  console.log(`  Archived → gtfs/archive/${slug}/${archiveKey}.zip`);

  let index: { agencies: any[] } = { agencies: [] };
  if (existsSync(indexPath)) {
    index = JSON.parse(readFileSync(indexPath, 'utf8'));
  }
  const existing = index.agencies.findIndex(a => a.slug === slug);
  // Artifact URLs are now derived (see shared/config.ts getAgencyArtifactUrls).
  // Only persist name, center, and source config.
  if (existing >= 0) {
    const prev = index.agencies[existing];
    const updated = {
      // A name argument renames the agency's name fields too (#1245), so the next index build keeps it.
      ...withRegistryName(prev, agencyName),
      center,
      timezone: resolveAgencyTimezone(timezone, { timezone: prev.timezone, timezoneOverride: agencyConfig.timezoneOverride ?? prev.timezoneOverride }),
      lastFeedExpiry: feedExpiry,
      lastPeekedExpiry: calendarExpiry,
      lastFeedVersion: feedVersion,
      lastRefreshedAt: todayUtcIsoDate(),
      feedQuality,
    };
    stampListingEnd(updated, listingEnd);
    if (upstreamFeedChanged(prev, calendarExpiry, feedVersion)) {
      updated.feedReviewStatus = reviewStatusForNewFeed(readFeedReviewHistory().agencies[slug] ?? [], updated.reviewFeedVersion, feedVersion);
      if (updated.reviewFeedVersion && updated.reviewFeedVersion !== feedVersion) delete updated.reviewFeedVersion;
      if (prev.overrideNote && !issueBacksCorrectionNotices(prev)) delete updated.issueUrl; // CIV-4799: only with its note
      delete updated.overrideNote;
      if (prev.issueUrl || prev.overrideNote) console.log(`  ${formatOverrideUserFacingClearedLog(slug)}`);
    }
    index.agencies[existing] = updated;
  } else {
    index.agencies.push({ slug, name: agencyName, center, timezone: resolveAgencyTimezone(timezone, agencyConfig), feedUrl: null, lastFeedExpiry: feedExpiry, lastPeekedExpiry: calendarExpiry, lastFeedVersion: feedVersion, lastRefreshedAt: todayUtcIsoDate(), feedQuality });
  }
  writeFileSync(indexPath, JSON.stringify(index, null, 2));
  const savedAgency = index.agencies.find(a => a.slug === slug);
  if (savedAgency) writeAgencySource(savedAgency);
  console.log(`  index.json updated\n`);

  try {
    let existing: HiddenRoutesFile | null = null;
    const raw = await r2Get('atlas/hidden-routes.json');
    if (raw) existing = JSON.parse(raw) as HiddenRoutesFile;
    const hiddenRoutes = mergeHiddenRoutes(
      existing,
      [{ agencySlug: slug, routes: buildHiddenRoutesForAgency({ slug, name: agencyName, region: savedAgency?.region ?? null }, geojson) }],
      new Set(index.agencies.filter(a => agencyShowsPublicly(a)).map(a => a.slug)),
    );
    await r2Put('atlas/hidden-routes.json', JSON.stringify(hiddenRoutes));
    console.log(`  hidden-routes.json → R2 (${hiddenRoutes.routeCount} routes)`);
  } catch (e) {
    console.warn(`  [warn] hidden-routes.json write failed — ${e instanceof Error ? e.message : e}`);
  }
  writeDataRefreshMarker('process', [slug]);
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
