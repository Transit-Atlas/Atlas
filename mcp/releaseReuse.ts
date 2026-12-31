/**
 * CIV-6370: which of a release's MCP files to upload, and which file groups to take from the release before it.
 *
 * Every release used to upload its whole mcp/ tree (about 45k files) though most of it matched the release before
 * byte for byte: 87% of the bucket's writes, and most of a $40 month (Cloudflare invoice, Nov 18 to Dec 17 2026). Now a
 * group (mcpReuseGroup: an agency's folder, its history folder, its rank labels) whose every file has the same content,
 * and no file more or less, than where the release before holds it is not uploaded: the new manifest names that release
 * in `reuse`, and readers fetch the group there (urlReader). Content is judged by MD5, which R2 lists as the ETag of a
 * file sent in one piece; a file R2 lists with no such hash counts as changed. Pure: releaseMcpFiles does the R2 calls.
 *
 * CIV-7923: one changed file made its whole group count as new: on December 29, 2026 a rebuild that changed one small file an agency
 * wrote 7,074 files. A group whose joined files (its packs) are all unchanged is now shared all the same, and the manifest's `ownFiles` names
 * the files that aren't. One with a changed pack isn't: sharing would keep the old pack stored for as long as the rest is read.
 * CIV-7932: its unchanged files are named one by one in `reuse` instead, so they aren't written again and the old pack can still go.
 */
import { isPackFile, mcpHolderOf, mcpPackOf, mcpReuseGroup, type SplitManifest } from '../shared/mcpSplitStore';
import { listedHash, type BuiltFile, type ListedFile } from './uploadCheck';

/** Where an earlier release holds a file (path under mcp/): the id of the release whose folder has it, and its content hash. */
export interface HeldFile { holder: string; md5: string | null; size: number | null }
/** A release's mcp/ folder as R2 lists it, by path under mcp/. */
export type FolderListing = ReadonlyMap<string, ListedFile>;

export interface ReusePlan {
  /** Paths (under mcp/) to upload to this release's own folder. */
  send: string[];
  /** Group -> the release whose folder holds it, for the groups taken from there; and a single file's path -> its release, where that is another one (CIV-7923) or its group isn't shared (CIV-7932). */
  reuse: Record<string, string>;
  /** CIV-7923: of a reused group, the files that are not read from its holder (SplitManifest.ownFiles). */
  ownFiles: Record<string, string[]>;
  /** Files not uploaded: those in reused groups plus those this release's own folder already holds as built. */
  kept: number;
}

/**
 * The plan for release `own`. `built`: every file this build made, by path under mcp/ (the manifest left out).
 * `earlier`: where the release this one follows serves each of its files (its own folder, or the holder its manifest's
 * reuse names), with R2's hash; empty when there is none to follow. `ownFolder`: what this release's own folder holds
 * now, by path (empty for a new release; the live release's files when the morning rebuild rewrites it in place).
 * `holderFolder`: each release's folder. `share`: whether the hosted MCP reads `ownFiles`, so a group may be shared in part (CIV-7923).
 */
export function planReuse(own: string, built: ReadonlyMap<string, BuiltFile>, earlier: ReadonlyMap<string, HeldFile>, ownFolder: FolderListing, holderFolder?: (id: string) => FolderListing, share = false): ReusePlan {
  const groups = new Map<string, string[]>();
  const loose: string[] = [];
  for (const path of built.keys()) {
    const g = mcpReuseGroup(path);
    if (g) groups.set(g, [...(groups.get(g) ?? []), path]); else loose.push(path);
  }
  const earlierByGroup = new Map<string, string[]>();
  for (const path of earlier.keys()) {
    const g = mcpReuseGroup(path);
    if (g) earlierByGroup.set(g, [...(earlierByGroup.get(g) ?? []), path]);
  }
  const sameInOwnFolder = (path: string) => { const h = ownFolder.get(path); return h != null && listedHash(h) === built.get(path)!.md5; };
  const plan: ReusePlan = { send: [], reuse: {}, ownFiles: {}, kept: 0 };
  for (const [g, paths] of groups) {
    // CIV-6257: beside a packed group's files its folder can still hold separate files from before it was packed, and packs a
    // morning rebuild replaced. Nothing reads either (the group's index names its pack), so they don't make it a changed group.
    const packed = paths.some(isPackFile);
    const before = (earlierByGroup.get(g) ?? []).filter(p => built.has(p) || !unreadBesidePack(p, packed));
    const holders = new Set(before.map(p => earlier.get(p)!.holder));
    const same = holders.size === 1 && before.length === paths.length
      && paths.every(p => { const e = earlier.get(p); return e != null && e.md5 != null && e.md5 === built.get(p)!.md5 && e.size === built.get(p)!.size; });
    const holder = [...holders][0];
    const part = holderFolder && packed ? sharedPart(own, g, paths, built, holders, holderFolder) : null;
    // Not whole when the holder has a file this build doesn't make: without `share` such a group is sent, since only `ownFiles` could hide it.
    if (same && holder !== own && !part?.own.length) { plan.reuse[g] = holder; plan.kept += paths.length; continue; }
    if (share && packed && !SHARED_WHOLE_ONLY.has(g)) {
      // Only where it saves a write: files this release's own folder already holds cost nothing where they are.
      const from = part && [...part.shared].some(p => !sameInOwnFolder(p)) ? part : null;
      if (from) { plan.reuse[g] = from.holder; plan.kept += from.shared.size; }
      const mine = new Set(from?.own);
      for (const p of paths) if (!from?.shared.has(p)) {
        const e = earlier.get(p);
        if (sameInOwnFolder(p)) plan.kept++;
        // Not in the group's holder as built, or the group has none, but in another release: that one's copy is read.
        else if (e && e.holder !== own && e.md5 != null && e.md5 === built.get(p)!.md5 && e.size === built.get(p)!.size) { plan.reuse[p] = e.holder; mine.delete(p); plan.kept++; }
        else plan.send.push(p);
      }
      if (mine.size) plan.ownFiles[g] = [...mine].map(p => p.slice(g.length + 1));
      continue;
    }
    for (const p of paths) { if (sameInOwnFolder(p)) plan.kept++; else plan.send.push(p); }
  }
  for (const p of loose) { if (sameInOwnFolder(p)) plan.kept++; else plan.send.push(p); }
  plan.send.sort();
  return plan;
}

/**
 * PLA-1303: groups shared whole or not at all. TransitStats' text bot reads the TTC's stop schedule from our storage and takes the whole folder
 * from the group's holder, so it would pair the holder's old index (each trip's days, route and sign) with today's times. Take the line out once PLA-1303 is live.
 */
export const SHARED_WHOLE_ONLY: ReadonlySet<string> = new Set(['agencies/ttc']);

/** A file in a packed group's folder that nothing reads unless the build names it: a separate file from before it was packed, or a replaced pack. */
const unreadBesidePack = (path: string, packed: boolean): boolean => packed && (isPackFile(path) || mcpPackOf(path) != null);

/**
 * What a group with a changed file can still take from one of the releases that serve it now: the one holding most of it as built, every pack among
 * it. Or one that holds no pack but those built (CIV-7932): a release that wrote only the changed files, so sharing keeps no old pack stored.
 */
function sharedPart(own: string, g: string, paths: readonly string[], built: ReadonlyMap<string, BuiltFile>, holders: ReadonlySet<string>, folderOf: (id: string) => FolderListing): { holder: string; shared: Set<string>; own: string[] } | null {
  let best: { holder: string; shared: Set<string>; own: string[] } | null = null;
  for (const holder of holders) {
    if (holder === own) continue;
    const folder = folderOf(holder);
    const shared = new Set(paths.filter(p => { const h = folder.get(p); return h != null && listedHash(h) === built.get(p)!.md5 && h.size === built.get(p)!.size; }));
    const oldPack = [...folder.keys()].some(p => p.startsWith(`${g}/`) && isPackFile(p) && !built.has(p));
    if ((oldPack && paths.some(p => isPackFile(p) && !shared.has(p))) || shared.size <= (best?.shared.size ?? 0)) continue;
    // One the holder has and this build doesn't make must read as missing, not as the holder's.
    const gone = [...folder.keys()].filter(p => p.startsWith(`${g}/`) && !built.has(p) && !unreadBesidePack(p, true));
    best = { holder, shared, own: [...paths.filter(p => !shared.has(p)), ...gone].sort() };
  }
  return best;
}

/**
 * The order to upload in, a batch at a time. Packs first, so an index never names one that isn't up. Last, once everything else is up, the files the
 * live release `now` serves from its own folder in a group it shares: overwriting one shows at once, while the rest of its group still comes from the
 * holder until the new manifest. Everything before that batch can stop half way and change nothing in such a group (CIV-7923).
 */
export function uploadBatches(releaseId: string, send: readonly string[], now: SplitManifest | null): { first: string[][]; last: string[] } {
  const partly = new Set(Object.keys(now?.reuse ?? {}).map(k => mcpReuseGroup(k) ?? k)); // a group's own name, or that of a file named alone (CIV-7932)
  const shown = (p: string) => now?.releaseId === releaseId && partly.has(mcpReuseGroup(p) ?? '') && !mcpHolderOf(now, p);
  const rest = send.filter(p => !isPackFile(p));
  return { first: [send.filter(isPackFile), rest.filter(p => !shown(p))], last: rest.filter(shown) };
}

/** The manifest a release is served by, once its files are up and checked: as built, with where the plan says its files are read from. */
export function servedManifest(built: SplitManifest, plan: Pick<ReusePlan, 'reuse' | 'ownFiles'>, cacheSeconds: number): SplitManifest {
  // An earlier try of --upload-built may have left its own lists here, which this one didn't check.
  const { reuse: _earlier, ownFiles: _own, ...manifest } = built, some = (o: object) => Object.keys(o).length > 0;
  return { ...manifest, cacheSeconds, ...(some(plan.reuse) ? { reuse: plan.reuse } : {}), ...(some(plan.ownFiles) ? { ownFiles: plan.ownFiles } : {}) };
}

/** The part of a manifest, or of a plan, that says where files are read from. */
export type Served = Pick<SplitManifest, 'reuse' | 'ownFiles'>;

/**
 * Where the release `releaseId` serves each of its MCP files: its own folder's listing, with each group its manifest's
 * `reuse` names read from that holder's listing instead, its `ownFiles` apart. `listing(id)` gives a release's mcp/ folder by path with R2's
 * hash; a group whose holder lists none of its files is left out (so it is uploaded again, never served missing).
 */
export function servedFiles(releaseId: string, from: Served | null | undefined, listing: (id: string) => FolderListing): Map<string, HeldFile> {
  const served = new Map<string, HeldFile>();
  for (const [path, f] of listing(releaseId)) {
    if (!mcpHolderOf(from, path)) served.set(path, { holder: releaseId, md5: listedHash(f), size: f.size });
  }
  for (const holder of reuseHolders(from)) {
    for (const [path, f] of listing(holder)) if (mcpHolderOf(from, path) === holder) served.set(path, { holder, md5: listedHash(f), size: f.size });
  }
  return served;
}

/** Each built file not served as built once the plan is done (own folder or the holder `reuse` names), and each file served from a holder that this build doesn't make, as "path: why". */
export function servedProblems(own: string, built: ReadonlyMap<string, BuiltFile>, from: Served, listing: (id: string) => FolderListing): string[] {
  const served = servedFiles(own, from, listing);
  const problems: string[] = [];
  for (const [path, file] of built) {
    const s = served.get(path);
    if (!s) problems.push(`${path}: not in ${own} or a release it reuses`);
    else if (s.size !== file.size) problems.push(`${path}: ${s.size} bytes in ${s.holder}, ${file.size} built`);
    else if (s.md5 !== null && s.md5 !== file.md5) problems.push(`${path}: other content in ${s.holder} than built`);
  }
  const packed = new Set([...built.keys()].filter(isPackFile).map(mcpReuseGroup));
  for (const [path, s] of served) if (s.holder !== own && !built.has(path) && !unreadBesidePack(path, packed.has(mcpReuseGroup(path)))) problems.push(`${path}: read from ${s.holder}, not built`);
  return problems.sort();
}

/** The release ids a release's MCP manifest needs kept: those its `reuse` names. */
export const reuseHolders = (manifest: Served | null | undefined): string[] => [...new Set(Object.values(manifest?.reuse ?? {}))];
