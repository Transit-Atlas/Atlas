/**
 * CIV-7610: whether a data release may start now (pipeline/releaseDayLimit.ts). Read-only: one listing of the bucket's release folders, and
 * for a full run a few small files and GitHub's list of saved files.
 *
 *   npm run release-day-limit                          exits 1, saying why, when today's release is already out
 *   npm run release-day-limit -- --wrong-service CIV-1 the live map shows service that doesn't run, as that item says
 *   npm run release-day-limit -- --weekly-refresh      Monday's refresh of every agency, as refresh-monday.yml starts it
 *   npm run release-day-limit -- --full-run          a rebuild, or a refresh of every agency: also waits for a broken upload that can be finished
 *   npm run release-day-limit -- --unfinished-rebuild  a refresh: also waits for a rebuild that isn't live yet (CIV-7793)
 *   npm run release-day-limit -- --report              exits 0 either way and writes `held` (true or false) and what a rebuild holds (tell-rebuild-wait.ts) to GITHUB_OUTPUT
 */
import { appendFileSync } from 'node:fs';
import '../../pipeline/loadEnv';
import { assertKnownFlags } from '../../pipeline/cliFlags';
import { r2Get, r2ListOneLevel } from '../../pipeline/r2';
import { dayLimitReason, jobStart, rebuildWaitsReason, unfinishedReason, unfinishedRebuild, unfinishedRelease, type SavedRelease } from '../../pipeline/releaseDayLimit';
import { runFilesCompleteKey } from '../../pipeline/runArtifacts';

const args = process.argv.slice(2);
assertKnownFlags(args, { '--wrong-service': 'value', '--weekly-refresh': 'flag', '--full-run': 'flag', '--unfinished-rebuild': 'flag', '--report': 'flag' });
const at = args.indexOf('--wrong-service');
const wrongService = at >= 0 ? args[at + 1] : undefined;
const weeklyRefresh = args.includes('--weekly-refresh');
const keepRebuild = args.includes('--unfinished-rebuild');
// The weekly refresh goes either way, so a listing that fails must not stop it.
const releaseIds = weeklyRefresh ? [] : (await r2ListOneLevel('atlas/releases/')).folders;

/** Every file of a release is up: the MCP manifest goes up after all its own, and a rebuild's agency files have their own mark. */
async function complete(id: string): Promise<boolean> {
  const [manifest, mcp] = await Promise.all([r2Get(`atlas/releases/${id}/manifest.json`), r2Get(`atlas/releases/${id}/mcp/manifest.json`)]);
  if (manifest == null || mcp == null) return false;
  const { sourcePrefix } = JSON.parse(manifest) as { sourcePrefix?: string };
  return !sourcePrefix || await r2Get(runFilesCompleteKey(sourcePrefix)) != null;
}

async function github<T>(path: string): Promise<T> {
  const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  // One failed answer must not cost a day's refreshes.
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY ?? 'Transit-Atlas/Atlas'}/actions/${path}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'atlas-pipeline', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, signal: AbortSignal.timeout(20_000),
    }).catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
    if (typeof res !== 'string' && res.ok) return await res.json() as T;
    if (attempt === 4) throw new Error(`GitHub's list of saved files: ${typeof res === 'string' ? res : `HTTP ${res.status}`}.`);
    await new Promise(done => setTimeout(done, 5_000 * attempt));
  }
}

/** The data runs since `since` whose built release GitHub still keeps, newest first. Asked run by run: the list of every saved file is too long. */
async function saved(since: Date, workflows: readonly string[]): Promise<SavedRelease[]> {
  const found: SavedRelease[] = [];
  // A run may wait, or be started again, days after it was first asked for, which is the date GitHub lists it by.
  const from = new Date(since.getTime() - 4 * 86_400_000).toISOString().slice(0, 19);
  for (const workflow of workflows) {
    const { total_count, workflow_runs: runs } = await github<{ total_count: number; workflow_runs: Array<{ id: number; conclusion: string | null }> }>(`workflows/${workflow}/runs?branch=main&created=${encodeURIComponent(`>=${from}Z`)}&per_page=100`);
    if (total_count > runs.length) throw new Error(`${workflow} ran ${total_count} times since ${from}; only ${runs.length} can be checked for saved files.`);
    for (const { id, conclusion } of runs) {
      if (conclusion === 'success' || conclusion == null) continue;
      const { artifacts } = await github<{ artifacts: Array<{ expired: boolean; created_at: string }> }>(`runs/${id}/artifacts?name=built-release-${id}`);
      const kept = artifacts.filter(a => !a.expired);
      if (!kept.length) continue;
      const { jobs } = await github<{ jobs: Array<{ started_at: string | null }> }>(`runs/${id}/jobs?filter=all&per_page=100`);
      for (const a of kept) {
        const savedAt = new Date(a.created_at);
        found.push({ runId: String(id), savedAt, startedAt: jobStart(jobs.map(j => j.started_at), savedAt) });
      }
    }
  }
  return found.sort((a, b) => b.savedAt.getTime() - a.savedAt.getTime());
}

let reason = dayLimitReason({ releaseIds, now: new Date(), weeklyRefresh, wrongService });
const fullRun = args.includes('--full-run');
/** Why a rebuild holds this, empty when none does, null when it wasn't looked for. One line: it goes to GITHUB_OUTPUT. */
let rebuildWait: string | null = null;
if (!reason && !weeklyRefresh && !wrongService && (keepRebuild || fullRun)) {
  const liveId = (JSON.parse((await r2Get('atlas/release.json')) ?? '{}') as { releaseId?: string }).releaseId ?? '';
  if (keepRebuild) {
    // A refresh's agency files are at top-level already, so a newer release loses nothing of it; a rebuild's would be lost.
    const isRebuild = async (id: string) => !!(JSON.parse((await r2Get(`atlas/releases/${id}/manifest.json`)) ?? '{}') as { sourcePrefix?: string }).sourcePrefix;
    const rebuild = await unfinishedRebuild({ releaseIds, liveId, now: new Date(), isRebuild, saved: since => saved(since, ['rebuild-release.yml']) });
    rebuildWait = rebuild ? rebuildWaitsReason(rebuild) : '';
    if (rebuild) reason = rebuildWait;
  }
  if (!reason && fullRun) {
    const unfinished = await unfinishedRelease({ releaseIds, liveId, now: new Date(), complete, saved: since => saved(since, ['refresh-feeds.yml', 'rebuild-release.yml']) });
    if (unfinished) reason = unfinishedReason(unfinished);
  }
}
if (args.includes('--report')) {
  console.log(reason ? `::warning::${reason}` : 'A release may start today.');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `held=${reason != null}\nrebuild_checked=${rebuildWait != null}\nrebuild_wait=${rebuildWait ?? ''}\n`);
} else if (reason) {
  console.error(process.env.GITHUB_ACTIONS ? `::error::${reason}` : reason);
  process.exit(1);
} else {
  console.log(wrongService ? `This release goes out as an extra one: ${wrongService} says the live map shows service that doesn't run.` : 'A release may start today.');
}
