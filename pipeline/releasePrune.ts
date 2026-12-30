/**
 * Release retention: which atlas/releases/<id>/ prefixes may be deleted.
 * Pure selection logic; publish-data-release and prune-releases do the R2 calls.
 */
import type { ReleaseHistoryEntry } from '../shared/releaseHistory.js';
import { mcpReuseGroup } from '../shared/mcpSplitStore.js';
import { agencySlugOfFile } from '../shared/agencyReuse.js';

/** Live release plus the previous releases kept for rollback and for clients still holding an older id. */
export const RELEASES_TO_KEEP = 3;

const RELEASE_ID = /^release-[a-z0-9]+$/;
const RELEASE_KEY = /^atlas\/releases\/(release-[a-z0-9]+)\/[^/].*$/;

/** Release ids are base36 build timestamps, so length then lexicographic order is build order. */
export function compareReleaseIds(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

export function releaseIdOfKey(key: string): string | null {
  return RELEASE_KEY.exec(key)?.[1] ?? null;
}

export interface PrunePlan {
  keep: string[];
  /** Older than the live release and not kept. */
  delete: string[];
  /** Newer than the live release (possibly mid-upload); never touched. */
  skippedNewer: string[];
  /** Newer than the oldest kept release but not on the list: a publish may have failed to add it, so it stays this time. */
  unlisted: string[];
}

/**
 * Keeps the live release plus the (keepCount - 1) releases published just before it, by history order.
 * CIV-7822: one Atlas went back past comes after the others, so the good release it went back to is kept.
 * Anything older than the oldest of those is deletable. CIV-7815: a release in between that history doesn't name is left
 * alone, since a list with a gap is how a way back was deleted. Throws (so nothing is deleted) when the live id has no
 * prefix, history doesn't name the live release, or it cannot name enough previous releases that still exist.
 */
export function planReleasePrune(args: {
  existingIds: string[];
  liveId: string;
  history: ReleaseHistoryEntry[];
  keepCount?: number;
}): PrunePlan {
  const keepCount = args.keepCount ?? RELEASES_TO_KEEP;
  const { liveId } = args;
  if (!RELEASE_ID.test(liveId)) throw new Error(`Live release id "${liveId}" is not a release id; not pruning.`);
  if (!Number.isInteger(keepCount) || keepCount < 1) throw new Error('keepCount must be a positive integer.');
  const existing = new Set(args.existingIds.filter(id => RELEASE_ID.test(id)));
  if (!existing.has(liveId)) throw new Error(`Live release ${liveId} has no objects under atlas/releases/; not pruning.`);

  const liveEntry = args.history.find(h => h.releaseId === liveId);
  if (!liveEntry) throw new Error(`The list of past releases doesn't name the live release ${liveId}; not pruning.`);
  const liveTime = Date.parse(liveEntry.generatedAt);
  const previous = [...args.history]
    .filter(h => h.releaseId !== liveId && existing.has(h.releaseId) && Date.parse(h.generatedAt) <= liveTime)
    .sort((a, b) => Number(!!b.wentBackPast) - Number(!!a.wentBackPast) || Date.parse(a.generatedAt) - Date.parse(b.generatedAt))
    .map(h => h.releaseId)
    .slice(-(keepCount - 1));
  if (previous.length < keepCount - 1) {
    throw new Error(`History names only ${previous.length} earlier releases still in R2 (need ${keepCount - 1}); not pruning.`);
  }
  const keep = [...previous, liveId];
  const keepSet = new Set(keep);
  const plan: PrunePlan = { keep, delete: [], skippedNewer: [], unlisted: [] };
  const listed = new Set(args.history.map(h => h.releaseId));
  const oldestKept = [...keep].sort(compareReleaseIds)[0];
  for (const id of [...existing].sort(compareReleaseIds)) {
    if (keepSet.has(id)) continue;
    if (compareReleaseIds(id, liveId) > 0) plan.skippedNewer.push(id);
    else if (!listed.has(id) && compareReleaseIds(id, oldestKept) > 0) plan.unlisted.push(id);
    else plan.delete.push(id);
  }
  return plan;
}

/** Final gate on the exact keys to delete: each must sit under atlas/releases/<id>/ for a planned id. */
export function assertDeletableKeys(keys: string[], plan: PrunePlan): void {
  const allowed = new Set(plan.delete);
  const kept = new Set(plan.keep);
  for (const key of keys) {
    const id = releaseIdOfKey(key);
    if (!id || !allowed.has(id) || kept.has(id)) throw new Error(`Refusing to delete ${key}: not inside a prunable release prefix.`);
  }
}

/**
 * CIV-6370: the keys of pruned releases that a kept release still serves. A release's MCP manifest names, in `reuse`, the
 * earlier release that holds each unchanged file group (shared/mcpSplitStore.ts mcpReuseGroup), so that group's files stay
 * when the rest of their release goes. CIV-7923: it may name a single file the same way, by its path. `reuse` is each kept (or newer) release's MCP manifest's map, group -> holder id.
 */
export function keysStillServed(keys: string[], reuse: ReadonlyArray<Readonly<Record<string, string>> | undefined>): Set<string> {
  const served = new Set<string>();
  for (const map of reuse) for (const [group, holder] of Object.entries(map ?? {})) served.add(`${holder}\u0000${group}`);
  const kept = new Set<string>();
  for (const key of keys) {
    const id = releaseIdOfKey(key);
    const m = id ? /^atlas\/releases\/[^/]+\/mcp\/(.+)$/.exec(key) : null;
    const group = m ? mcpReuseGroup(m[1]) : null;
    if (id && group && (served.has(`${id}\u0000${group}`) || served.has(`${id}\u0000${m![1]}`))) kept.add(key);
  }
  return kept;
}

/**
 * CIV-6370 phase 2: the agency files of pruned releases that a kept (or newer) release still serves. A release manifest's
 * `agencyReuse` names the earlier release whose agencies/ folder holds each unchanged agency (shared/agencyReuse.ts), so
 * that agency's files stay when the rest of their release goes. `agencyReuse` is each such manifest's map, slug -> holder.
 */
export function agencyKeysStillServed(keys: string[], agencyReuse: ReadonlyArray<Readonly<Record<string, string>> | undefined>): Set<string> {
  const served = new Set<string>();
  for (const map of agencyReuse) for (const [slug, holder] of Object.entries(map ?? {})) served.add(`${holder}\u0000${slug}`);
  const kept = new Set<string>();
  for (const key of keys) {
    const id = releaseIdOfKey(key);
    const m = id ? /^atlas\/releases\/[^/]+\/agencies\/([^/]+)$/.exec(key) : null;
    const slug = m ? agencySlugOfFile(m[1]) : null;
    if (id && slug && served.has(`${id}\u0000${slug}`)) kept.add(key);
  }
  return kept;
}

/** The release ids a pointer's text names, apart from those only its agencyReuse names (their files are kept by slug). */
export function pointerReferencedIds(pointerText: string): Set<string> {
  const pointer = JSON.parse(pointerText) as Record<string, unknown>;
  const { agencyReuse: _reuse, ...rest } = pointer;
  return new Set(JSON.stringify(rest).match(/release-[a-z0-9]+/g) ?? []);
}
