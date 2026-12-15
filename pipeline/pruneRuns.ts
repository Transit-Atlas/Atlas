/**
 * Delete old rebuild staging folders, atlas/runs/<run id>/ (CIV-2995), after each release (CIV-6066). What is kept is
 * decided in runsPrune.ts. The full list is printed before anything is deleted, and a list longer than `maxRuns`
 * deletes nothing.
 */
import { r2DeleteKeys, r2Get, r2ListObjects } from './r2.js';
import { RELEASE_HISTORY_KEY, parseReleaseHistory } from '../shared/releaseHistory.js';
import { planReleasePrune } from './releasePrune.js';
import { releasePrefixOf } from './releaseGuard.js';
import { MAX_RUNS_PER_PRUNE, RUN_PREFIX, assertDeletableRunKeys, planRunsPrune, runIdOfKey, type KeptRelease, type RunOutcome, type RunsPrunePlan } from './runsPrune.js';
import { RELEASE_POINTER_KEY } from '../shared/rules/paths.js';

export interface RunsPruneIo {
  getText: (key: string) => Promise<string | null>;
  listObjects: (prefix: string) => Promise<Array<{ key: string; size?: number; lastModified?: Date }>>;
  deleteKeys: (keys: string[]) => Promise<number>;
  outcomeOf: (runId: string) => Promise<RunOutcome>;
}

/** GitHub's answer for one run. The repo is public, so a token only raises the rate limit. */
export async function githubRunOutcome(runId: string): Promise<RunOutcome> {
  const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  for (const auth of token ? [token, null] : [null]) {
    try {
      const res = await fetch(`https://api.github.com/repos/Transit-Atlas/Atlas/actions/runs/${runId}`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'atlas-pipeline', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) continue;
      const run = await res.json() as { status?: string; conclusion?: string | null };
      if (!run.status) return 'unknown';
      if (run.status !== 'completed') return 'running';
      return run.conclusion === 'success' ? 'success' : 'failed';
    } catch { /* try without the token, then give up */ }
  }
  return 'unknown';
}

const R2_IO: RunsPruneIo = { getText: r2Get, listObjects: r2ListObjects, deleteKeys: r2DeleteKeys, outcomeOf: githubRunOutcome };

export async function pruneOldRuns(opts: { dryRun: boolean; maxRuns?: number; now?: number }, io: RunsPruneIo = R2_IO): Promise<{ plan: RunsPrunePlan; deletedKeys: number }> {
  const pointerText = await io.getText(RELEASE_POINTER_KEY);
  if (!pointerText) throw new Error('atlas/release.json is missing; not pruning runs.');
  const liveId = (JSON.parse(pointerText) as { releaseId?: string }).releaseId;
  if (!liveId) throw new Error('atlas/release.json has no releaseId; not pruning runs.');
  const historyText = await io.getText(RELEASE_HISTORY_KEY);
  const history = historyText ? parseReleaseHistory(JSON.parse(historyText)) : [];

  // The releases prune-releases keeps, read from their own manifests.
  const manifests = new Map<string, { generatedAt?: string; sourcePrefix?: string }>();
  for (const id of new Set([liveId, ...history.map(h => h.releaseId)])) {
    const text = await io.getText(`${releasePrefixOf({ releaseId: id })}/manifest.json`);
    if (text) manifests.set(id, JSON.parse(text));
  }
  const releasePlan = planReleasePrune({ existingIds: [...manifests.keys()], liveId, history });
  const kept: KeptRelease[] = releasePlan.keep.map(id => ({
    releaseId: id,
    generatedAt: Date.parse(manifests.get(id)?.generatedAt ?? history.find(h => h.releaseId === id)?.generatedAt ?? ''),
    sourcePrefix: manifests.get(id)?.sourcePrefix,
    live: id === liveId,
  }));
  if (kept.some(r => !Number.isFinite(r.generatedAt))) throw new Error('A kept release has no build time; not pruning runs.');

  const byRun = new Map<string, { keys: string[]; bytes: number; newest: number }>();
  for (const obj of await io.listObjects(RUN_PREFIX)) {
    const id = runIdOfKey(obj.key);
    if (!id) continue; // anything not inside atlas/runs/<run id>/ is never ours to touch
    const run = byRun.get(id) ?? { keys: [], bytes: 0, newest: 0 };
    run.keys.push(obj.key);
    run.bytes += obj.size ?? 0;
    run.newest = Math.max(run.newest, obj.lastModified?.getTime() ?? 0);
    byRun.set(id, run);
  }

  const runs = [];
  for (const [id, r] of byRun) runs.push({ id, newest: r.newest, outcome: await io.outcomeOf(id) });
  const plan = planRunsPrune({ runs, kept, now: opts.now ?? Date.now() });
  const gb = (bytes: number) => `${(bytes / 1e9).toFixed(2)} GB`;
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  const line = (id: string) => `${id} (${day(byRun.get(id)!.newest)}, ${runs.find(r => r.id === id)!.outcome}, ${byRun.get(id)!.keys.length} files, ${gb(byRun.get(id)!.bytes)})`;
  console.log(`Runs prune: live ${liveId}; kept releases ${releasePlan.keep.join(', ')}.`);
  for (const { id, why } of plan.keep) console.log(`  keep    ${line(id)}: ${why}`);
  for (const id of plan.delete) console.log(`  ${opts.dryRun ? 'would delete' : 'to delete'} ${line(id)}`);
  const keys = plan.delete.flatMap(id => byRun.get(id)!.keys);
  assertDeletableRunKeys(keys, plan);
  const total = gb(plan.delete.reduce((sum, id) => sum + byRun.get(id)!.bytes, 0));
  const maxRuns = opts.maxRuns ?? MAX_RUNS_PER_PRUNE;
  const tooMany = plan.delete.length > maxRuns;
  if (opts.dryRun) {
    console.log(`  Dry run: ${plan.delete.length} runs, ${keys.length} files, ${total} would be deleted. Nothing deleted.${tooMany ? ` A real clean-up would stop here: the limit is ${maxRuns}.` : ''}`);
    return { plan, deletedKeys: 0 };
  }
  if (tooMany) throw new Error(`${plan.delete.length} run folders to delete is over the limit of ${maxRuns}; nothing deleted. Check the list, then run npm run prune-runs -- --apply --max ${plan.delete.length}.`);
  if (keys.length === 0) { console.log('  Nothing to prune.'); return { plan, deletedKeys: 0 }; }
  const deletedKeys = await io.deleteKeys(keys);
  console.log(`  Deleted ${deletedKeys} of ${keys.length} files (${total}) from ${plan.delete.length} runs.`);
  return { plan, deletedKeys };
}
