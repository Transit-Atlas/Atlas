/**
 * Live's route analysis for one archived agency (not the TTC), shared by the hosted MCP's private files
 * (mcp/releaseLivePrivate.ts, CIV-1860) and Studio's daily Live files (scripts/studio/studio-live-cloud.ts, CIV-2077).
 * Fetches the agency's archived positions, the timetable for each service date, and runs live-segment-delay.ts for every
 * route in the archive. Every child runs through `run`, so the caller decides where its output goes (a private log in
 * the cloud: this repository is public).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { newestTimetable, readCsv, writeAgencySummary } from './live-agency-summary';
import type { LiveV3 } from '../../shared/liveDashboard';
import { speedFileName } from '../../shared/liveSpeed';
import { datesNotSaved, type SetAsideReport } from '../../shared/liveTripRecord';

export type RunScript = (script: string, args: string[]) => boolean;

export class LiveBuildFailed extends Error {}
/**
 * CIV-5256: the archive holds no positions for the window yet (an agency whose recording started in the last day: GRT
 * and MiWay, added 2026-12-12, failed the next morning's build). Not a failure: the agency keeps its last files, if any,
 * until a full service day is recorded.
 */
export class LiveNotRecordedYet extends Error {}

export interface ArchivedAgencyAnalysis {
  /** Where the analysis files are: `<slug>-<route>-segments.json` and `<slug>-agency.json`. */
  outDir: string;
  /** The timetable folders used, oldest first. */
  feedDirs: string[];
  /** route_id -> the route number riders know (route_short_name). */
  shortOf: Map<string, string>;
  /** Every route analysed, by the archive's route_id: its segments file and what it holds. */
  routes: Map<string, { file: string; generatedAt?: string; v3?: LiveV3 }>;
}

/** CIV-5463: where an agency's trip-match report (live-gtfs-for-window --report) goes, in the work dir. */
export const matchReportFile = (work: string, slug: string) => join(work, `match-${slug}.json`);

/** CIV-6543: the dates in that report whose trips don't match the timetable. */
function unmatchedDates(work: string, slug: string): Set<string> {
  const file = matchReportFile(work, slug);
  return existsSync(file) ? datesNotSaved(JSON.parse(readFileSync(file, 'utf8')) as SetAsideReport) : new Set();
}

/**
 * `lastError`: the step's own one-line reason (#1801: "live-gtfs-window: …"), safe for a public log. `analyse: false`
 * (CIV-6350) stops after the timetables and their match report, with no route analysed: Studio's run for an agency whose
 * newest week can't reach the good-days bar, which still needs the match report for its daily health row.
 */
export function analyseArchivedAgency(slug: string, opts: { work: string; days: number; run: RunScript; lastError?: () => string | null; analyse?: boolean }): ArchivedAgencyAnalysis {
  const { work, days, run } = opts;
  const reason = () => opts.lastError?.() ?? null;
  const archive = join(work, `archive-${slug}`), feeds = join(work, 'gtfs', 'candidates', `${slug}-feeds`), outDir = join(work, 'out');
  mkdirSync(outDir, { recursive: true });
  if (!run('scripts/live/live-fetch-archive.ts', ['--agency', slug, '--days', String(days), '--out', archive, '--prune'])) throw new LiveBuildFailed('fetch');
  if (!existsSync(archive) || !readdirSync(archive).some(f => f.endsWith('.jsonl'))) throw new LiveNotRecordedYet('not enough recording yet');
  if (!run('scripts/live/live-gtfs-for-window.ts', ['--agency', slug, '--days', String(days), '--feeds-dir', feeds, '--archive', archive, '--report', matchReportFile(work, slug), '--skip-bad-days', '1'])) throw new LiveBuildFailed(`timetables${reason() ? ` (${reason()})` : ''}`);
  // CIV-6543: a day that doesn't match the timetable is left out of every figure, as a thinly recorded one is, and the rest is built.
  const notMatched = [...unmatchedDates(work, slug)];
  const feedDirs = existsSync(feeds) ? readdirSync(feeds).map(d => join(feeds, d)).filter(d => existsSync(join(d, 'trips.txt'))).sort() : [];
  if (!feedDirs.length) throw new LiveBuildFailed('timetables');
  const gtfs = feedDirs.join(',');
  // The archive and the analysis key routes by the live feed's route_id; answers use the route number riders know.
  const shortOf = new Map<string, string>();
  for (const d of feedDirs) for (const r of readCsv(readFileSync(join(d, 'routes.txt'), 'utf8'))) shortOf.set(r.route_id, r.route_short_name || r.route_id);
  const archived = [...new Set(readdirSync(archive).map(f => f.match(/^(.+)-\d{4}-\d{2}-\d{2}\.jsonl$/)?.[1]).filter((r): r is string => !!r && /^[A-Za-z0-9]+$/.test(r)))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const routes = new Map<string, { file: string; generatedAt?: string; v3?: LiveV3 }>();
  for (const route of opts.analyse === false ? [] : archived) {
    const file = join(outDir, `${slug}-${route}-segments.json`);
    // CIV-4070: the route's Speed file beside it (Studio and the MCP read it from Studio's Live run).
    if (!run('scripts/live/live-segment-delay.ts', ['--gtfs', gtfs, '--archive', archive, '--route', route, '--days', String(days), '--agency', slug, '--out', file, '--speed-summary-out', join(outDir, speedFileName(slug, route)), ...(notMatched.length ? ['--days-not-matched', notMatched.join(',')] : []), '--skip-agency-summary'])) continue;
    const r = JSON.parse(readFileSync(file, 'utf8')) as { generatedAt?: string; v3?: LiveV3 };
    routes.set(route, { file, generatedAt: r.generatedAt, v3: r.v3 });
  }
  // CIV-6682: the agency summary once, from every route's file (it was rebuilt after each route, reading them all each time).
  // A failure costs only the summary, as before: the script then runs through `run`, which puts the reason in the caller's
  // log and drops the file, and its readers do without it.
  if (routes.size) {
    try { writeAgencySummary(slug, newestTimetable(gtfs), outDir); } catch { run('scripts/live/live-agency-summary.ts', [slug, '--gtfs', gtfs]); }
  }
  return { outDir, feedDirs, shortOf, routes };
}
