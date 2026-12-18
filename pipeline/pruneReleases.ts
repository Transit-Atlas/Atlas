/**
 * Delete old data releases from R2, keeping the live release plus the previous ones
 * (RELEASES_TO_KEEP in releasePrune.ts). Only ever touches atlas/releases/<id>/ keys.
 */
import { r2Get, r2ListObjects, r2DeleteKeys } from './r2.js';
import { RELEASE_HISTORY_KEY, parseReleaseHistory } from '../shared/releaseHistory.js';
import { assertDeletableKeys, keysStillServed, planReleasePrune, releaseIdOfKey, type PrunePlan } from './releasePrune.js';
import { releaseMcpPrefix } from '../shared/rules/paths.js';
import type { SplitManifest } from '../shared/mcpSplitStore.js';
import { RELEASE_POINTER_KEY } from '../shared/rules/paths.js';

export interface PruneResult {
  plan: PrunePlan;
  deletedKeys: number;
  deletedBytes: number;
  bytesById: Record<string, number>;
}

export async function pruneOldReleases(opts: { dryRun: boolean }): Promise<PruneResult> {
  const liveRaw = await r2Get(RELEASE_POINTER_KEY);
  if (!liveRaw) throw new Error('atlas/release.json is missing; not pruning.');
  const liveText = liveRaw;
  const liveId = (JSON.parse(liveText) as { releaseId?: string }).releaseId;
  if (!liveId) throw new Error('atlas/release.json has no releaseId; not pruning.');
  const historyRaw = await r2Get(RELEASE_HISTORY_KEY);
  const history = historyRaw ? parseReleaseHistory(JSON.parse(historyRaw)) : [];

  const objects = await r2ListObjects('atlas/releases/');
  const byId = new Map<string, { keys: string[]; bytes: number }>();
  for (const obj of objects) {
    const id = releaseIdOfKey(obj.key);
    if (!id) continue; // anything not under atlas/releases/<id>/ is never ours to touch
    const entry = byId.get(id) ?? { keys: [], bytes: 0 };
    entry.keys.push(obj.key);
    entry.bytes += obj.size ?? 0;
    byId.set(id, entry);
  }

  const plan = planReleasePrune({ existingIds: [...byId.keys()], liveId, history });
  // Every release id the live pointer references must be kept.
  const referenced = new Set(liveText.match(/release-[a-z0-9]+/g) ?? []);
  for (const id of referenced) {
    if (plan.delete.includes(id)) throw new Error(`atlas/release.json references ${id}, which the plan would delete; not pruning.`);
  }

  // CIV-6370: file groups a kept (or newer, mid-upload) release serves from a pruned one stay. A kept release whose MCP
  // manifest can't be read stops the prune, so nothing it might serve is deleted.
  const reuse: Array<Record<string, string> | undefined> = [];
  for (const id of [...plan.keep, ...plan.skippedNewer]) {
    const raw = await r2Get(`${releaseMcpPrefix(id)}/manifest.json`);
    if (raw == null) { if (plan.keep.includes(id) && byId.get(id)!.keys.some(k => k.startsWith(`${releaseMcpPrefix(id)}/`))) throw new Error(`${id} has MCP files but no MCP manifest; not pruning.`); continue; }
    reuse.push((JSON.parse(raw) as SplitManifest).reuse);
  }
  const allKeys = plan.delete.flatMap(id => byId.get(id)!.keys);
  const stillServed = keysStillServed(allKeys, reuse);
  const keys = allKeys.filter(k => !stillServed.has(k));
  if (stillServed.size) console.log(`  Keeping ${stillServed.size} MCP files of pruned releases that a kept release still serves.`);
  assertDeletableKeys(keys, plan);
  const bytesById: Record<string, number> = {};
  for (const id of plan.delete) bytesById[id] = byId.get(id)!.bytes; // includes any files kept for reuse
  const deletedBytes = Object.values(bytesById).reduce((a, b) => a + b, 0);

  console.log(`Release prune: live ${liveId}, keeping ${plan.keep.join(', ')}.`);
  if (plan.skippedNewer.length) console.log(`  Skipping releases newer than live: ${plan.skippedNewer.join(', ')}`);
  for (const id of plan.delete) {
    console.log(`  ${opts.dryRun ? 'Would delete' : 'Deleting'} ${id}: ${byId.get(id)!.keys.length} files, ${(bytesById[id] / 1e9).toFixed(2)} GB`);
  }
  if (opts.dryRun || keys.length === 0) {
    console.log(opts.dryRun ? '  Dry run; nothing deleted.' : '  Nothing to prune.');
    return { plan, deletedKeys: 0, deletedBytes: 0, bytesById };
  }
  const deletedKeys = await r2DeleteKeys(keys);
  console.log(`  Deleted ${deletedKeys} files (${(deletedBytes / 1e9).toFixed(2)} GB).`);
  return { plan, deletedKeys, deletedBytes, bytesById };
}
