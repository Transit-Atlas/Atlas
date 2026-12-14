/**
 * One-off backfill: process the verified 2011 and 2015 NFTA feeds in
 * chronological order, write every bus and rail route to atlas-archive, and
 * archive the source zips.
 *
 * Does not touch the current atlas/nfta.json artifact.
 *
 * Run: npx tsx pipeline/backfill-nfta-history.ts
 */
import { readFileSync } from 'fs';
import { config } from 'dotenv';
import { resolve } from 'path';
config({ path: resolve('.env.local') });
import { weekdayHeadlines } from './historyHeadlinePick.js';
import { writeChangedSnapshots } from './historyBackfillSnapshot.js';
import { historyNoTripPeriods, type NoTripPeriodsByRoute } from './noTripPeriods.js';
import { processGtfsBuffer } from './process-core.js';
import { r2PutArchive } from './r2.js';
import { historyRouteKey } from './historyRouteKey.js';
import { join } from 'path';
import { GTFS_FILES_DIR } from './gtfsArchivePath.js';
import { assertKnownFlags } from './cliFlags.js';

const SLUG = 'nfta';
const FEEDS = [
  {
    path: join(GTFS_FILES_DIR, 'United States/New York/NFTA Metro Rail/2010-12-26_to_2011-06-25.zip'),
    periodKey: '20110625',
  },
  {
    path: join(GTFS_FILES_DIR, 'United States/New York/NFTA Metro Rail/2015-05-14_to_2015-06-20.zip'),
    periodKey: '20150620',
  },
];

// CIV-5600: the shared headline pick and snapshot write (as backfill-mdb-history.ts), keyed by historyRouteKey as before.
async function writeSnapshot(slug: string, geojson: string, periodKey: string, noTripPeriodsByRoute?: NoTripPeriodsByRoute) {
  const fc = JSON.parse(geojson) as { features: Array<{ properties: Record<string, unknown> }> };
  const noTrips = historyNoTripPeriods(fc.features, p => historyRouteKey(p), noTripPeriodsByRoute);
  const current = weekdayHeadlines(fc.features, p => historyRouteKey(p));
  const { changed } = await writeChangedSnapshots(slug, periodKey, current, (route, prevHeadway, processedAt, routeKey) => ({
    headway: route.headway,
    prevHeadway,
    tier: route.tier,
    routeLongName: route.routeLongName ?? null,
    headwayByPeriod: route.headwayByPeriod ?? null,
    noTripPeriods: noTrips[routeKey] ?? null,
    processedAt,
  }));
  return { changed, total: Object.keys(current).length };
}

async function main() {
  assertKnownFlags(process.argv.slice(2), {}); // CIV-3017: a mistyped flag must not turn into a real write
  if (!process.env.R2_ACCESS_KEY_ID) {
    throw new Error('Missing R2 credentials in .env.local');
  }

  for (const feed of FEEDS) {
    console.log(`\nProcessing ${feed.path}`);
    const buf = readFileSync(feed.path);
    const result = await processGtfsBuffer(buf, message => process.stdout.write(`  ${message}\n`), { slug: SLUG });
    console.log(`  Processed ${result.featureCount} features`);

    await r2PutArchive(`gtfs/archive/${SLUG}/${feed.periodKey}.zip`, buf, 'application/zip');
    console.log(`  Archived → gtfs/archive/${SLUG}/${feed.periodKey}.zip`);

    const { changed, total } = await writeSnapshot(SLUG, result.geojson, feed.periodKey, result.noTripPeriodsByRoute);
    console.log(`  History: ${changed.length}/${total} routes changed (${changed.slice(0, 8).join(', ')}${changed.length > 8 ? '…' : ''})`);
  }

  console.log('\nDone. Run npm run build-history next.');
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
