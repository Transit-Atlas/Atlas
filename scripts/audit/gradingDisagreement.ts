/**
 * CIV-5853 (sub-item 4): where the sustained grading and a single-value grading disagree.
 *
 * Read-only report. For each route, direction, service day and time period it compares, over the same
 * period departures:
 * - sustained tier: `determineTier` (shared/tierDeterminer.ts), called with the pipeline's default
 *   criteria (DEFAULT_CRITERIA), as the audits in auditFeeds.ts call it;
 * - single tier: `headwayGradeOn` (shared/rules/frequency.ts) on the period's median gap, with no
 *   grade past the scale reading as "infrequent".
 * Both functions are imported unchanged; this script only feeds them the same gaps two ways.
 *
 * Data is local GTFS only (no network, no R2): zips under GTFS_FILES_DIR, following the sibling
 * frequency audits (audit-frequency-bias.ts via auditFeeds.ts). The committed route-reading fixtures
 * store aggregated period headways, not gap lists, so they cannot feed `determineTier` honestly;
 * the local feed archive is the smallest source that can. Rows need at least two departures in the
 * period to be compared.
 *
 * Usage:
 *   npx tsx scripts/audit/gradingDisagreement.ts [--dir=<gtfs-dir>] [--limit=<feeds>] [--out=<json>] [--max-examples=<n>]
 *   GTFS_DIR=<gtfs-dir> npx tsx scripts/audit/gradingDisagreement.ts --limit=1 --out=/tmp/grading-disagreement.json
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { computeRawDepartures } from '../../pipeline/transit-phase1';
import { GTFS_FILES_DIR } from '../../pipeline/gtfsArchivePath';
import { DEFAULT_CRITERIA } from '../../pipeline/defaults';
import { determineTier } from '../../shared/tierDeterminer';
import { headwayGradeOn, TIER_MAXES, TIER_RANK } from '../../shared/rules/frequency';
import { TIME_PERIODS, type PeriodKey } from '../../shared/rules/periods';
import { median } from '../../shared/segmentStats';
import { gtfsZips, readGtfsZipWithAgency } from './auditFeeds';

/** One route-direction-day-period's departures (minutes from midnight), as fed to both gradings. */
export interface GradingRow {
  agency: string;
  routeId: string;
  routeLabel: string;
  directionId: string;
  day: string;
  period: PeriodKey;
  departureTimes: readonly number[];
}

/** The two gradings of one row, plus the gap facts behind them. */
export interface ComparedRow extends GradingRow {
  sustainedTier: string;
  singleTier: string;
  medianHeadway: number;
  gapCount: number;
  maxGap: number;
  agree: boolean;
}

/** Disagreements sharing one (sustained tier, single tier, period). */
export interface DisagreementBucket {
  sustainedTier: string;
  singleTier: string;
  period: PeriodKey;
  count: number;
}

export interface GradingDisagreementReport {
  totalCompared: number;
  agreeCount: number;
  disagreeCount: number;
  /** Disagree groups only, largest first (then period order, then tier order). */
  buckets: DisagreementBucket[];
  /** Disagreeing rows, sorted by agency, route label, day, period, direction; capped at `maxExamples`. */
  examples: ComparedRow[];
}

const gapsOf = (times: readonly number[]): number[] => {
  const sorted = [...new Set(times)].sort((a, b) => a - b);
  return sorted.slice(1).map((time, i) => time - sorted[i]);
};

/** The sustained tier: `determineTier` on the gaps, with the pipeline's default criteria. */
export function sustainedTierForTimes(times: readonly number[]): string {
  const sorted = [...new Set(times)].sort((a, b) => a - b);
  return determineTier(
    gapsOf(sorted),
    sorted.length,
    sorted[sorted.length - 1] - sorted[0],
    TIER_MAXES,
    DEFAULT_CRITERIA.graceMinutes,
    DEFAULT_CRITERIA.maxGraceViolations,
    DEFAULT_CRITERIA.gracePercent,
    DEFAULT_CRITERIA.violationPercent,
    DEFAULT_CRITERIA.violationPercentByTier,
  );
}

/** The single-value tier: `headwayGradeOn` on the median gap; past the scale reads "infrequent". */
export function singleTierForTimes(times: readonly number[]): string {
  const medianGap = median(gapsOf(times));
  if (medianGap == null) return 'infrequent';
  const grade = headwayGradeOn(medianGap, TIER_MAXES);
  return grade == null ? 'infrequent' : String(grade);
}

const periodOrder = (period: PeriodKey): number => TIME_PERIODS.findIndex(p => p.key === period);
const tierOrder = (tier: string): number => TIER_RANK[tier] ?? Number.POSITIVE_INFINITY;

/** Compare every row with at least two departures; rows with fewer are not counted as compared. */
export function buildDisagreementReport(rows: readonly GradingRow[], maxExamples = 25): GradingDisagreementReport {
  const compared: ComparedRow[] = [];
  for (const row of rows) {
    const times = [...new Set(row.departureTimes)].sort((a, b) => a - b);
    if (times.length < 2) continue;
    const gaps = gapsOf(times);
    const sustainedTier = sustainedTierForTimes(times);
    const singleTier = singleTierForTimes(times);
    compared.push({
      ...row,
      sustainedTier,
      singleTier,
      medianHeadway: median(gaps) ?? 0,
      gapCount: gaps.length,
      maxGap: Math.max(...gaps),
      agree: sustainedTier === singleTier,
    });
  }

  const disagreeing = compared.filter(row => !row.agree);
  const bucketCounts = new Map<string, DisagreementBucket>();
  for (const row of disagreeing) {
    const key = `${row.sustainedTier}|${row.singleTier}|${row.period}`;
    const bucket = bucketCounts.get(key);
    if (bucket) bucket.count++;
    else bucketCounts.set(key, { sustainedTier: row.sustainedTier, singleTier: row.singleTier, period: row.period, count: 1 });
  }
  const buckets = [...bucketCounts.values()].sort((a, b) =>
    b.count - a.count
    || periodOrder(a.period) - periodOrder(b.period)
    || tierOrder(a.sustainedTier) - tierOrder(b.sustainedTier)
    || tierOrder(a.singleTier) - tierOrder(b.singleTier));

  const examples = [...disagreeing]
    .sort((a, b) =>
      a.agency.localeCompare(b.agency)
      || a.routeLabel.localeCompare(b.routeLabel, undefined, { numeric: true, sensitivity: 'base' })
      || a.day.localeCompare(b.day)
      || periodOrder(a.period) - periodOrder(b.period)
      || a.directionId.localeCompare(b.directionId))
    .slice(0, Math.max(0, maxExamples));

  return {
    totalCompared: compared.length,
    agreeCount: compared.length - disagreeing.length,
    disagreeCount: disagreeing.length,
    buckets,
    examples,
  };
}

/** The report as plain text: headline counts, disagree buckets, then example routes. */
export function formatReport(report: GradingDisagreementReport): string {
  const lines = [
    'Grading disagreement report (CIV-5853): sustained determineTier vs single-value headwayGradeOn (median gap)',
    `Total compared: ${report.totalCompared}`,
    `Agree: ${report.agreeCount}`,
    `Disagree: ${report.disagreeCount}`,
    '',
    'Disagreements by (sustained tier, single tier, period):',
  ];
  if (report.buckets.length === 0) lines.push('  (none)');
  for (const bucket of report.buckets) {
    lines.push(`  sustained=${bucket.sustainedTier} single=${bucket.singleTier} period=${bucket.period} count=${bucket.count}`);
  }
  lines.push('', `Example disagreeing routes (showing ${report.examples.length} of ${report.disagreeCount}):`);
  if (report.examples.length === 0) lines.push('  (none)');
  for (const row of report.examples) {
    lines.push(
      `  ${row.agency} route ${row.routeLabel} dir ${row.directionId} ${row.day} ${row.period}:`
      + ` sustained=${row.sustainedTier} single=${row.singleTier} median=${row.medianHeadway}m gaps=${row.gapCount} max=${row.maxGap}m`,
    );
  }
  return lines.join('\n');
}

export interface LoadedRows {
  rows: GradingRow[];
  feedsRead: number;
  feedsSkipped: number;
}

/** Period rows from local GTFS zips: every route-direction-day's departures inside each period window. */
export async function loadRowsFromGtfsDir(dir: string, limit: number): Promise<LoadedRows> {
  const archives = gtfsZips(dir).slice(0, Number.isFinite(limit) ? limit : undefined);
  const rows: GradingRow[] = [];
  const seen = new Set<string>();
  let feedsRead = 0;
  let feedsSkipped = 0;

  for (const archive of archives) {
    const feed = await readGtfsZipWithAgency(archive);
    if (!feed) {
      feedsSkipped++;
      continue;
    }
    let rawRows;
    try {
      rawRows = computeRawDepartures(feed.data);
    } catch {
      feedsSkipped++;
      continue;
    }
    feedsRead++;
    const labelByRouteId = new Map((feed.data.routes || []).map(route => [
      route.route_id,
      route.route_short_name || route.route_long_name || route.route_id,
    ]));
    for (const raw of rawRows) {
      for (const period of TIME_PERIODS) {
        const start = period.startHour * 60;
        const end = period.endHour * 60;
        const times = raw.departureTimes.filter(time => time >= start && time < end);
        if (times.length < 2) continue;
        // The same service read through two shapes is one compared row, not two.
        const key = [feed.agency, raw.route, raw.dir, raw.day, period.key, times.join(',')].join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({
          agency: feed.agency,
          routeId: raw.route,
          routeLabel: labelByRouteId.get(raw.route) ?? raw.route,
          directionId: raw.dir,
          day: raw.day,
          period: period.key,
          departureTimes: times,
        });
      }
    }
  }
  return { rows, feedsRead, feedsSkipped };
}

async function main(): Promise<void> {
  const dirArg = process.argv.find(arg => arg.startsWith('--dir='));
  const limitArg = process.argv.find(arg => arg.startsWith('--limit='));
  const outArg = process.argv.find(arg => arg.startsWith('--out='));
  const examplesArg = process.argv.find(arg => arg.startsWith('--max-examples='));
  const dir = dirArg ? resolve(dirArg.slice('--dir='.length)) : resolve(process.env.GTFS_DIR ?? GTFS_FILES_DIR);
  const limit = limitArg ? Number(limitArg.slice('--limit='.length)) : Infinity;
  const maxExamples = examplesArg ? Number(examplesArg.slice('--max-examples='.length)) : 25;

  let archivesExpected = 0;
  try {
    archivesExpected = gtfsZips(dir).length;
  } catch {
    archivesExpected = 0;
  }
  if (archivesExpected === 0) {
    console.error(`No GTFS zips found under ${dir}. Point --dir (or GTFS_DIR) at a local feed archive; this audit never downloads.`);
    process.exitCode = 2;
    return;
  }

  const { rows, feedsRead, feedsSkipped } = await loadRowsFromGtfsDir(dir, limit);
  const report = buildDisagreementReport(rows, maxExamples);
  console.log(formatReport(report));
  console.log(`Feeds read: ${feedsRead}, skipped: ${feedsSkipped} (of ${Math.min(archivesExpected, Number.isFinite(limit) ? limit : archivesExpected)} attempted)`);

  const outPath = outArg ? resolve(outArg.slice('--out='.length)) : null;
  if (outPath) {
    writeFileSync(outPath, JSON.stringify({ dir, feedsRead, feedsSkipped, ...report }, null, 2));
    console.log(`Wrote ${outPath}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
}
