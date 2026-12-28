/**
 * Retention for the content-addressed search index files under atlas/search/ (CIV-1056). They are
 * shared between releases, so they are kept by reference, not by release: a file stays while any
 * release still in R2 names it (index.json -> route splits, and pages -> stop splits), which ties it to the release
 * retention in releasePrune.ts. Pure selection logic; pruneSearchIndex does the R2 calls.
 */
import { compareReleaseIds, releaseIdOfKey } from './releasePrune.js';
import { RELEASE_POINTER_KEY, releasePrefixOf } from '../shared/rules/paths.js';
import {
  SEARCH_CONTENT_PREFIX,
  searchIndexKey,
  searchPageKey,
  searchRouteSplitKey,
  searchStopsKey,
  type SearchIndexFile,
  type SearchPageFile,
} from '../shared/searchIndex.js';

/** A file newer than this is never deleted: a build uploads its splits before its index.json names them. */
export const SEARCH_PRUNE_GRACE_MS = 24 * 60 * 60 * 1000;

const CONTENT_KEY = new RegExp(`^${SEARCH_CONTENT_PREFIX}/(pages|routes|stops)/[0-9a-f]{16}\\.json$`);

export interface SearchObject {
  key: string;
  lastModified: Date | null;
  size: number | null;
}

export interface SearchPrunePlan {
  keep: string[];
  delete: string[];
  /** Unreferenced but too new to delete. */
  recent: string[];
  /** Under atlas/search/ but not a content-addressed file; never touched. */
  foreign: string[];
}

/** Every content key one release's index names: its route splits, its pages, and every stop split those pages name. */
export function referencedSearchKeys(index: SearchIndexFile, pages: ReadonlyMap<string, SearchPageFile>): string[] {
  const keys = Object.values(index.routes ?? {}).map(searchRouteSplitKey);
  for (const hash of Object.values(index.pages)) {
    keys.push(searchPageKey(hash));
    const page = pages.get(hash);
    if (!page) throw new Error(`Search page ${hash} is named by an index but could not be read; not pruning.`);
    for (const [splitHash] of Object.values(page)) keys.push(searchStopsKey(splitHash));
  }
  return keys;
}

export function planSearchPrune(args: {
  objects: SearchObject[];
  referenced: ReadonlySet<string>;
  now: number;
  graceMs?: number;
}): SearchPrunePlan {
  const grace = args.graceMs ?? SEARCH_PRUNE_GRACE_MS;
  const plan: SearchPrunePlan = { keep: [], delete: [], recent: [], foreign: [] };
  for (const obj of [...args.objects].sort((a, b) => a.key.localeCompare(b.key))) {
    if (!CONTENT_KEY.test(obj.key)) plan.foreign.push(obj.key);
    else if (args.referenced.has(obj.key)) plan.keep.push(obj.key);
    // An unknown upload time counts as new.
    else if (!obj.lastModified || args.now - obj.lastModified.getTime() < grace) plan.recent.push(obj.key);
    else plan.delete.push(obj.key);
  }
  return plan;
}

/** Final gate on the exact keys to delete. */
export function assertDeletableSearchKeys(keys: string[], plan: SearchPrunePlan): void {
  const allowed = new Set(plan.delete);
  for (const key of keys) {
    if (!allowed.has(key) || !CONTENT_KEY.test(key)) throw new Error(`Refusing to delete ${key}: not an unreferenced search file.`);
  }
}

export interface SearchPruneIo {
  getText: (key: string) => Promise<string | null>;
  listObjects: (prefix: string) => Promise<SearchObject[]>;
  /** What sits right under a prefix, without listing its folders (r2ListOneLevel). */
  listLevel: (prefix: string) => Promise<{ folders: string[]; objects: unknown[] }>;
  deleteKeys: (keys: string[]) => Promise<number>;
  now?: () => number;
  log?: (line: string) => void;
}

/** A list of files to delete that somebody has read (CIV-7193), with the releases in storage when it was made. */
export interface ReadList { files: ReadonlySet<string>; releases: ReadonlySet<string> }
export function parseReadList(text: string): ReadList {
  const rows = text.split('\n').filter(Boolean).map(line => line.split('\t'));
  const list = { files: new Set(rows.filter(r => r[0] !== 'release').map(r => r[1])), releases: new Set(rows.filter(r => r[0] === 'release').map(r => r[1])) };
  if (!list.files.size || !list.releases.size) throw new Error('The list that was read names no file or no release.');
  return list;
}

/** Every search file a release in storage names. Throws when that can't be known for one of them. */
async function namedByReleases(io: SearchPruneIo, log: (line: string) => void) {
  const liveText = await io.getText(RELEASE_POINTER_KEY);
  const liveId = liveText ? (JSON.parse(liveText) as { releaseId?: string }).releaseId : undefined;
  if (!liveId) throw new Error('atlas/release.json is missing or has no releaseId; not pruning search files.');

  // Every release still in R2 (the live one, those kept for rollback, and any newer unpublished upload).
  const releaseIds = new Set<string>();
  // CIV-7193: the folders' names only. Listing every file in them took a billed list for each 1,000.
  for (const folder of (await io.listLevel('atlas/releases/')).folders) {
    const id = releaseIdOfKey(`atlas/releases/${folder}/-`);
    // Not a release's name: it could hold one that names search files.
    if (!id) throw new Error(`atlas/releases/${folder}/ is not a release's folder; not pruning search files.`);
    releaseIds.add(id);
  }
  if (!releaseIds.has(liveId)) throw new Error(`Live release ${liveId} has no objects under atlas/releases/; not pruning search files.`);

  const referenced = new Set<string>();
  const withIndex: string[] = [];
  for (const id of [...releaseIds].sort(compareReleaseIds)) {
    const indexText = await io.getText(searchIndexKey(releasePrefixOf({ releaseId: id })));
    if (!indexText) {
      if (id === liveId) throw new Error(`Live release ${liveId} has no search index; not pruning search files.`);
      // CIV-6370: a pruned release keeps the agency and MCP files a later one still uses, in folders. Files right under it (its map, its
      // manifest) mean one that could be gone back to, or an upload that broke off.
      const { objects } = await io.listLevel(`atlas/releases/${id}/`);
      if (objects.length) throw new Error(`Release ${id} has map files but no search index; not pruning search files.`);
      log(`  ${id}: only files a later release uses; it names no search file.`);
      continue;
    }
    const index = JSON.parse(indexText) as SearchIndexFile;
    const pages = new Map<string, SearchPageFile>();
    for (const hash of Object.values(index.pages)) {
      const pageText = await io.getText(searchPageKey(hash));
      if (pageText) pages.set(hash, JSON.parse(pageText) as SearchPageFile);
    }
    const names = new Set(referencedSearchKeys(index, pages));
    for (const key of names) referenced.add(key);
    log(`  ${id}${id === liveId ? ' (live)' : ''}: names ${names.size} search files.`);
    withIndex.push(id);
  }
  return { referenced, liveId, releases: [...releaseIds], withIndex: withIndex.length };
}

/**
 * Plan (and with dryRun false, run) the search prune. Refuses, deleting nothing, when the live
 * release has no search index, any index or page it names cannot be read, another release with map files has no index, or a file
 * a release names isn't there. With `only`, nothing outside that list goes, and nothing
 * at all once a release has gone up since.
 */
export async function pruneSearchIndex(opts: { dryRun: boolean; only?: ReadList; /** Told what goes, before anything does. */ onPlan?: (list: string) => void }, io: SearchPruneIo): Promise<SearchPrunePlan & { deleted: number; deleteBytes: number }> {
  const log = io.log ?? console.log;
  const { referenced, liveId, releases, withIndex } = await namedByReleases(io, log);

  const unlisted = opts.only ? releases.filter(id => !opts.only!.releases.has(id)) : [];
  if (unlisted.length) throw new Error(`${unlisted.join(', ')} went up after the list was made; not pruning search files. Make a new list and have it read.`);

  const objects = await io.listObjects(`${SEARCH_CONTENT_PREFIX}/`);
  const plan = planSearchPrune({ objects, referenced, now: (io.now ?? Date.now)() });
  const sizeOf = new Map(objects.map(o => [o.key, o.size ?? 0]));
  const missing = [...referenced].filter(key => !sizeOf.has(key)).length;
  if (missing) throw new Error(`${missing} search files a release names are not in storage; not pruning search files.`);
  if (opts.only) {
    const unread = plan.delete.filter(key => !opts.only!.files.has(key));
    plan.delete = plan.delete.filter(key => opts.only!.files.has(key));
    log(`  ${opts.only.files.size} files on the list that was read: ${plan.delete.length} still named by no release; ${unread.length} more are unused but not on it, so they stay.`);
  }
  const deleteBytes = plan.delete.reduce((sum, key) => sum + (sizeOf.get(key) ?? 0), 0);
  log(`Search prune: ${withIndex} of ${releases.length} releases in R2 have a search index (live ${liveId}).`);
  log(`  ${objects.length} files under ${SEARCH_CONTENT_PREFIX}/: keep ${plan.keep.length}, ${opts.dryRun ? 'would delete' : 'delete'} ${plan.delete.length} (${(deleteBytes / 1e6).toFixed(1)} MB), too new ${plan.recent.length}, not ours ${plan.foreign.length}.`);
  opts.onPlan?.([...releases.map(id => `release\t${id}\n`), ...plan.delete.map(key => `${sizeOf.get(key) ?? 0}\t${key}\n`)].join(''));
  if (opts.dryRun || plan.delete.length === 0) {
    log(opts.dryRun ? '  Dry run; nothing deleted.' : '  Nothing to prune.');
    return { ...plan, deleted: 0, deleteBytes };
  }
  assertDeletableSearchKeys(plan.delete, plan);
  const deleted = await io.deleteKeys(plan.delete);
  log(`  Deleted ${deleted} search files.`);
  // A release uploaded meanwhile (by hand: the cloud's own uploads wait in the same queue) skipped files it saw here.
  const now = await namedByReleases(io, () => {}).catch((error: Error) => { throw new Error(`After the prune, a release's search files can't be read: ${error.message} Upload its search index again.`); });
  const left = new Set((await io.listObjects(`${SEARCH_CONTENT_PREFIX}/`)).map(o => o.key));
  const gone = [...now.referenced].filter(key => !left.has(key));
  if (gone.length) throw new Error(`${gone.length} search files a release names are gone. After the prune, ${gone.filter(key => plan.delete.includes(key)).length} of them just deleted. Upload that release's search index again.`);
  return { ...plan, deleted, deleteBytes };
}
