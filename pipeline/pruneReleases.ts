/**
 * Delete old data releases from R2, keeping the live release plus the previous ones
 * (RELEASES_TO_KEEP in releasePrune.ts). Only ever touches atlas/releases/<id>/ keys.
 */
import { r2Get, r2ListObjects, r2ListOneLevel, r2DeleteKeys } from './r2.js';
import { RELEASE_HISTORY_KEY, releaseHistoryFromText } from '../shared/releaseHistory.js';
import { agencyKeysStillServed, assertDeletableKeys, keysStillServed, planReleasePrune, pointerReferencedIds, releaseIdOfKey, type PrunePlan } from './releasePrune.js';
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
  const history = releaseHistoryFromText(await r2Get(RELEASE_HISTORY_KEY));

  // CIV-7873: what sits directly in each release's folder first, then only the files of those that go. A paid listing covers
  // 1,000 files, and the kept releases hold most of them. A folder with no file of its own (a marker, `//`) is no release.
  const foldersIn = new Map<string, string[]>();
  for (const id of (await r2ListOneLevel('atlas/releases/')).folders) {
    const { folders, objects } = await r2ListOneLevel(`atlas/releases/${id}/`);
    if (folders.some(Boolean) || objects.some(o => releaseIdOfKey(o.key) === id)) foldersIn.set(id, folders);
  }
  const plan = planReleasePrune({ existingIds: [...foldersIn.keys()], liveId, history });
  // Every release id the live pointer references must be kept, apart from agencyReuse holders (CIV-6370), whose agency
  // files are kept below.
  const referenced = pointerReferencedIds(liveText);
  for (const id of referenced) {
    if (plan.delete.includes(id)) throw new Error(`atlas/release.json references ${id}, which the plan would delete; not pruning.`);
  }

  const byId = new Map<string, Awaited<ReturnType<typeof r2ListObjects>>>();
  for (const id of plan.delete) {
    // Anything not under atlas/releases/<id>/ is never ours to touch.
    byId.set(id, (await r2ListObjects(`atlas/releases/${id}/`)).filter(o => releaseIdOfKey(o.key) === id));
  }
  const holds = (id: string, folder: 'mcp' | 'agencies') => foldersIn.get(id)!.includes(folder);

  // CIV-6370: file groups a kept (or newer, mid-upload) release serves from a pruned one stay. A kept release whose MCP
  // manifest can't be read stops the prune, so nothing it might serve is deleted.
  const reuse: Array<Record<string, string> | undefined> = [];
  for (const id of [...plan.keep, ...plan.skippedNewer, ...plan.unlisted]) {
    const raw = await r2Get(`${releaseMcpPrefix(id)}/manifest.json`);
    if (raw == null) { if (plan.keep.includes(id) && holds(id, 'mcp')) throw new Error(`${id} has MCP files but no MCP manifest; not pruning.`); continue; }
    reuse.push((JSON.parse(raw) as SplitManifest).reuse);
  }
  // CIV-6370 phase 2: agencies a kept (or newer) release takes from a pruned one keep their files. The live pointer counts
  // too. A kept release with agency files but no manifest stops the prune; a newer one still uploading (no manifest yet)
  // keeps every agency file of the pruned releases this time, since it may name any of them once done.
  const agencyReuse: Array<Record<string, string> | undefined> = [(JSON.parse(liveText) as { agencyReuse?: Record<string, string> }).agencyReuse];
  let keepAllAgencyFiles = false;
  for (const id of [...plan.keep, ...plan.skippedNewer, ...plan.unlisted]) {
    const raw = await r2Get(`atlas/releases/${id}/manifest.json`);
    if (raw == null) {
      if (!holds(id, 'agencies')) continue;
      if (plan.keep.includes(id)) throw new Error(`${id} has agency files but no release manifest; not pruning.`);
      keepAllAgencyFiles = true;
      continue;
    }
    agencyReuse.push((JSON.parse(raw) as { agencyReuse?: Record<string, string> }).agencyReuse);
  }
  const allKeys = plan.delete.flatMap(id => byId.get(id)!.map(o => o.key));
  const stillServed = keysStillServed(allKeys, reuse);
  const agencyServed = keepAllAgencyFiles
    ? new Set(allKeys.filter(k => /^atlas\/releases\/[^/]+\/agencies\//.test(k)))
    : agencyKeysStillServed(allKeys, agencyReuse);
  const keys = allKeys.filter(k => !stillServed.has(k) && !agencyServed.has(k));
  if (stillServed.size) console.log(`  Keeping ${stillServed.size} MCP files of pruned releases that a kept release still serves.`);
  if (agencyServed.size) console.log(`  Keeping ${agencyServed.size} agency files of pruned releases that a kept${keepAllAgencyFiles ? ' or still-uploading' : ''} release may serve.`);
  assertDeletableKeys(keys, plan);
  // CIV-7875: the sizes are of the files that go, not of those kept for another release.
  const goes = new Set(keys), goingOf = (id: string) => byId.get(id)!.filter(o => goes.has(o.key));
  const bytesById: Record<string, number> = {};
  for (const id of plan.delete) bytesById[id] = goingOf(id).reduce((n, o) => n + (o.size ?? 0), 0);
  const deletedBytes = Object.values(bytesById).reduce((a, b) => a + b, 0);

  console.log(`Release prune: live ${liveId}, keeping ${plan.keep.join(', ')}.`);
  if (plan.skippedNewer.length) console.log(`  Skipping releases newer than live: ${plan.skippedNewer.join(', ')}`);
  if (plan.unlisted.length) console.log(`::warning::Not on the list of past releases, so left alone: ${plan.unlisted.join(', ')}`);
  for (const id of plan.delete) {
    const going = goingOf(id).length, stay = byId.get(id)!.length - going;
    console.log(`  ${opts.dryRun ? 'Would delete' : 'Deleting'} ${id}: ${going} files, ${(bytesById[id] / 1e9).toFixed(2)} GB${stay ? `; ${stay} stay for other releases` : ''}`);
  }
  if (opts.dryRun || keys.length === 0) {
    console.log(opts.dryRun ? '  Dry run; nothing deleted.' : '  Nothing to prune.');
    return { plan, deletedKeys: 0, deletedBytes: 0, bytesById };
  }
  const deletedKeys = await r2DeleteKeys(keys);
  console.log(`  Deleted ${deletedKeys} files (${(deletedBytes / 1e9).toFixed(2)} GB).`);
  return { plan, deletedKeys, deletedBytes, bytesById };
}
