/**
 * The two cloud runners that build Live files from the archive (mcp/releaseLivePrivate.ts for the hosted
 * MCP, scripts/studio/studio-live-cloud.ts for Studio) share their command line and the way they run Live's scripts
 * (CIV-4056). Both run in a public repo's Actions logs: each child script's output goes only to the private log file,
 * never to stdout.
 */
import { spawnSync } from 'child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { assertKnownFlags } from '../../pipeline/cliFlags';
import type { RunScript } from '../live/liveArchiveAnalysis';

/** The flags both runners take; a runner adds its own through `extraFlags`. */
const LIVE_RUN_FLAGS = { '--dry-run': 'flag', '--days': 'value', '--work': 'value', '--log': 'value', '--only': 'value' } as const;

export interface LiveRunOptions {
  /** Reads a value flag the runner added (e.g. `--run-id`). */
  opt: (name: string) => string | undefined;
  dryRun: boolean;
  days: number;
  /** Working folder; Live's scripts read and write it as LIVE_DATA. */
  work: string;
  /** Private log: every child script's output. Never uploaded. */
  log: string;
  only: string[] | undefined;
}

/**
 * Reads the shared flags, makes the working folder and starts an empty private log. A mistyped flag throws before
 * anything runs (CIV-3017: it must not turn into a real write). `workDirName` is the folder under RUNNER_TEMP (or tmp)
 * when --work isn't given.
 */
export function liveRunOptions(
  argv: string[],
  workDirName: string,
  extraFlags: Record<string, 'flag' | 'value'> = {},
): LiveRunOptions {
  assertKnownFlags(argv, { ...LIVE_RUN_FLAGS, ...extraFlags });
  const opt = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const work = resolve(opt('--work') ?? join(process.env.RUNNER_TEMP ?? 'tmp', workDirName));
  const log = resolve(opt('--log') ?? join(work, 'private.log'));
  mkdirSync(work, { recursive: true });
  writeFileSync(log, '');
  return { opt, dryRun: argv.includes('--dry-run'), days: Number(opt('--days') ?? 15), work, log, only: opt('--only')?.split(',') };
}

/**
 * Runs one of Live's scripts with its output in the private log only. `lastError` is the failed step's own one-line
 * reason (#1801, CIV-2910: "live-gtfs-window: …", dates, counts and storage keys only), safe for the public reason
 * code. `onStdout` lets a runner count lines it reports as numbers only (Studio's #1789 partway runs).
 */
export function liveStepRunner(opts: { work: string; log: string; onStdout?: (stdout: string | null) => void }): {
  run: RunScript;
  lastError: () => string | null;
} {
  let lastStepError: string | null = null;
  const run = (script: string, args: string[]): boolean => {
    const r = spawnSync(process.execPath, [resolve('node_modules/tsx/dist/cli.mjs'), script, ...args], {
      env: { ...process.env, LIVE_DATA: opts.work, NODE_OPTIONS: '--max-old-space-size=8192' }, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
    });
    appendFileSync(opts.log, `\n$ ${script} ${args.join(' ')}\n${r.stdout ?? ''}${r.stderr ?? ''}exit ${r.status}\n`);
    lastStepError = r.status === 0 ? null : (r.stderr ?? '').split('\n').reverse().find(l => l.startsWith('live-gtfs-window: '))?.slice(0, 300) ?? null;
    opts.onStdout?.(r.stdout);
    return r.status === 0;
  };
  return { run, lastError: () => lastStepError };
}

/**
 * Runs one of Live's shell scripts (live-analyze.sh) the same way, output in the private log only. LIVE_SPEED=1: each
 * route's Speed file too (CIV-4070). CIV-6170: three routes at a time, as live-report-refresh.yml runs the same analysis.
 */
export function liveShellRunner(opts: { work: string; log: string; onStdout?: (stdout: string | null) => void }): RunScript {
  return (script, args) => {
    const r = spawnSync('bash', [script, ...args], { env: { ...process.env, LIVE_DATA: opts.work, LIVE_SPEED: '1', LIVE_ANALYZE_JOBS: '3', NODE_OPTIONS: '--max-old-space-size=8192' }, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    appendFileSync(opts.log, `\n$ ${script} ${args.join(' ')}\n${r.stdout ?? ''}${r.stderr ?? ''}exit ${r.status}\n`);
    opts.onStdout?.(r.stdout);
    return r.status === 0;
  };
}
