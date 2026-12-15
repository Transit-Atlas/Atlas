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
 * By hand, data is local GTFS only (no network, no R2): zips under GTFS_FILES_DIR, following the sibling
 * frequency audits (audit-frequency-bias.ts via auditFeeds.ts). The committed route-reading fixtures
 * store aggregated period headways, not gap lists, so they cannot feed `determineTier` honestly;
 * the local feed archive is the smallest source that can. Rows need at least two departures in the
 * period to be compared.
 *
 * Weekly (feed-accuracy-weekly.yml): `--from-archive [--minutes=<n>] --out=<json>` reads each public agency's current feed
 * from the raw feed archive instead (read-only R2) and writes counts only; weekly-feed-accuracy.ts adds its section.
 *
 * Usage:
 *   npx tsx scripts/audit/gradingDisagreement.ts [--dir=<gtfs-dir>] [--limit=<feeds>] [--out=<json>] [--max-examples=<n>]
 *   GTFS_DIR=<gtfs-dir> npx tsx scripts/audit/gradingDisagreement.ts --limit=1 --out=/tmp/grading-disagreement.json
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { computeRawDepartures } from '../../pipeline/transit-phase1';
import { GTFS_FILES_DIR } from '../../pipeline/gtfsArchivePath';
import { DEFAULT_CRITERIA } from '../../pipeline/defaults';
import { determineTier } from '../../shared/tierDeterminer';
import { headwayGradeOn, nearMissGrace, TIER_MAXES, TIER_RANK } from '../../shared/rules/frequency';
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
  /** Why the two disagree (absent when they agree); see DISAGREEMENT_CAUSES. */
  cause?: DisagreementCause;
}

/**
 * CIV-5853: why a sustained and a single-value grade disagree. On purpose: a named rule of the sustained grading reads
 * the period differently from its median gap, by design. Accidental: no named rule explains it.
 */
export const DISAGREEMENT_CAUSES = {
  longGap: { onPurpose: true, label: 'a gap past the near-miss band (a grade never reads better than a gap the period runs)' },
  nearMissCap: { onPurpose: true, label: 'more near misses than the allowance' },
  spanCoverage: { onPurpose: true, label: 'too few trips to cover the period at that tier' },
  nearMissGrace: { onPurpose: true, label: 'near-miss grace lets a short period hold the tighter tier' },
  unexplained: { onPurpose: false, label: 'no named rule explains it' },
} as const;
export type DisagreementCause = keyof typeof DISAGREEMENT_CAUSES;

/** Disagreements sharing one (sustained tier, single tier, period). */
export interface DisagreementBucket {
  sustainedTier: string;
  singleTier: string;
  period: PeriodKey;
  count: number;
}

export interface GradingDisagreementReport {
  /** Disagreements per cause (DISAGREEMENT_CAUSES), and how many of them are on purpose. */
  causes: Record<DisagreementCause, number>;
  onPurposeCount: number;
  accidentalCount: number;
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

/** Past the scale either way: the sustained grade says 'span', the single grade 'infrequent'. */
const pastScale = (tier: string): boolean => tier === 'span' || tier === 'infrequent';
const tierMax = (tier: string): number => (pastScale(tier) ? Number.POSITIVE_INFINITY : Number(tier));

/** One tier's sustained test on these gaps (determineTier with only that tier), with the default criteria. */
const passesAt = (gaps: number[], tripCount: number, span: number, tier: number): boolean => determineTier(
  gaps, tripCount, span, [tier], DEFAULT_CRITERIA.graceMinutes, DEFAULT_CRITERIA.maxGraceViolations,
  DEFAULT_CRITERIA.gracePercent, DEFAULT_CRITERIA.violationPercent, DEFAULT_CRITERIA.violationPercentByTier,
) === String(tier);

/** Which named rule makes the two grades of these departures differ (CIV-5853). */
export function disagreementCause(times: readonly number[], sustainedTier: string, singleTier: string): DisagreementCause {
  const sorted = [...new Set(times)].sort((a, b) => a - b);
  const gaps = gapsOf(sorted);
  const span = sorted[sorted.length - 1] - sorted[0];
  const sustained = tierMax(sustainedTier), single = tierMax(singleTier);
  if (sustained > single) {
    // The sustained grade fails the median's tier: the trip count, one gap past the band, or too many near misses.
    if (!passesAt(gaps, sorted.length, span, single) && passesAt(gaps, Number.POSITIVE_INFINITY, span, single)) return 'spanCoverage';
    if (gaps.some(g => g > single + nearMissGrace(single))) return 'longGap';
    return 'nearMissCap';
  }
  // The sustained grade holds a tighter tier than the median: only near misses within the grace can do that.
  if (gaps.every(g => g <= sustained + nearMissGrace(sustained))) return 'nearMissGrace';
  return 'unexplained';
}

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
      // Both past the scale is agreement, whatever each calls it.
      agree: sustainedTier === singleTier || (pastScale(sustainedTier) && pastScale(singleTier)),
    });
    const last = compared[compared.length - 1];
    if (!last.agree) last.cause = disagreementCause(times, sustainedTier, singleTier);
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

  const causes = Object.fromEntries(Object.keys(DISAGREEMENT_CAUSES).map(c => [c, 0])) as Record<DisagreementCause, number>;
  for (const row of disagreeing) causes[row.cause!]++;
  const onPurposeCount = disagreeing.filter(row => DISAGREEMENT_CAUSES[row.cause!].onPurpose).length;

  return {
    causes,
    onPurposeCount,
    accidentalCount: disagreeing.length - onPurposeCount,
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
    `Disagree: ${report.disagreeCount} (on purpose ${report.onPurposeCount}, accidental ${report.accidentalCount})`,
    ...Object.entries(report.causes).map(([cause, n]) => `  ${DISAGREEMENT_CAUSES[cause as DisagreementCause].label}: ${n}`),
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

/** One zip's period rows, added to `rows` (a row already seen is skipped); false when the zip can't be read. */
async function addRowsOfZip(archive: string, rows: GradingRow[], seen: Set<string>): Promise<boolean> {
  const feed = await readGtfsZipWithAgency(archive);
  if (!feed) return false;
  let rawRows;
  try {
    rawRows = computeRawDepartures(feed.data);
  } catch {
    return false;
  }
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
  return true;
}

/** Period rows from local GTFS zips: every route-direction-day's departures inside each period window. */
export async function loadRowsFromGtfsDir(dir: string, limit: number): Promise<LoadedRows> {
  const archives = gtfsZips(dir).slice(0, Number.isFinite(limit) ? limit : undefined);
  const rows: GradingRow[] = [];
  const seen = new Set<string>();
  let feedsRead = 0;
  let feedsSkipped = 0;
  for (const archive of archives) {
    if (await addRowsOfZip(archive, rows, seen)) feedsRead++;
    else feedsSkipped++;
  }
  return { rows, feedsRead, feedsSkipped };
}

export type GradingCounts = Omit<GradingDisagreementReport, 'examples'>;

/** Two reports' counts added together (buckets merged by tier pair and period). */
export function addCounts(a: GradingCounts, b: GradingCounts): GradingCounts {
  const buckets = new Map(a.buckets.map(x => [`${x.sustainedTier}|${x.singleTier}|${x.period}`, { ...x }]));
  for (const x of b.buckets) {
    const key = `${x.sustainedTier}|${x.singleTier}|${x.period}`;
    const cur = buckets.get(key);
    if (cur) cur.count += x.count; else buckets.set(key, { ...x });
  }
  const causes = { ...a.causes };
  for (const [c, n] of Object.entries(b.causes)) causes[c as DisagreementCause] += n;
  return {
    causes,
    onPurposeCount: a.onPurposeCount + b.onPurposeCount,
    accidentalCount: a.accidentalCount + b.accidentalCount,
    totalCompared: a.totalCompared + b.totalCompared,
    agreeCount: a.agreeCount + b.agreeCount,
    disagreeCount: a.disagreeCount + b.disagreeCount,
    buckets: [...buckets.values()].sort((x, y) => y.count - x.count),
  };
}

/**
 * CIV-5853 weekly run: each public agency's current feed, read from the raw feed archive (`gtfs/archive/<slug>/
 * <lastRawArchiveKey>.zip`, or the archive's pick when none is recorded; read-only), one zip at a time and deleted after, its counts added as it goes. Stops starting
 * new feeds after `minutes`.
 */
export async function countsFromArchive(minutes: number): Promise<GradingCounts & { feedsRead: number; feedsSkipped: number; feedsExpected: number }> {
  const { r2GetArchiveBuffer, r2ListArchiveObjects } = await import('../../pipeline/r2.js');
  const { publicCatalogSlugs } = await import('../../pipeline/releaseGuard.js');
  const { newestArchivedZipStem } = await import('../../pipeline/archiveSelection.js');
  const agencies = (JSON.parse(readFileSync('public/data/index.json', 'utf8')) as { agencies: Array<Record<string, unknown>> }).agencies;
  const bySlug = new Map(agencies.map(a => [String(a.slug), a]));
  const slugs = publicCatalogSlugs(agencies);
  /** The agency's current zip: its recorded raw archive key, else the archive's pick for it (as the refresh makes). */
  const currentStem = async (slug: string): Promise<string | null> => {
    const agency = bySlug.get(slug)!;
    if (typeof agency.lastRawArchiveKey === 'string' && agency.lastRawArchiveKey) return agency.lastRawArchiveKey;
    return newestArchivedZipStem(await r2ListArchiveObjects(`gtfs/archive/${slug}/`), agency as { lastFeedExpiry?: string | null });
  };
  const dir = mkdtempSync(join(tmpdir(), 'grading-'));
  const { examples: _none, ...empty } = buildDisagreementReport([], 0);
  let total: GradingCounts = empty;
  const stopAt = Date.now() + minutes * 60_000;
  let feedsRead = 0;
  let feedsSkipped = 0;
  try {
    for (const slug of slugs) {
      if (Date.now() > stopAt) break;
      const stem = await currentStem(slug).catch(() => null);
      const buf = stem ? await r2GetArchiveBuffer(`gtfs/archive/${slug}/${stem}.zip`).catch(() => null) : null;
      const path = join(dir, `${slug}.zip`);
      const rows: GradingRow[] = [];
      if (buf) writeFileSync(path, buf);
      if (buf && await addRowsOfZip(path, rows, new Set())) {
        feedsRead++;
        const { examples: _ex, ...counts } = buildDisagreementReport(rows, 0);
        total = addCounts(total, counts);
      } else feedsSkipped++;
      rmSync(path, { force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return { ...total, feedsRead, feedsSkipped, feedsExpected: slugs.length };
}

/** The weekly list's section (counts only: no agency or route names), or its "not run" line. */
export function gradingSectionMarkdown(result: (GradingCounts & { feedsRead: number; feedsExpected: number }) | null, notRun?: string): string {
  const lines = ['', '## Grading disagreements (sustained vs median gap)', ''];
  if (!result) return [...lines, `Not run this week${notRun ? ` (${notRun})` : ''}.`, ''].join('\n');
  lines.push(
    `${result.feedsRead} of ${result.feedsExpected} public feeds read; ${result.totalCompared} route-direction-day-periods compared, `
    + `${result.disagreeCount} disagree: ${result.onPurposeCount} on purpose, **${result.accidentalCount} accidental**.`,
    '',
    '| Why | Count | On purpose |',
    '|---|---|---|',
    ...Object.entries(result.causes).map(([cause, n]) => {
      const c = DISAGREEMENT_CAUSES[cause as DisagreementCause];
      return `| ${c.label} | ${n} | ${c.onPurpose ? 'yes' : 'no'} |`;
    }),
    '',
  );
  return lines.join('\n');
}

async function main(): Promise<void> {
  const dirArg = process.argv.find(arg => arg.startsWith('--dir='));
  const limitArg = process.argv.find(arg => arg.startsWith('--limit='));
  const outArg = process.argv.find(arg => arg.startsWith('--out='));
  const examplesArg = process.argv.find(arg => arg.startsWith('--max-examples='));
  const minutesArg = process.argv.find(arg => arg.startsWith('--minutes='));
  const outPath = outArg ? resolve(outArg.slice('--out='.length)) : null;

  // CIV-5853: the weekly Monitor run reads the archive and writes counts only (the repo is public: no route figures).
  if (process.argv.includes('--from-archive')) {
    const result = await countsFromArchive(minutesArg ? Number(minutesArg.slice('--minutes='.length)) : 60);
    console.log(formatReport({ ...result, examples: [] }));
    console.log(`Feeds read: ${result.feedsRead}, skipped: ${result.feedsSkipped}, public feeds: ${result.feedsExpected}`);
    if (outPath) writeFileSync(outPath, JSON.stringify(result, null, 2));
    return;
  }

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
    console.error(`No GTFS zips found under ${dir}. Point --dir (or GTFS_DIR) at a local feed archive, or use --from-archive.`);
    process.exitCode = 2;
    return;
  }

  const { rows, feedsRead, feedsSkipped } = await loadRowsFromGtfsDir(dir, limit);
  const report = buildDisagreementReport(rows, maxExamples);
  console.log(formatReport(report));
  console.log(`Feeds read: ${feedsRead}, skipped: ${feedsSkipped} (of ${Math.min(archivesExpected, Number.isFinite(limit) ? limit : archivesExpected)} attempted)`);
  if (outPath) {
    writeFileSync(outPath, JSON.stringify({ dir, feedsRead, feedsSkipped, ...report }, null, 2));
    console.log(`Wrote ${outPath}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
}
