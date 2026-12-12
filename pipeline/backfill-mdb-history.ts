/**
 * Automated historical GTFS backfill via the Mobility Database API.
 *
 * For a given agency slug + MDB source ID, fetches all historical datasets,
 * picks one per year (closest to Sep 1 = full service), downloads each,
 * and writes history snapshots to atlas-archive.
 *
 * Requires MDB_REFRESH_TOKEN in .env.local.
 *
 * Run: npx tsx pipeline/backfill-mdb-history.ts <slug> <mdb-source-id> [start-year]
 * Example: npx tsx pipeline/backfill-mdb-history.ts burlington mdb-724 2016
 */
import { mkdir, writeFile } from 'fs/promises';
import { dirname, resolve } from 'path';
import { config } from 'dotenv';
config({ path: resolve('.env.local') });
import JSZip from 'jszip';
import { weekdayHeadlines } from './historyHeadlinePick.js';
import { writeChangedSnapshots } from './historyBackfillSnapshot.js';
import { historyNoTripPeriods, type NoTripPeriodsByRoute } from './noTripPeriods.js';
import { processGtfsBuffer } from './process-core.js';
import { backfillRouteKey } from './historyRouteKey.js';
import { r2PutArchive } from './r2.js';
import { writeHistoryCoverage } from './historyCoverage.js';
import { assertKnownFlags } from './cliFlags.js';

const MDB_API = 'https://api.mobilitydatabase.org/v1';

async function getAccessToken(): Promise<string> {
  const refreshToken = process.env.MDB_REFRESH_TOKEN;
  if (!refreshToken) throw new Error('Missing MDB_REFRESH_TOKEN in .env.local');
  const res = await fetch(`${MDB_API}/tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  if (!res.ok) throw new Error(`MDB token exchange failed: ${res.status} ${await res.text()}`);
  const { access_token } = await res.json() as { access_token: string };
  return access_token;
}

interface MdbDataset {
  id: string;
  downloaded_at: string;
  hosted_url: string;
  feed_start_date?: string;
  feed_end_date?: string;
}

async function fetchAllDatasets(feedId: string, token: string): Promise<MdbDataset[]> {
  const all: MdbDataset[] = [];
  let offset = 0;
  const limit = 100;
  while (true) {
    const res = await fetch(`${MDB_API}/gtfs_feeds/${feedId}/datasets?limit=${limit}&offset=${offset}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(`MDB datasets fetch failed: ${res.status} ${await res.text()}`);
    const page = await res.json() as MdbDataset[];
    if (!Array.isArray(page) || page.length === 0) break;
    all.push(...page);
    if (page.length < limit) break;
    offset += limit;
  }
  return all;
}

// Pick the dataset closest to Sep 1 for each year
function pickOnePerYear(datasets: MdbDataset[], startYear: number): MdbDataset[] {
  const byYear = new Map<number, MdbDataset[]>();
  for (const d of datasets) {
    const year = new Date(d.downloaded_at).getFullYear();
    if (year < startYear) continue;
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year)!.push(d);
  }
  const currentYear = new Date().getFullYear();
  const picks: MdbDataset[] = [];
  for (const [year, group] of [...byYear.entries()].sort(([a], [b]) => a - b)) {
    if (year > currentYear) continue;
    const target = new Date(`${year}-09-01`).getTime();
    group.sort((a, b) => Math.abs(new Date(a.downloaded_at).getTime() - target) - Math.abs(new Date(b.downloaded_at).getTime() - target));
    picks.push(group[0]);
  }
  return picks;
}

async function peekFeedInfo(buf: Buffer): Promise<{ feedExpiry: string | null; feedVersion: string | null }> {
  try {
    const zip = await JSZip.loadAsync(buf);
    const entry = zip.file('feed_info.txt') ??
      zip.file(Object.keys(zip.files).find(f => f.endsWith('/feed_info.txt') && !zip.files[f].dir) ?? '');
    if (!entry) return { feedExpiry: null, feedVersion: null };
    const text = await entry.async('text');
    const lines = text.trim().split(/\r?\n/);
    if (lines.length < 2) return { feedExpiry: null, feedVersion: null };
    const headers = lines[0].split(',').map((h: string) => h.trim());
    const values = lines[1].split(',').map((v: string) => v.trim());
    const get = (col: string) => { const i = headers.indexOf(col); return i >= 0 ? (values[i] || null) : null; };
    return { feedExpiry: get('feed_end_date'), feedVersion: get('feed_version') };
  } catch {
    return { feedExpiry: null, feedVersion: null };
  }
}

interface SnapshotWriteOptions {
  dryRun?: boolean;
  previous?: Record<string, { headway: number }>;
  /** CIV-471: the processed feed's routes with no weekday trip in a period. */
  noTripPeriodsByRoute?: NoTripPeriodsByRoute;
}

async function writeSnapshot(slug: string, geojson: string, periodKey: string, options: SnapshotWriteOptions = {}) {
  const fc = JSON.parse(geojson) as { features: Array<{ properties: Record<string, unknown> }> };
  const noTrips = historyNoTripPeriods(fc.features, backfillRouteKey, options.noTripPeriodsByRoute);
  const current = weekdayHeadlines(fc.features, p => backfillRouteKey(p));
  const { changed, latest, snapshots } = await writeChangedSnapshots(slug, periodKey, current, (route, prevHeadway, processedAt, routeShortName) => ({
    headway: route.headway, prevHeadway, tier: route.tier,
    routeLongName: route.routeLongName ?? null,
    headwayByPeriod: route.headwayByPeriod ?? null,
    noTripPeriods: noTrips[routeShortName] ?? null,
    processedAt,
  }), { dryRun: options.dryRun, previous: options.previous });
  return { changed, total: Object.keys(current).length, latest, snapshots };
}

async function main() {
  assertKnownFlags(process.argv.slice(2), { '--dry-run': 'flag' }); // CIV-3017: a mistyped flag must not turn into a real write
  const [slug, feedId, startYearArg] = process.argv.slice(2);
  const dryRun = process.argv.includes('--dry-run');
  if (!slug || !feedId) {
    console.error('Usage: npx tsx pipeline/backfill-mdb-history.ts <slug> <mdb-source-id> [start-year] [--dry-run]');
    console.error('Example: npx tsx pipeline/backfill-mdb-history.ts burlington mdb-724 2016');
    process.exit(1);
  }
  if (!dryRun && !process.env.R2_ACCESS_KEY_ID) {
    console.error('Missing R2 credentials in .env.local');
    process.exit(1);
  }

  if (dryRun) console.log('Dry run: processing locally without writing archives or snapshots to R2.');

  const startYear = startYearArg ? parseInt(startYearArg) : new Date().getFullYear() - 10;

  console.log(`Fetching MDB access token...`);
  const token = await getAccessToken();

  console.log(`Fetching all datasets for ${feedId}...`);
  const all = await fetchAllDatasets(feedId, token);
  console.log(`  Found ${all.length} total datasets`);

  const picks = pickOnePerYear(all, startYear);
  console.log(`  Selected ${picks.length} datasets (one per year from ${startYear}):`);
  picks.forEach(d => console.log(`    ${d.downloaded_at.slice(0, 10)} → ${d.hosted_url.split('/').pop()}`));

  const skipped: string[] = [];
  const coverageYears = new Set<number>();
  let dryRunPrevious: Record<string, { headway: number }> = {};
  const dryRunSnapshots: Array<{ key: string; body: string }> = [];
  for (const dataset of picks) {
    const dateStr = dataset.downloaded_at.slice(0, 10);
    console.log(`\nDownloading ${dateStr}...`);
    try {
      const res = await fetch(dataset.hosted_url);
      if (!res.ok) throw new Error(`Download failed: ${res.status} for ${dataset.hosted_url}`);
      const buf = Buffer.from(await res.arrayBuffer());
      console.log(`  Downloaded ${(buf.length / 1024 / 1024).toFixed(1)} MB`);

      const { feedExpiry, feedVersion } = await peekFeedInfo(buf);
      const periodKey = feedExpiry ?? feedVersion ?? dateStr.replace(/-/g, '');
      // Coverage is based on the selected source year, not feed_end_date:
      // agencies often publish a fall feed that ends in the following year.
      coverageYears.add(new Date(dataset.downloaded_at).getFullYear());
      console.log(`  periodKey: ${periodKey}`);

      const result = await processGtfsBuffer(buf, msg => process.stdout.write(`  ${msg}\n`), { slug });
      console.log(`  Processed ${result.featureCount} features`);

      const archiveKey = feedExpiry ?? feedVersion;
      if (archiveKey && !dryRun) {
        await r2PutArchive(`gtfs/archive/${slug}/${archiveKey}.zip`, buf, 'application/zip');
        console.log(`  Archived → gtfs/archive/${slug}/${archiveKey}.zip`);
      } else if (archiveKey && dryRun) {
        console.log(`  [dry-run] Would archive → gtfs/archive/${slug}/${archiveKey}.zip`);
      } else {
        console.log(`  [warn] No feed_end_date — zip not archived`);
      }

      const { changed, total, latest, snapshots } = await writeSnapshot(slug, result.geojson, periodKey, {
        dryRun,
        previous: dryRunPrevious,
        noTripPeriodsByRoute: result.noTripPeriodsByRoute,
      });
      if (dryRun) dryRunPrevious = latest;
      if (dryRun) dryRunSnapshots.push(...snapshots);
      console.log(`  History: ${changed.length}/${total} routes changed (${changed.slice(0, 6).join(', ')}${changed.length > 6 ? '…' : ''})`);
    } catch (err) {
      console.log(`  [skip] ${dateStr} failed: ${err instanceof Error ? err.message : err}`);
      skipped.push(dateStr);
    }
  }

  if (skipped.length) {
    console.log(`\nSkipped ${skipped.length} dataset(s) due to errors: ${skipped.join(', ')}`);
  }

  if (dryRun) {
    const reportPath = resolve(`tmp/history-dry-run/${slug}.json`);
    await mkdir(dirname(reportPath), { recursive: true });
    await writeFile(reportPath, JSON.stringify({
      generatedAt: new Date().toISOString(),
      slug,
      feedId,
      startYear,
      selectedDatasets: picks.map(d => ({ id: d.id, downloadedAt: d.downloaded_at, hostedUrl: d.hosted_url })),
      coverageYears: [...coverageYears].sort(),
      coverageMetadata: { coverageYears: [...coverageYears].sort(), materializeAllPeriods: true },
      skipped,
      snapshots: dryRunSnapshots,
    }, null, 2));
    console.log(`Dry-run report → ${reportPath} (${dryRunSnapshots.length} snapshots)`);
  }

  await writeHistoryCoverage(slug, coverageYears, { dryRun });

  console.log('\nDone. Run: npm run build-history');
}

main().catch(err => { console.error(err); process.exit(1); });
