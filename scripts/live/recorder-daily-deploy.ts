#!/usr/bin/env npx tsx
/**
 * CIV-3671 (the one-week bar, CIV-3490): the daily deploy run redeploys the Live recorder (atlas-live-recorder) by itself,
 * by Live's five rules, so it never runs old code for weeks:
 *   1. only when the files it bundles (scripts/live/recorder-sources.mjs), the npm packages it bundles (recorder-packages.ts) or
 *      what it is built with (RECORDER_SETTINGS) changed since the build its last deploy is stamped with (an unstamped or
 *      unknown build counts as changed). CIV-7774: this is the only place it is deployed, so whatever isn't in these never reaches it;
 *   2. a wrangler dry run first: a bundle that fails is never uploaded;
 *   3. outside the hourly pack minutes (packMinutes, UTC), waiting them out;
 *   4. then each recording agency's newest snapshot (in slot files, CIV-7607: the newest slot file) is read until one lands after the deploy; none within
 *      SNAPSHOT_WAIT_MS rolls back to the version that was running and fails the run;
 *   5. run where `npm ci` has installed node_modules (the daily run does it first), since the bundle needs them.
 * A redeploy loses no minute: the recorder is a stateless cron Worker, and a run already going finishes on the old code.
 * CIV-3832: the snapshots are read once before anything is deployed, and a read that fails says why. Run 46929338687 and a
 * 10:17 UTC run the same day each rolled back a recording build because every read failed silently and looked like "no
 * snapshot", and each rolled back one version too far (to the build before the one that was running).
 *
 *   npx tsx scripts/live/recorder-daily-deploy.ts [--check]   (--check: say what it would do, deploy nothing)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { PACK_FIRST_MINUTE } from '../../shared/liveSlots';
import { RECORDER_SLUGS } from '../../shared/liveAccess';
import { LIVE_V2_PREFIX } from '../../shared/liveSlots';
import { inSlotFiles, SLOT_FILE_FOLDER } from '../../shared/liveSlotFiles';
import { DEFAULT_LIVE_ARCHIVE_BUCKET } from '../../shared/rules/live';
// @ts-ignore plain .mjs script, no types (an error in some configs, not others)
import { recorderSources } from './recorder-sources.mjs';
import { changedPackages, recorderPackages } from './recorder-packages';
import { cloudflareClient, newestObject } from '../audit/audit-live-state';

export const RECORDER_WORKER = 'atlas-live-recorder';
export const RECORDER_TOML = 'workers/gtfs-rt-archiver/wrangler.recorder.toml';
/** What the recorder is built with, besides what it bundles: its settings, how its TypeScript is read, and the script that deploys it, with wrangler's version. */
export const RECORDER_SETTINGS: readonly string[] = [RECORDER_TOML, 'tsconfig.json', 'scripts/live/deploy-recorder.sh'];
const WORKER_DIR = 'workers/gtfs-rt-archiver';
const WRANGLER = ['--yes', 'wrangler@4.164.0'];
/** How long a new build has to write its first snapshot before it's rolled back. */
export const SNAPSHOT_WAIT_MS = 4 * 60_000;

// ---------- pure parts (unit-tested) ----------

/** The UTC minutes the recorder packs the hour before: one recording agency a minute from PACK_FIRST_MINUTE, then the day's list (CIV-7607).
 * CIV-7762: a new build packs several a minute (packGroups), but the one it replaces, or is rolled back to, may still take the whole window.
 * It opens two minutes early: a build that went live between two packing runs would leave the first one's agencies unpacked. */
export function packMinutes(agencies: number = RECORDER_SLUGS.length): { first: number; last: number } {
  return { first: PACK_FIRST_MINUTE - 2, last: PACK_FIRST_MINUTE + Math.max(agencies, 1) };
}

/** Milliseconds to wait from `nowMs` until the clock is past the pack minutes (0 when it already is). */
export function waitOutPackMinutes(nowMs: number, window = packMinutes()): number {
  const d = new Date(nowMs);
  const minute = d.getUTCMinutes();
  if (minute < window.first || minute > window.last) return 0;
  const clear = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), window.last + 1);
  return clear - nowMs;
}

export interface RecorderDeployment { id: string; created_on: string; annotations?: Record<string, string>; versions?: { version_id: string }[] }

/**
 * The build (commit) the latest deployment is stamped with by deploy-recorder.sh's "build <sha>" message, and its version:
 * the one running now, so the one a failed deploy rolls back to (CIV-3832: not the deployment before it).
 */
export function latestBuild(deployments: RecorderDeployment[]): { sha: string | null; createdOn: string | null; runningVersion: string | null } {
  const sorted = [...deployments].sort((a, b) => a.created_on.localeCompare(b.created_on));
  const latest = sorted.at(-1);
  const sha = /build ([0-9a-f]{40})/.exec(latest?.annotations?.['workers/message'] ?? '')?.[1] ?? null;
  return { sha, createdOn: latest?.created_on ?? null, runningVersion: latest?.versions?.[0]?.version_id ?? null };
}

export type DeployDecision = { deploy: true; reason: string } | { deploy: false; reason: string };

/**
 * Rule 1, the changed-files gate. `stamp` is the deployed build's commit when the deploy is stamped and that commit is in
 * this checkout's history, else null; `changed` lists the recorder's files that differ between it and HEAD.
 */
export function deployDecision(stamp: string | null, changed: readonly string[]): DeployDecision {
  if (stamp == null) return { deploy: true, reason: 'its running build is unstamped or not in this history, so its files can\'t be compared' };
  if (changed.length === 0) return { deploy: false, reason: `it runs ${stamp.slice(0, 9)} and none of the files or packages it bundles changed since` };
  return { deploy: true, reason: `${changed.length} of its files or packages changed since ${stamp.slice(0, 9)}: ${changed.join(', ')}` };
}

/**
 * Rule 1's file list: the recorder's files among `git diff --name-only` output. CIV-3778 (code scanning alert 60): git is
 * asked for every changed name and the list is filtered here, so no path built from this script's location reaches the
 * command line.
 */
export function changedRecorderFiles(diffNames: string, files: readonly string[]): string[] {
  const recorder = new Set(files);
  return [...new Set(diffNames.split('\n').filter(name => recorder.has(name)))].sort();
}

/**
 * CIV-3832: one read of every recording agency's newest snapshot: the times read, and why each failed read failed. A
 * failed read is never taken as "no snapshot".
 */
export function snapshotReads(results: readonly PromiseSettledResult<string | null>[], slugs: readonly string[]): { newest: (string | null)[]; errors: string[] } {
  return {
    newest: results.map(r => (r.status === 'fulfilled' ? r.value : null)),
    errors: results.flatMap((r, i) => (r.status === 'rejected' ? [`${slugs[i]}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`] : [])),
  };
}

/**
 * CIV-7607: the folders a recording build writes to at `nowSec`: the slot files' in a span of theirs, where an agency's own folder
 * gets only late files, else each agency's. Only the one readers use, so a build that writes the other kind doesn't pass.
 */
export function snapshotFolders(nowSec: number): readonly string[] {
  return inSlotFiles(nowSec) ? [SLOT_FILE_FOLDER] : RECORDER_SLUGS;
}

/** True when any snapshot is newer than the deploy: the new build is recording. */
export function recordedSince(newest: readonly (string | null)[], deployedAtMs: number): boolean {
  return newest.some(t => t != null && Date.parse(t) > deployedAtMs);
}

// ---------- the run ----------

const run = (cmd: string, args: string[], cwd = '.') => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 26 });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** What the recorder bundles or is built with that differs between the commit `sha` and this checkout. */
export async function changedSince(sha: string): Promise<string[]> {
  return [
    ...changedRecorderFiles(run('git', ['diff', '--name-only', '--no-renames', sha, 'HEAD']), [...recorderSources(), ...RECORDER_SETTINGS]),
    ...changedPackages(await recorderPackages(), JSON.parse(run('git', ['show', `${sha}:package-lock.json`])), JSON.parse(readFileSync('package-lock.json', 'utf8'))),
  ];
}

async function main() {
  const checkOnly = process.argv.includes('--check');
  if (!existsSync('node_modules')) throw new Error('No node_modules here: run npm ci first (the recorder\'s bundle needs them).');

  const { sha, createdOn, runningVersion } = latestBuild(JSON.parse(run('npx', [...WRANGLER, 'deployments', 'list', '--name', RECORDER_WORKER, '--json'], WORKER_DIR)));
  const known = sha != null && (() => { try { run('git', ['cat-file', '-e', `${sha}^{commit}`]); return true; } catch { return false; } })();
  const decision = deployDecision(known ? sha : null, known ? await changedSince(sha!) : []);
  console.log(`Live recorder (deployed ${createdOn ?? 'never'}): ${decision.deploy ? 'deploying' : 'not deploying'}: ${decision.reason}.`);
  // --check always tries the read, so a hand run can prove CI's token reads the snapshots (CIV-3832).
  if (!decision.deploy && !checkOnly) return;

  // CIV-3832: the check below must be able to read the snapshots before anything is deployed.
  const { get, account } = await cloudflareClient();
  const readAll = async () => {
    const folders = snapshotFolders(Date.now() / 1000);
    return { folders, ...snapshotReads(await Promise.allSettled(folders.map(folder =>
      newestObject(get, account, DEFAULT_LIVE_ARCHIVE_BUCKET, `${LIVE_V2_PREFIX}/${folder}/`).then(o => o?.last_modified ?? null))), folders) };
  };
  const before = await readAll();
  if (before.errors.length === before.folders.length) {
    throw new Error(`Can't read the Live bucket's snapshots, so a new build couldn't be checked; nothing deployed. ${before.errors[0]}`);
  }
  console.log(`Snapshots readable in ${before.folders.length - before.errors.length} of ${before.folders.length} recording folder(s).`);
  if (checkOnly) return;

  // Rule 2: the bundle must build before anything is uploaded.
  run('npx', [...WRANGLER, 'deploy', '-c', 'wrangler.recorder.toml', '--dry-run', '--outdir', '../../tmp/recorder-dry-run'], WORKER_DIR);
  console.log('Dry run bundled.');

  // Rule 3: never in the pack minutes.
  const wait = waitOutPackMinutes(Date.now());
  if (wait > 0) { console.log(`In the pack minutes (:${String(packMinutes().first).padStart(2, '0')}–:${packMinutes().last} UTC): waiting ${Math.ceil(wait / 1000)} s.`); await sleep(wait + 5_000); }

  const deployedAt = Date.now();
  run('bash', ['scripts/live/deploy-recorder.sh']);
  console.log(`Deployed ${RECORDER_WORKER} at ${new Date(deployedAt).toISOString()}.`);

  // Rule 4: a snapshot from the new build, or roll back to the version that was running.
  let errors: string[] = [];
  for (const until = deployedAt + SNAPSHOT_WAIT_MS; Date.now() < until;) {
    await sleep(30_000);
    const reads = await readAll();
    errors = reads.errors;
    if (recordedSince(reads.newest, deployedAt)) { console.log('The new build is recording: a snapshot landed after the deploy.'); return; }
  }
  const why = errors.length ? ` The last check couldn't read ${errors.length} folder(s): ${errors[0]}` : '';
  if (!runningVersion) throw new Error(`No snapshot after the deploy, and no earlier version to roll back to.${why}`);
  run('npx', [...WRANGLER, 'rollback', runningVersion, '--name', RECORDER_WORKER, '--message', 'CIV-3671: no snapshot after the daily deploy', '--yes'], WORKER_DIR);
  throw new Error(`No snapshot within ${SNAPSHOT_WAIT_MS / 60_000} min of the deploy: rolled ${RECORDER_WORKER} back to ${runningVersion}, the version that was running.${why}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(`::error::${e instanceof Error ? e.message : e}`); process.exit(1); });
}
