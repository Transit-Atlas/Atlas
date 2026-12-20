/**
 * The TTC's analysis for Studio's Live files (CIV-2186), with live-report-refresh.yml's steps: every route's positions
 * (the snapshots hold the whole network, so keeping every route costs the same download), the stored surface timetable
 * for each service date, every analysed route's analysis and the agency summary (live-analyze.sh lists the routes from
 * the timetable and the archive, CIV-5248; CIV-6170: no hand-kept list here either). The routes taken are the analysis
 * files this run wrote, as the summary reads them. The same shape as analyseArchivedAgency.
 *
 * CIV-6350: its own module, so scripts/studio/studio-live-ttc.ts can run it in a second process beside the other
 * agencies' builds (the TTC took 40 of the run's 109 minutes on its own).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'fs';
import { join } from 'path';
import type { LiveV3 } from '../../shared/liveDashboard';
import { LiveBuildFailed, matchReportFile, type RunScript } from './liveArchiveAnalysis';

export interface TtcAnalysis { outDir: string; feedDirs: string[]; routes: Map<string, { file: string; v3?: LiveV3 }> }

export function analyseTtc(opts: { work: string; days: number; run: RunScript; runShell: RunScript; lastError?: () => string | null }): TtcAnalysis {
  const { work, days, run, runShell } = opts;
  const outDir = join(work, 'out');
  mkdirSync(outDir, { recursive: true });
  // A rerun in this work folder must not collect a route a failed analysis left from an earlier run.
  for (const f of readdirSync(outDir)) if (/^ttc-[A-Za-z0-9]+-segments\.json$/.test(f)) rmSync(join(outDir, f));
  if (!run('scripts/live/live-fetch-archive.ts', ['--days', String(days), '--out', join(work, 'archive'), '--prune'])) throw new LiveBuildFailed('fetch');
  if (!run('scripts/live/live-gtfs-for-window.ts', ['--days', String(days), '--feeds-dir', join(work, 'gtfs', 'candidates', 'surface-feeds'), '--surface', join(work, 'gtfs', 'candidates', 'surface'), '--archive', join(work, 'archive'), '--report', matchReportFile(work, 'ttc')])) {
    const why = opts.lastError?.();
    throw new LiveBuildFailed(`timetables${why ? ` (${why})` : ''}`);
  }
  if (!runShell('scripts/live/live-analyze.sh', ['all', '--days', String(days)])) throw new LiveBuildFailed('analysis');
  const routes = new Map<string, { file: string; v3?: LiveV3 }>();
  for (const f of readdirSync(outDir).filter(f => /^ttc-[A-Za-z0-9]+-segments\.json$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    const file = join(outDir, f);
    routes.set(f.slice('ttc-'.length, -'-segments.json'.length), { file, v3: (JSON.parse(readFileSync(file, 'utf8')) as { v3?: LiveV3 }).v3 });
  }
  const surfaceFeeds = join(work, 'gtfs', 'candidates', 'surface-feeds');
  const feedDirs = existsSync(surfaceFeeds) ? readdirSync(surfaceFeeds).map(d => join(surfaceFeeds, d)).filter(d => existsSync(join(d, 'trips.txt'))).sort() : [];
  return { outDir, feedDirs, routes };
}
