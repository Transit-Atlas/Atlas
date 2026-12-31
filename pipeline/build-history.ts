#!/usr/bin/env npx tsx
/**
 * build-history.ts — compile generated and manual history configurations.
 * Usage: npm run build-history
 *
 * Data sources:
 *   atlas-archive  history/{slug}/{routeShortName}/{feed_end_date}.json
 *                  → written by refresh.ts only when a route's headway changes
 *   atlas (public) atlas/{slug}.json
 *                  → current headways; used as the final data point
 *
 * Agencies auto-appear once they have ≥1 route with a recorded change that
 * differs from current atlas data. Lightweight history/{slug}/coverage.json
 * metadata can add covered schedule years without duplicating unchanged route
 * snapshots. BASE_HISTORY handles manual case-study data (e.g. GCRTA
 * pre-pipeline snapshots).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { historyKeepsAgency } from './historyKeepsAgency.js';
import { config } from 'dotenv';
import { r2Get, r2Put } from './r2.js';
import { packedHistoryArchive, storageArchive } from './historyArchivePack.js';
import { mergeAliasedRoutes, foldDirectionTripDurations, aliasesFromDirectionSplits, withGeneratedAliases, projectArchiveByDay, projectSidecarByDay, worseArchiveChange, worseSidecarEntry, type HistoryRouteAliases } from './historyIdentity.js';
import { newBuildReport } from './historyV2Build.js';
import { historyV2FromEnv, v1OverV2Refusal } from './historyV2Flag.js';
import { compileAgencyShapes, formatShapeGap, shapeGaps } from './historyShapes.js';
import { yearsAvailable } from '../shared/historyV2Reader.js';
import { getPeriodKeySortValue, yearMonthOf } from './historyPeriods.js';
import { writeHistoryAgencyList } from '../scripts/build/build-history-agency-list.js';
import { type HistoryPeriodRemaps, remapKeysByPeriod, seedSidecarOnlyKeys } from './historyRouteConfig.js';
import { assertKnownFlags } from './cliFlags.js';
import { newReadFailures, readArchiveChanges, readTripDurationRoutes } from './historyBuildArchive.js';
import { readV2Shapes, readV2Sidecars } from './historyBuildV2Reads.js';
import { mergeBaseHistory } from './historyBuildSeeds.js';
import { artifactDirectionSplits, loadAllCurrentHeadways } from './historyBuildCurrent.js';
import { applyRouteIdentitySplits } from './historyBuildIdentitySplit.js';
import { buildHistoryData, type HistoryRegistryEntry } from './historyBuildAgencies.js';
import { readHistoryHiddenFigures } from './historyHiddenFigures.js';

config({ path: resolve('.env.local') });

assertKnownFlags(process.argv.slice(2), { '--dry-run': 'flag', '--verify-only': 'flag', '--local-archive': 'value' }); // CIV-3017: a mistyped flag must not turn into a real write
const dryRun = process.argv.includes('--dry-run');
/**
 * CIV-415: --local-archive <dir> (dry runs only) reads v2 sidecars and shapes from <dir>/history-v2/{slug}/*.json and
 * <dir>/history-v2-shapes/{slug}/*.json as well as the archive, a local file winning over the archived one with the same
 * key, so a locally backfilled agency (backfill-history-v2.ts --out-dir <dir>) can be checked before any upload.
 */
const localArchiveArg = process.argv.indexOf('--local-archive');
const localArchive = localArchiveArg >= 0 ? resolve(process.argv[localArchiveArg + 1]) : null;
if (localArchive && !dryRun) throw new Error('--local-archive is for dry runs only');

/**
 * History v2 is opt-in: ATLAS_HISTORY_V2=1. Unset, this build produces exactly what origin/main
 * produced (the weekly refresh-feeds cron publishes history-config.json from here).
 */
const v2 = historyV2FromEnv();

async function main() {
  console.log('Compiling route history from R2 snapshots...');
  const verifyOnly = process.argv.includes('--verify-only');
  if (verifyOnly) console.log('Verify-only mode: production history will not be overwritten.');

  if (!process.env.R2_ACCESS_KEY_ID) {
    console.error('Missing R2 credentials. Add R2_* vars to .env.local');
    process.exit(1);
  }

  // #1703: never let a flag-off build overwrite a live v2 config (checked before any work, so nothing is written).
  if (!dryRun && !verifyOnly) {
    const refusal = v1OverV2Refusal(v2, await r2Get('atlas/history-config.json'));
    if (refusal) {
      console.error(refusal);
      process.exit(1);
    }
  }

  // Load index.json for name/region/center lookup
  const indexPath = resolve('public/data/index.json');
  const index: { agencies: HistoryRegistryEntry[] } =
    JSON.parse(readFileSync(indexPath, 'utf8'));
  const registryBySlug = new Map(index.agencies.map(a => [a.slug, a]));

  // 1. List all per-route change files: history/{slug}/{routeShortName}/{periodKey}.json
  // CIV-1315: every listing below is sorted and every read returns its parsed record, which is folded
  // into the maps in listed-key order after the parallel download. Route order, agency order and the
  // first-name fallback all follow insertion order, so a build now reads the same bytes whatever order
  // the downloads finish in.
  // CIV-7818: a release reads the files that haven't changed from one packed copy.
  const packed = process.env.ATLAS_HISTORY_PACK === '1' ? await packedHistoryArchive() : null;
  const archive = packed ?? storageArchive;
  const keys = (await archive.list('history/')).sort();
  console.log(`Found ${keys.length} files in atlas-archive/history/`);

  // 1b. List trip-duration files: trip-duration/{slug}/{routeKey}/{periodKey}.json
  const tripDurationRoutes = await readTripDurationRoutes(archive);

  const failures = newReadFailures();
  const { archiveRoutes, coverageBySlug, concurrency, periodExcludes } = await readArchiveChanges(keys, failures, archive);

  // 1c. v2 sidecars: history-v2/{slug}/{periodKey}.json (one per agency period, all routes).
  // Joined to the per-route change files by period key, never by label.
  const { sidecarRoutes, sidecarSupplementalPeriods, holidayDrops, repickedPeriods, holidayPeriods, sidecarRefDates } =
    await readV2Sidecars(v2, localArchive, concurrency, periodExcludes, failures, archive);
  // 1d. v2 route shapes: history-v2-shapes/{slug}/{periodKey}.json (written only by the v2 backfill with --shapes).
  // Flag-gated like the sidecars: unset, nothing is listed or read.
  const shapePeriods = await readV2Shapes(v2, localArchive, failures, archive);
  if (packed) {
    console.log(packed.summary());
    if (!dryRun && !verifyOnly) await packed.save();
  }
  const routeAliases: HistoryRouteAliases = v2 ? JSON.parse(readFileSync(resolve('config/history-route-aliases.json'), 'utf8')) : {};
  // #1289: keys whose archived values mixed separate lines (Metro St Louis's Missouri and Illinois
  // routes shared numbers) are kept in the archive but not published; the lines start fresh under
  // their own names (Ryan, 2026-11-02).
  const retiredRoutes = JSON.parse(readFileSync(resolve('config/history-retired-routes.json'), 'utf8')) as Record<string, string[]>;
  const buildReport = newBuildReport();
  buildReport.droppedHolidayPeriods = holidayDrops.sort((a, b) => a.slug.localeCompare(b.slug) || a.periodKey.localeCompare(b.periodKey));
  buildReport.repickedPeriods = repickedPeriods.sort((a, b) => a.slug.localeCompare(b.slug) || a.periodKey.localeCompare(b.periodKey));
  const buildYear = new Date().getFullYear();
  const buildYm = yearMonthOf(new Date());

  // 2. Merge BASE_HISTORY manual seeds into archiveRoutes
  mergeBaseHistory(archiveRoutes);

  // Sidecar-only agencies and routes still get an entry, then aliases fold old keys into the
  // canonical key before the one-per-year rule.
  if (v2) for (const [slug, routes] of Object.entries(sidecarRoutes)) {
    archiveRoutes[slug] ??= {};
    for (const key of Object.keys(routes)) archiveRoutes[slug][key] ??= [];
  }
  // CIV-4187: an agency whose setting says nowhere for History is left out (every agency says public today, hidden ones included).
  // CIV-6404: so is one not in the agency index, which is built from config (southportlandme, removed as a duplicate, kept publishing from its sidecar).
  for (const slug of Object.keys(archiveRoutes)) if (!historyKeepsAgency(slug, s => registryBySlug.has(s))) delete archiveRoutes[slug];
  // 3. Load current headways from the public Atlas artifact. This keeps the
  // history endpoint aligned with the current map after route redesigns or
  // refreshes, rather than trusting the archive diff baseline. Loaded before the
  // alias fold, which reads each artifact's direction-split merges (CIV-1275).
  const slugsWithData = Object.keys(archiveRoutes);
  console.log(`Loading latest headways for ${slugsWithData.length} agencies...`);

  const currentHeadways = await loadAllCurrentHeadways(slugsWithData, v2);

  // CIV-1275: a line the feed publishes as one route per direction is merged in processing (#1285);
  // its halves' old keys fold into the merged key from the artifact's record, with no config entry.
  if (v2) for (const slug of Object.keys(archiveRoutes)) {
    const merged = withGeneratedAliases(routeAliases[slug], aliasesFromDirectionSplits(artifactDirectionSplits[slug] ?? []));
    if (merged) routeAliases[slug] = merged;
  }
  // CIV-437: a key a feed reuses for different lines over time is re-filed per period, before any alias or identity split.
  const periodRemaps = JSON.parse(readFileSync(resolve('config/history-period-remaps.json'), 'utf8')) as HistoryPeriodRemaps;
  let remapped = 0;
  if (v2) for (const slug of Object.keys(periodRemaps)) {
    if (archiveRoutes[slug]) { const r = remapKeysByPeriod(archiveRoutes[slug], periodRemaps[slug], c => c.periodKey); archiveRoutes[slug] = r.routes; remapped += r.moved; }
    if (sidecarRoutes[slug]) sidecarRoutes[slug] = remapKeysByPeriod(sidecarRoutes[slug], periodRemaps[slug], e => e.periodKey).routes;
    if (tripDurationRoutes[slug]) tripDurationRoutes[slug] = remapKeysByPeriod(tripDurationRoutes[slug], periodRemaps[slug], e => e.periodKey).routes;
    // A key the remap created only in the sidecars (L Gold) needs its entry here too, or the build never lists it.
    if (archiveRoutes[slug] && sidecarRoutes[slug]) seedSidecarOnlyKeys(archiveRoutes[slug], sidecarRoutes[slug]);
  }
  if (remapped > 0) console.log(`Re-filed ${remapped} route snapshots by period.`);
  // #1431: trip time files under the halves' old keys fold into the merged key too, or the merged line has none.
  if (v2) for (const [slug, routes] of Object.entries(tripDurationRoutes)) {
    const folded = foldDirectionTripDurations(routes, routeAliases[slug]);
    for (const entries of Object.values(folded)) entries.sort((a, b) => getPeriodKeySortValue(a.periodKey) - getPeriodKeySortValue(b.periodKey));
    tripDurationRoutes[slug] = folded;
  }
  let aliasMerged = 0;
  if (v2) for (const slug of Object.keys(archiveRoutes)) {
    const slugAliases = routeAliases[slug];
    const a = mergeAliasedRoutes(archiveRoutes[slug], slugAliases, projectArchiveByDay, { periodKey: c => c.periodKey, combine: worseArchiveChange });
    archiveRoutes[slug] = a.routes;
    if (sidecarRoutes[slug]) sidecarRoutes[slug] = mergeAliasedRoutes(sidecarRoutes[slug], slugAliases, projectSidecarByDay, { periodKey: e => e.periodKey, combine: worseSidecarEntry }).routes;
    aliasMerged += a.merged;
  }
  if (aliasMerged > 0) console.log(`Merged ${aliasMerged} aliased route keys.`);
  const splitOrigin = applyRouteIdentitySplits(v2, buildYear, archiveRoutes, sidecarRoutes, currentHeadways, shapePeriods, routeAliases);

  const { historyData, shapeRouteYears, tripDurationUndated, hiddenFigureMisses } = buildHistoryData({
    v2, buildYear, buildYm, buildReport, archiveRoutes, registryBySlug, currentHeadways, routeAliases, retiredRoutes, holidayPeriods,
    sidecarRoutes, sidecarRefDates, sidecarSupplementalPeriods, splitOrigin, coverageBySlug, tripDurationRoutes,
    hiddenFigures: readHistoryHiddenFigures(),
  });
  for (const miss of hiddenFigureMisses) console.warn(`${process.env.GITHUB_ACTIONS ? '::warning title=History hidden figure::' : ''}${miss}`);

  if (v2) {
    // CIV-843: years about to be published whose routes lose their real line (no shape_id, or one not in
    // shapes.txt). Only agencies with shape files are checked; one without any has no lines to lose.
    // CIV-2051 (#1659): never the agency's latest published year. History draws that year on today's map lines and
    // reads no year shape for it (historyYearMap.ts yearShape), so its change-file points warned as "not drawn" while
    // they draw (Kingston 2026: 28 of 28 warned, all drawn).
    for (const slug of Object.keys(shapeRouteYears).sort()) {
      const periods = shapePeriods[slug];
      const published = historyData.find(entry => entry.slug === slug);
      const latestYear = published ? yearsAvailable(published).at(-1) : undefined;
      if (periods?.size) buildReport.shapeGaps.push(...shapeGaps(slug, periods, shapeRouteYears[slug].filter(ry => ry.year !== latestYear)));
    }
    // Build report: every dropped snapshot (slug, route, label, reason) and the year rules' effects.
    const reportPath = resolve('tmp/history-build-report.json');
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, JSON.stringify(buildReport, null, 2));
    console.log(`Build report: ${buildReport.drops.length} snapshots dropped, ${buildReport.superseded} same-year superseded, ${buildReport.yearDisagreements.length} year disagreements >25%, ${buildReport.mixedMethodRoutes.length} routes mixing old and v2 values, ${buildReport.limitedYears.length} route-years read limited (in ${new Set(buildReport.limitedYears.map(l => l.slug)).size} agencies) -> ${reportPath}`);
    for (const v of buildReport.visibility) {
      if (v.currentWithoutRecentSnapshot.length || v.oldKeysWithoutCurrentMatch.length || v.spikes.length) {
        console.log(`  visibility ${v.slug}: ${v.currentWithoutRecentSnapshot.length} current routes without a recent snapshot, ${v.oldKeysWithoutCurrentMatch.length} old keys without a current match, ${v.spikes.length} spikes`);
      }
    }
    for (const v of buildReport.visibility) for (const note of v.supplementalNotes) console.log(`  ${note}`);
    if (tripDurationUndated) console.log(`  left out ${tripDurationUndated} trip-duration periods with no in-service date`);
    for (const d of buildReport.droppedHolidayPeriods) console.log(`  dropped holiday period ${d.slug}/${d.periodKey} (refDate ${d.refDate}, ${d.routesAffected} routes): ${d.reason}`);
    for (const d of buildReport.repickedPeriods) console.log(`  re-picked ${d.slug}/${d.periodKey}: refDate ${d.from} -> ${d.to} (year ${d.fromYear} -> ${d.toYear}, ${d.routes} routes): ${d.reason}`);
    for (const d of buildReport.drops.slice(0, 50)) console.log(`  dropped ${d.slug}/${d.route} "${d.label}": ${d.reason}`);
    // Loud on purpose (CIV-843): a GitHub Actions annotation in CI, a warning line locally.
    for (const g of buildReport.shapeGaps) console.warn(`${process.env.GITHUB_ACTIONS ? '::warning title=History shape gap::' : ''}${formatShapeGap(g)}`);
    if (buildReport.shapeGaps.length) console.warn(`${buildReport.shapeGaps.length} History years would publish routes without their real line (see shapeGaps in ${reportPath}).`);
  }

  if (verifyOnly) {
    if (failures.count > 0) process.exitCode = 1;
    return;
  }

  // 4b. v2 shapes: the deduped per-agency files (a separate, lazily loaded file; history-config.json is untouched).
  if (v2) {
    for (const entry of historyData) {
      const periods = shapePeriods[entry.slug];
      if (!periods || periods.size === 0) continue;
      const { file, stats } = compileAgencyShapes(entry.slug, periods, shapeRouteYears[entry.slug] ?? []);
      const body = JSON.stringify(file);
      console.log(`  shapes ${entry.slug}: ${stats.withShape}/${stats.routeYears} route-years with a shape, ${stats.distinctShapes} stored lines, ${(body.length / 1024).toFixed(0)} KB`);
      if (dryRun) {
        const outPath = resolve(`tmp/history-v2-shapes/${entry.slug}.json`);
        mkdirSync(dirname(outPath), { recursive: true });
        writeFileSync(outPath, body);
      } else {
        await r2Put(`atlas/history-v2-shapes/${entry.slug}.json`, body);
      }
    }
  }

  // 5. Write history-config.json to public R2 bucket
  if (dryRun) {
    const outPath = resolve('tmp/history-config.dry-run.json');
    writeFileSync(outPath, JSON.stringify(historyData, null, 2));
    console.log(`Dry run — wrote ${historyData.length} agencies to ${outPath} instead of R2.`);
    return;
  }
  await r2Put('atlas/history-config.json', JSON.stringify(historyData));
  console.log(`Generated ${historyData.length} agencies → atlas/history-config.json (R2)`);
  // Keep the UI's small eligible-agency list in step with what was just published (commit it).
  const eligible = writeHistoryAgencyList(historyData, { realYearsOnly: v2 });
  console.log(`Wrote shared/data/history-agencies.json (${eligible} agencies); the site's build rereads it from the published file (CIV-5884)`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
