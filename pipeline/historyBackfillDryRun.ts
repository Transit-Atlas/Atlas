/**
 * CIV-5023: the MBTA and NORTA History dry-run backfills' shared steps, moved here unchanged from both scripts: the
 * start/end year arguments, the per-year download, process and snapshot loop, and the report under tmp/history-dry-run/.
 * Dry run only: nothing here writes to R2.
 */
import { mkdir, writeFile } from 'fs/promises';
import { dirname, resolve } from 'path';
import JSZip from 'jszip';
import { processGtfsBuffer } from './process-core.js';
import { snapshotRoutes } from './historyBackfillSnapshot.js';

/** One archived feed picked for a year; `fallbackPeriodKey` names its snapshots when feed_info has no end date or version. */
export interface DryRunFeed { year: number; url: string; fallbackPeriodKey: string }

export interface FeedReport {
  year: number;
  url: string;
  feedEndDate: string | null;
  feedVersion: string | null;
  features: number;
  routeFeatures: number;
  quality: string;
  qualityScore: number;
  qualityReasons: string[];
  snapshots: number;
}

export interface DryRunResult {
  skipped: Array<{ year: number; error: string }>;
  coverageYears: Set<number>;
  reports: FeedReport[];
  allSnapshots: Array<{ key: string; body: string }>;
}

/** The feed_info.txt end date and version, read from its first row (quotes stripped); not feedPeek's calendar-aware peekFeedInfo. */
export async function readFeedInfoLine(buf: Buffer): Promise<{ feedExpiry: string | null; feedVersion: string | null }> {
  const zip = await JSZip.loadAsync(buf);
  const entry = zip.file('feed_info.txt') ?? zip.file(Object.keys(zip.files).find(name => name.endsWith('/feed_info.txt') && !zip.files[name].dir) ?? '');
  if (!entry) return { feedExpiry: null, feedVersion: null };
  const lines = (await entry.async('text')).trim().split(/\r?\n/);
  if (lines.length < 2) return { feedExpiry: null, feedVersion: null };
  const clean = (value: string) => value.trim().replace(/^"|"$/g, '');
  const headers = lines[0].split(',').map(clean);
  const values = lines[1].split(',').map(clean);
  const get = (name: string) => {
    const index = headers.indexOf(name);
    return index >= 0 ? values[index] || null : null;
  };
  return { feedExpiry: get('feed_end_date'), feedVersion: get('feed_version') };
}

/** [start-year] [end-year] from the command line: the end defaults to this year, the start to ten years before it. */
export function parseYearArgs(args: string[], usage: string): { startYear: number; endYear: number } {
  const [startArg, endArg] = args;
  const endYear = endArg ? Number(endArg) : new Date().getFullYear();
  const startYear = startArg ? Number(startArg) : endYear - 10;
  if (!Number.isInteger(startYear) || !Number.isInteger(endYear) || startYear > endYear) {
    throw new Error(usage);
  }
  return { startYear, endYear };
}

interface LoopDeps { fetch: typeof fetch; processGtfsBuffer: typeof processGtfsBuffer; log: (message: string) => void; now: () => string }
const defaultDeps: LoopDeps = { fetch: (...a) => fetch(...a), processGtfsBuffer, log: message => console.log(message), now: () => new Date().toISOString() };

/**
 * Each year's feed in turn: download, process, and snapshot the routes whose Weekday headline changed from the previous
 * year's. A feed that fails is skipped with its error. The year counted as covered is the archive's pick, not the
 * feed's end date (which can cross into the next calendar year and undercount the source's coverage).
 */
export async function runYearlyDryRun(slug: string, feeds: DryRunFeed[], deps: Partial<LoopDeps> = {}): Promise<DryRunResult> {
  const d = { ...defaultDeps, ...deps };
  const skipped: Array<{ year: number; error: string }> = [];
  const coverageYears = new Set<number>();
  const reports: FeedReport[] = [];
  const allSnapshots: Array<{ key: string; body: string }> = [];
  let previous: Record<string, { headway: number }> = {};

  for (const feed of feeds) {
    const year = feed.year;
    d.log(`\nDownloading ${year}: ${feed.url}`);
    try {
      const response = await d.fetch(feed.url);
      if (!response.ok) throw new Error(`download failed: ${response.status}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      const info = await readFeedInfoLine(buffer);
      const result = await d.processGtfsBuffer(buffer, message => process.stdout.write(`  ${message}\n`), { slug });
      const periodKey = info.feedExpiry ?? info.feedVersion ?? feed.fallbackPeriodKey;
      coverageYears.add(year);
      const { current, snapshots } = snapshotRoutes(slug, result.geojson, previous, periodKey, result.noTripPeriodsByRoute);
      const routeFeatures = (JSON.parse(result.geojson) as { features: Array<{ geometry?: { type?: string }; properties?: Record<string, unknown> }> }).features
        .filter(feature => feature.geometry?.type === 'LineString' && feature.properties?.routeShortName != null).length;
      previous = Object.fromEntries(Object.entries(current).map(([route, value]) => [route, { headway: value.headway }]));
      allSnapshots.push(...snapshots.map(snapshot => ({
        key: snapshot.key,
        body: JSON.stringify({ headway: snapshot.headway, prevHeadway: snapshot.prevHeadway, tier: snapshot.tier, routeLongName: snapshot.routeLongName, headwayByPeriod: snapshot.headwayByPeriod, noTripPeriods: snapshot.noTripPeriods, processedAt: d.now() }),
      })));
      reports.push({ year, url: feed.url, feedEndDate: info.feedExpiry, feedVersion: info.feedVersion, features: result.featureCount, routeFeatures, quality: result.feedQuality.status, qualityScore: result.feedQuality.score, qualityReasons: result.feedQuality.reasons, snapshots: snapshots.length });
      d.log(`  Processed ${result.featureCount} features (${routeFeatures} route features, ${result.feedQuality.status}); ${snapshots.length} route changes.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      skipped.push({ year, error: message });
      d.log(`  [skip] ${message}`);
    }
  }
  return { skipped, coverageYears, reports, allSnapshots };
}

/** The dry run's report at tmp/history-dry-run/{slug}-official-archive.json; `head` holds the script's own fields, in order. */
export async function writeDryRunReport(slug: string, head: Record<string, unknown>, run: DryRunResult): Promise<void> {
  const { skipped, coverageYears, reports, allSnapshots } = run;
  const reportPath = resolve(`tmp/history-dry-run/${slug}-official-archive.json`);
  await mkdir(dirname(reportPath), { recursive: true });
  const sortedCoverageYears = [...coverageYears].sort();
  await writeFile(reportPath, JSON.stringify({ generatedAt: new Date().toISOString(), slug, ...head, coverageYears: sortedCoverageYears, coverageMetadata: { coverageYears: sortedCoverageYears, materializeAllPeriods: true }, reports, skipped, snapshots: allSnapshots }, null, 2));
  console.log(`\nReport → ${reportPath} (${reports.length} feeds, ${allSnapshots.length} snapshots, ${skipped.length} skipped)`);
}
