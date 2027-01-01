#!/usr/bin/env npx tsx
/**
 * refresh.ts — re-download every agency feed and rebuild its artifacts on R2.
 * Usage:
 *   npm run refresh              → all agencies with a feedUrl
 *   npm run refresh -- ttc yrt   → specific slugs only
 *
 * Agencies in a country with zero production-visible agencies (France, Mexico,
 * …) are skipped unless --i-am-launching-country is passed — weekly refresh
 * must not keep rewriting unlaunched-country R2 data by accident. See
 * AGENTS.md § Production Data Rules / pipeline/countryLaunchGate.ts.
 *
 * Release diff gate (releaseDiff.ts, shared with reprocess-derived-artifacts and
 * publish-data-release): an agency is refused when its rebuilt data would lose
 * more than 20% of its live stops, stop points or routes, lose a mode, match
 * another agency's output, become empty, shift headways broadly, or is already
 * expired. Nothing is written for it, its live data and metadata stay as they
 * are, and the rest of the run continues. Pass --allow-drop (with specific
 * slugs) to accept reviewed drops, or --allow <slug>:<flag> to accept one
 * reviewed flag for one agency. The report is written to tmp/release-diff/.
 *
 * The index.json stores feed sources + metadata. Artifact URLs are derived from slug.
 */
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { canRebuildPmtilesAfterRefresh, clearDataRefreshHandoff, writeDataRefreshMarker, writeRefreshRunResult, type RefreshAgencyStatus } from './dataRefreshMarker.js';
// loadEnv first so shared/config sees staging R2_PUBLIC_URL
import './loadEnv.js';
import { r2Put, r2Get, r2GetArchiveBuffer } from './r2.js';
import { buildAgencyIndex } from './agencyIndex.js';
import { mergeNightServiceIndex, type NightServiceIndexFile, type NightServiceRouteEntry } from './nightServiceIndex.js';
import { loadFareOverrides, manualBaseFareFor } from './fareOverrides.js';
import { configFromIndexEntry } from '../shared/agencyRegistryName.js';
import { runWithConcurrency } from './utils.js';
import { logGateRun } from './gateHoldLog.js';
import { markFeedHeld, shouldClearStaged } from './refreshMeta.js';
import { COUNTRY_LAUNCH_FLAG, isCountryLaunchBlocked, resolveAgencyCountry, type AgencyCountrySource } from './countryLaunchGate.js';
import { type HiddenRouteRecord } from './hiddenRoutes.js';
import { writeHiddenRoutes } from './hiddenRoutesWrite.js';
import { rescoreFeedQuality } from '../shared/feedQuality.js';
import { applyOverrides, buildGateReport, formatGateSummary, gateRunId, unknownOverrideSlugs, writeGateReport, ALLOW_DROP_FLAG, type RegistryAgency } from './releaseDiff.js';
import { agencyIdNotes, gateOverrides, onlySlugs, forceCountryLaunch, gateChecked, gateFlags, readRefreshLive, setGateRegistry } from './refresh/state.js';
import { keptOnUnusualWeek, savedCopyDate, savedCopyLine, savedCopyReport } from './usualWeekAfterEnd.js';
import type { AgencyEntry } from './refresh/types.js';
import { keptCopyReport } from './refresh/heldFeedCopy.js';
import { agencyFileUploads, refreshAgency } from './refresh/refreshAgency.js';
import { AGENCY_ID_NOTES_FILE, agencyIdLine, agencyIdReport } from './leftOutAgencyIds.js';
import { slugsToHold } from './refreshSafetyStop.js';
import { agencyShowsPublicly } from '../shared/agencyShows.js';
import { agencyTodayYmd } from '../shared/feedAvailability.js';
import { shownOncePairs } from './shownOnce.js';
import { holdOf, restoreLiveFiles, saveBeforeRun, settleShownOnce, shownOnceZips } from './refresh/settleShownOnce.js';

const AGENCY_ID_NOTES_PATH = resolve(AGENCY_ID_NOTES_FILE);

function writeJsonAtomically(filePath: string, value: unknown): void {
  const tempPath = `${filePath}.tmp-${process.pid}`;
  writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tempPath, filePath);
}

function bumpCacheBuild(): void {
  const cachePath = resolve('shared/cacheBuild.ts');
  const content = readFileSync(cachePath, 'utf8');
  const match = content.match(/export const CACHE_BUILD = (\d+)/);
  if (!match) return;
  const next = parseInt(match[1], 10) + 1;
  writeFileSync(
    cachePath,
    `/** Bumped by pipeline refresh when R2 artifacts change (busts browser IDB cache). */\nexport const CACHE_BUILD = ${next};\n`,
  );
}

function writeAgencySource(agency: AgencyEntry): void {
  const sourcePath = resolve('config/agencies', `${agency.slug}.json`);
  // The config keeps the name fields; index.json's `name` is built from them (#1245).
  writeFileSync(sourcePath, JSON.stringify(configFromIndexEntry(agency as unknown as Record<string, unknown>), null, 2) + '\n');
}

async function main() {
  clearDataRefreshHandoff();
  const indexPath = resolve('public/data/index.json');
  const index: { agencies: AgencyEntry[] } = JSON.parse(readFileSync(indexPath, 'utf8'));
  setGateRegistry(index.agencies as unknown as RegistryAgency[]);
  const overrideErrors = [...gateOverrides.errors, ...unknownOverrideSlugs(gateOverrides, index.agencies.map(a => a.slug))];
  if (overrideErrors.length) {
    console.error(overrideErrors.join('\n'));
    process.exit(1);
  }

  // CIV-6063: agencies the checked-in safety stop keeps on their current schedule; a dry-run stop refuses a write run here.
  const onHold = slugsToHold();

  // Fare overrides take precedence over the legacy fare field in index.json. Read through R2;
  // a failed read stops the run instead of silently publishing legacy fares (#1367).
  const fareOverrides = await loadFareOverrides();

  const targets = onlySlugs.length > 0
    ? index.agencies.filter(a => onlySlugs.includes(a.slug))
    : index.agencies;

  if (targets.length === 0) {
    console.error(`No agencies matched: ${onlySlugs.join(', ')}`);
    process.exit(1);
  }

  // Full registry for country-live checks (not just the filtered target list —
  // otherwise "refresh only metz" would see France as empty of live peers and
  // block, which is correct, but "refresh only ttc" must still see Canada live).
  const countryRegistry = index.agencies as AgencyCountrySource[];

  let failures = 0;
  let stale = 0;
  let uploads = 0;
  let countryLaunchSkips = 0;
  const refused: string[] = [];
  const noUsableSource: string[] = [];
  const keptCopies: string[] = [];
  const savedCopies: string[] = [];
  const kept: Array<{ slug: string; why: string }> = [];
  const refreshStatuses: Record<string, RefreshAgencyStatus> = {};
  const allNightServiceRoutes: NightServiceRouteEntry[] = [];
  const refreshedNightServiceAgencySlugs = new Set<string>();
  let existingNightServiceIndex: NightServiceIndexFile | null = null;
  if (onlySlugs.length === 0) {
    try {
      const raw = await r2Get('atlas/night-service.json');
      if (raw) existingNightServiceIndex = JSON.parse(raw) as NightServiceIndexFile;
    } catch (e) {
      console.warn(`  [warn] existing night-service.json could not be loaded — ${e instanceof Error ? e.message : e}`);
    }
  }
  const refreshedHiddenRoutes = new Map<string, HiddenRouteRecord[]>();
  for (const pair of shownOncePairs(index.agencies)) for (const slug of [pair.usual, pair.other]) shownOnceZips.set(slug, null);
  const sharedBefore = new Map(await Promise.all(index.agencies.filter(a => shownOnceZips.has(a.slug)).map(async a =>
    [a.slug, { agency: structuredClone(a), files: await saveBeforeRun(a.slug, r2Get).catch(() => ({})) }] as const)));
  const tasks = targets.map(agency => async () => {
    let logBuffer = '';
    const logger = {
      log: (msg: string) => {
        logBuffer += msg;
      }
    };
    try {
      if (onHold.has(agency.slug)) {
        refreshStatuses[agency.slug] = 'skipped';
        if (agencyShowsPublicly(agency)) console.log(`  ${agency.slug.padEnd(12)} ... held by the refresh safety stop (config/refresh-safety-stop.json); its current schedule stays`);
        return;
      }
      if (!forceCountryLaunch) {
        const country = resolveAgencyCountry(agency);
        if (isCountryLaunchBlocked(country, countryRegistry)) {
          countryLaunchSkips++;
          refreshStatuses[agency.slug] = 'skipped';
          console.log(
            `  ${agency.slug.padEnd(12)} ... skipped (unlaunched country: ${country} — ` +
              `pass ${COUNTRY_LAUNCH_FLAG} after explicit maintainer approval)`,
          );
          return;
        }
      }
      const heldStart = agency.heldFeedStart;
      const result = await refreshAgency(agency, manualBaseFareFor(fareOverrides, agency.slug, agency.fare), logger, allNightServiceRoutes);
      const summary = result.summary, savedLine = savedCopyLine(agency.slug, result, agency.lastFeedCheckAt);
      if (result.processed) refreshedNightServiceAgencySlugs.add(agency.slug);
      if (result.stale) stale++;
      if (result.refused) refused.push(agency.slug);
      if (result.noUsableSource) noUsableSource.push(`${agency.slug}: ${result.noUsableSource}`);
      else if (savedLine) savedCopies.push(savedLine);
      // #2414: the source kind is this run's whenever some source was usable.
      else if (agency.lastFeedSourceKind === 'kept-copy' && !result.savedCopy) keptCopies.push(`${agency.slug}: timetable that started ${heldStart} (${summary})`);
      if (!result.processed && (result.stale || result.refused)) kept.push({ slug: agency.slug, why: summary });
      refreshStatuses[agency.slug] = result.processed ? 'processed' : result.stale ? 'stale' : result.refused ? 'refused' : 'unchanged';
      // CIV-533: a feed this run did not process (unchanged, stale, refused) keeps its measured rating,
      // re-scored for today's date; a processed feed already has this run's rating.
      if (!result.processed && agency.feedQuality) {
        agency.feedQuality = rescoreFeedQuality(agency.feedQuality, agency.lastFeedExpiry, new Date().toISOString().slice(0, 10));
      }
      if (result.processed) {
        uploads++;
        if (result.hiddenRoutes) refreshedHiddenRoutes.set(agency.slug, result.hiddenRoutes);
      }
      console.log(`  ${agency.slug.padEnd(12)} ... ${summary}${logBuffer}`);
      // Clear staged flag once data is live so the next deploy shows the agency.
      if (agency.staged && shouldClearStaged(result)) delete agency.staged;
      // Write after each agency so a mid-run crash doesn't lose lastFeedExpiry for completed ones.
      writeJsonAtomically(indexPath, index);
      writeAgencySource(agency);
    } catch (e) {
      failures++;
      refreshStatuses[agency.slug] = 'failed';
      kept.push({ slug: agency.slug, why: `failed (${e instanceof Error ? e.message : e})` });
      console.log(`  ${agency.slug.padEnd(12)} ... FAILED — ${e instanceof Error ? e.message : e}${logBuffer}`);
    }
  });

  console.log(`Refreshing ${targets.length} agencies in parallel (concurrency 5)...`);
  if (!forceCountryLaunch) {
    console.log(
      `  (agencies in unlaunched countries are skipped; pass ${COUNTRY_LAUNCH_FLAG} to include them)`,
    );
  }
  await runWithConcurrency(tasks, 5);
  const { sent, same } = agencyFileUploads.counts();
  console.log(`Agency files: ${sent} sent, ${same} not sent since the stored one has the same bytes.`);

  // CIV-7517: a route two agencies' files hold is shown once, read from the files this run leaves in place.
  const settled = await settleShownOnce(index.agencies, new Set(targets.map(a => a.slug)), {
    zipOf: async agency => shownOnceZips.get(agency.slug) ?? (agency.lastRawArchiveKey ? r2GetArchiveBuffer(`gtfs/archive/${agency.slug}/${agency.lastRawArchiveKey}.zip`) : null),
    todayYmd: agency => agencyTodayYmd(agency),
    rebuild: async (agency, zip) => {
      if (onHold.has(agency.slug)) return false;
      const night: NightServiceRouteEntry[] = [];
      let log = '';
      const hold = holdOf(agency), keepDate = savedCopyDate(agency);
      const result = await refreshAgency(agency, manualBaseFareFor(fareOverrides, agency.slug, agency.fare), { log: msg => { log += msg; } }, night, zip);
      console.log(`  ${agency.slug.padEnd(12)} ... built again for a route shown once (CIV-7517): ${result.summary}${log}`);
      if (!result.processed) return false;
      Object.assign(agency, hold);
      keepDate();
      allNightServiceRoutes.splice(0, allNightServiceRoutes.length, ...allNightServiceRoutes.filter(r => r.agencySlug !== agency.slug), ...night);
      refreshedNightServiceAgencySlugs.add(agency.slug);
      if (result.hiddenRoutes) refreshedHiddenRoutes.set(agency.slug, result.hiddenRoutes);
      refreshStatuses[agency.slug] = 'processed';
      uploads++;
      writeJsonAtomically(indexPath, index);
      writeAgencySource(agency);
      return true;
    },
    keepLive: async agency => {
      const before = sharedBefore.get(agency.slug)!;
      if (!await restoreLiveFiles(agency.slug, before.files, { get: r2Get, put: r2Put })) return false;
      for (const key of Object.keys(agency)) delete (agency as unknown as Record<string, unknown>)[key];
      Object.assign(agency, before.agency);
      markFeedHeld(agency, agencyTodayYmd(agency));
      allNightServiceRoutes.splice(0, allNightServiceRoutes.length, ...allNightServiceRoutes.filter(r => r.agencySlug !== agency.slug));
      refreshedNightServiceAgencySlugs.delete(agency.slug);
      refreshedHiddenRoutes.delete(agency.slug);
      refreshStatuses[agency.slug] = 'refused';
      writeJsonAtomically(indexPath, index);
      writeAgencySource(agency);
      return true;
    },
  });
  for (const line of settled.toLookAt) console.warn(`::warning title=A route two agencies share needs a look (CIV-7517)::${line}`);
  for (const { slug, text } of settled.neither) {
    // Only when their live files couldn't be put back: a route on neither agency's map must never go out.
    failures++;
    refreshStatuses[slug] = 'failed';
    console.error(`::error title=A route is missing from both agencies (CIV-7517)::${text}`);
  }
  if (process.env.GITHUB_STEP_SUMMARY && settled.toLookAt.length + settled.neither.length) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### Routes two agencies share that need a look\n\n${[...settled.neither.map(n => n.text), ...settled.toLookAt].map(l => `- ${l}`).join('\n')}\n`);
  }

  const gateReport = buildGateReport(gateRunId('refresh'), 'refresh', gateChecked, gateOverrides, applyOverrides(gateFlags, gateOverrides));
  console.log(`\n${formatGateSummary(gateReport, writeGateReport(gateReport))}`);
  // CIV-2312: every hold, and how it turned out, in the committed log the refresh pull request carries.
  logGateRun(gateReport);

  const refreshResult = writeRefreshRunResult(targets.map(agency => agency.slug), refreshStatuses);

  console.log(`\n  index.json updated. ${targets.length - failures}/${targets.length} succeeded.`);
  if (countryLaunchSkips > 0) {
    console.log(
      `  ${countryLaunchSkips} skipped — unlaunched country (no production-visible agencies yet)`,
    );
  }
  // A full run always has agencies that kept their live data (country-gated,
  // stale, drop-refused); those still match the tiles, so only a failure
  // blocks the PMTiles rebuild.
  if (canRebuildPmtilesAfterRefresh(refreshResult)) {
    if (uploads > 0) bumpCacheBuild();
    writeDataRefreshMarker('refresh', [...targets.map(agency => agency.slug), ...settled.rebuilt]);
    console.log(`  ${uploads > 0 ? `cache build bumped (${uploads} agencies uploaded)` : 'no agency data changed'}`);
  }
  if (!canRebuildPmtilesAfterRefresh(refreshResult)) {
    console.error('  Refresh failed for some agencies — PMTiles rebuild is blocked until none fail.');
  }
  if (refused.length > 0) {
    console.warn(`${refused.length} agencies refused by the release diff gate and kept their live data (review the report, then rerun with ${ALLOW_DROP_FLAG} or --allow <slug>:<flag>): ${refused.sort().join(', ')}`);
  }
  if (failures > 0) {
    console.warn(`${failures} agencies failed to refresh (see warnings above). Continuing so action succeeds.`);
    // Do not exit(1) — partial success is normal for weekly refresh (expired feeds etc.)
  }
  if (stale > 0) {
    console.warn(`${stale} agencies are stale and retained their last good artifact.`);
  }
  // #1251: an agency with no usable source at all must not fail quietly week after week (TTC, two months).
  if (noUsableSource.length > 0) {
    const lines = noUsableSource.sort();
    console.error(`\nNO USABLE FEED SOURCE for ${lines.length} agencies (every source failed, was empty or invalid):`);
    for (const line of lines) console.error(`::error title=No usable feed source::${line}`);
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### No usable feed source (${lines.length})\n\nEvery source failed, was empty or invalid; each kept its last timetable.\n\n${lines.map(l => `- ${l}`).join('\n')}\n`);
    }
  }

  if (keptCopies.length > 0) {
    for (const line of keptCopies) console.warn(`::warning title=Used the copy Atlas kept::${line}`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, keptCopyReport(keptCopies));
  }

  if (savedCopies.length > 0) {
    for (const line of savedCopies) console.warn(`::warning title=Download failed, built from our saved copy::${line}`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, savedCopyReport(savedCopies));
  }

  // CIV-7321: said on the run page here; scripts/ops/agency-id-issues.ts keeps one issue per agency and id from the file.
  rmSync(AGENCY_ID_NOTES_PATH, { force: true });
  if (agencyIdNotes.length > 0) {
    for (const note of agencyIdNotes) console.warn(`::warning title=Agency id not in the config::${agencyIdLine(note)}`);
    mkdirSync(dirname(AGENCY_ID_NOTES_PATH), { recursive: true });
    writeFileSync(AGENCY_ID_NOTES_PATH, JSON.stringify(agencyIdNotes));
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, agencyIdReport(agencyIdNotes));
  }

  // CIV-6242: an agency that kept its map keeps a holiday or break week too, after it is over. Named, so each is looked at the same day.
  const onBreakMap = await keptOnUnusualWeek(kept, readRefreshLive);
  if (onBreakMap.length > 0) {
    console.error(`\nSTILL ON A HOLIDAY OR BREAK WEEK: ${onBreakMap.length} agencies kept that map because nothing newer was built:`);
    for (const line of onBreakMap) console.error(`::warning title=Still on a holiday or break week::${line}`);
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### Still on a holiday or break week (${onBreakMap.length})\n\nEach kept its last map because its download failed, its file was held or it has no newer file. Look at each today.\n\n${onBreakMap.map(l => `- ${l}`).join('\n')}\n`);
    }
  }

  await writeHiddenRoutes([...refreshedHiddenRoutes.entries()].map(([agencySlug, routes]) => ({ agencySlug, routes })), index.agencies);

  // Public agency directory (slug/name/region/center/bbox only) — lets consumers
  // discover slugs instead of hardcoding a per-agency map. Reflects the full
  // index.json regardless of --only-slug scope, since it's cheap and index.json
  // barely changes between runs.
  try {
    const agencyIndex = buildAgencyIndex(index.agencies);
    await r2Put('atlas/agencies.json', JSON.stringify(agencyIndex));
    console.log(`  agencies.json → R2 (${agencyIndex.agencyCount} agencies)`);
  } catch (e) {
    console.warn(`  [warn] agencies.json R2 write failed — ${e instanceof Error ? e.message : e}`);
  }

  // Last-run timestamps on R2 only — avoids a git commit when feeds are unchanged.
  // Preserve the other timestamp so a targeted run does not erase the last
  // full-run date (or vice versa).
  try {
    const existingMetaRaw = await r2Get('atlas/feed-refresh-meta.json');
    const existingMeta = existingMetaRaw
      ? JSON.parse(existingMetaRaw) as { lastCompletedAt?: string; lastScopedAt?: string }
      : {};
    const refreshedAt = new Date().toISOString();
    const feedRefreshMeta = onlySlugs.length === 0
      ? { ...existingMeta, lastCompletedAt: refreshedAt }
      : { ...existingMeta, lastScopedAt: refreshedAt };
    await r2Put('atlas/feed-refresh-meta.json', JSON.stringify(feedRefreshMeta));
    console.log(`  feed-refresh-meta.json → R2 (${onlySlugs.length === 0 ? 'full' : 'targeted'} run)`);
  } catch (e) {
    console.warn(`  [warn] feed-refresh-meta R2 write failed — ${e instanceof Error ? e.message : e}`);
  }

  if (onlySlugs.length === 0) {

    // Only built from a full run (onlySlugs empty) — a --only-slug run only has fresh
    // night-service data for the agencies it actually touched, and uploading that partial
    // set here would clobber every other agency's entries with nothing.
    try {
      const nightServiceIndex = mergeNightServiceIndex(
        existingNightServiceIndex,
        allNightServiceRoutes,
        refreshedNightServiceAgencySlugs,
      );
      await r2Put('atlas/night-service.json', JSON.stringify(nightServiceIndex));
      console.log(`  night-service.json → R2 (${nightServiceIndex.routeCount} routes across ${nightServiceIndex.agencyCount} agencies)`);
    } catch (e) {
      console.warn(`  [warn] night-service.json R2 write failed — ${e instanceof Error ? e.message : e}`);
    }
  }
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
