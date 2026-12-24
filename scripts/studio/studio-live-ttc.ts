/**
 * CIV-6350: the TTC's analysis for Studio's Live files in its own process, started by scripts/studio/studio-live-cloud.ts
 * so the other agencies build beside it (two at a time: the TTC's three routes at a time plus one other agency fill the
 * runner's four cores). Writes only the work folder: the analysis files, its own private log (--log, appended to the
 * run's private log by the parent) and --result, a JSON of what it built or the stage it failed at. Nothing reaches
 * stdout (this repository is public, #1811).
 *
 *   npx tsx scripts/studio/studio-live-ttc.ts --days 15 --work <dir> --log <file> --result <file>
 */
import { writeFileSync } from 'fs';
import { liveRunOptions, liveShellRunner, liveStepRunner } from '../lib/liveStepRunner';
import { analyseTtc } from '../live/liveTtcAnalysis';
import { LiveBuildFailed } from '../live/liveArchiveAnalysis';
import { ttcLaneResult } from '../studioLiveRun';

const { opt, days, work, log } = liveRunOptions(process.argv.slice(2), 'studio-live', { '--result': 'value' });
const result = opt('--result');
if (!result) throw new Error('--result: the file the TTC lane writes its outcome to.');
const { run, lastError } = liveStepRunner({ work, log });
const runShell = liveShellRunner({ work, log });
try {
  const a = analyseTtc({ work, days, run, runShell, lastError });
  writeFileSync(result, JSON.stringify(ttcLaneResult(a)));
} catch (e) {
  writeFileSync(result, JSON.stringify({ failed: e instanceof LiveBuildFailed ? e.message : 'analysis', stack: (e as Error).stack ?? String(e) }));
}
