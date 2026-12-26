/**
 * CIV-6370: which of a release's MCP files to upload, and which file groups to take from the release before it.
 *
 * Every release used to upload its whole mcp/ tree (about 45k files) though most of it matched the release before
 * byte for byte: 87% of the bucket's writes, and most of a $40 month (Cloudflare invoice, Nov 18 to Dec 17 2026). Now a
 * group (mcpReuseGroup: an agency's folder, its history folder, its rank labels) whose every file has the same content,
 * and no file more or less, than where the release before holds it is not uploaded: the new manifest names that release
 * in `reuse`, and readers fetch the group there (urlReader). Content is judged by MD5, which R2 lists as the ETag of a
 * file sent in one piece; a file R2 lists with no such hash counts as changed. Pure: releaseMcpFiles does the R2 calls.
 */
import { isPackFile, mcpPackOf, mcpReuseGroup } from '../shared/mcpSplitStore';
import { listedHash, type BuiltFile, type ListedFile } from './uploadCheck';

/** Where an earlier release holds a file (path under mcp/): the id of the release whose folder has it, and its content hash. */
export interface HeldFile { holder: string; md5: string | null; size: number | null }
/** A release's mcp/ folder as R2 lists it, by path under mcp/. */
export type FolderListing = ReadonlyMap<string, ListedFile>;

export interface ReusePlan {
  /** Paths (under mcp/) to upload to this release's own folder. */
  send: string[];
  /** Group -> the release whose folder holds it, for the groups taken whole from there. */
  reuse: Record<string, string>;
  /** Files not uploaded: those in reused groups plus those this release's own folder already holds as built. */
  kept: number;
}

/**
 * The plan for release `own`. `built`: every file this build made, by path under mcp/ (the manifest left out).
 * `earlier`: where the release this one follows serves each of its files (its own folder, or the holder its manifest's
 * reuse names), with R2's hash; empty when there is none to follow. `ownFolder`: what this release's own folder holds
 * now, by path (empty for a new release; the live release's files when the morning rebuild rewrites it in place).
 */
export function planReuse(own: string, built: ReadonlyMap<string, BuiltFile>, earlier: ReadonlyMap<string, HeldFile>, ownFolder: FolderListing): ReusePlan {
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
  const plan: ReusePlan = { send: [], reuse: {}, kept: 0 };
  for (const [g, paths] of groups) {
    // CIV-6257: beside a packed group's files its folder can still hold separate files from before it was packed, and packs a
    // morning rebuild replaced. Nothing reads either (the group's index names its pack), so they don't make it a changed group.
    const packed = paths.some(isPackFile);
    const before = (earlierByGroup.get(g) ?? []).filter(p => !packed || built.has(p) || !(isPackFile(p) || mcpPackOf(p)));
    const holders = new Set(before.map(p => earlier.get(p)!.holder));
    const same = holders.size === 1 && before.length === paths.length
      && paths.every(p => { const e = earlier.get(p); return e != null && e.md5 != null && e.md5 === built.get(p)!.md5 && e.size === built.get(p)!.size; });
    const holder = [...holders][0];
    if (same && holder !== own) { plan.reuse[g] = holder; plan.kept += paths.length; continue; }
    for (const p of paths) { if (sameInOwnFolder(p)) plan.kept++; else plan.send.push(p); }
  }
  for (const p of loose) { if (sameInOwnFolder(p)) plan.kept++; else plan.send.push(p); }
  plan.send.sort();
  return plan;
}

/**
 * Where the release `releaseId` serves each of its MCP files: its own folder's listing, with each group its manifest's
 * `reuse` names read from that holder's listing instead. `listing(id)` gives a release's mcp/ folder by path with R2's
 * hash; a group whose holder lists none of its files is left out (so it is uploaded again, never served missing).
 */
export function servedFiles(releaseId: string, reuse: Readonly<Record<string, string>> | undefined, listing: (id: string) => FolderListing): Map<string, HeldFile> {
  const served = new Map<string, HeldFile>();
  for (const [path, f] of listing(releaseId)) {
    const g = mcpReuseGroup(path);
    if (!g || !reuse?.[g]) served.set(path, { holder: releaseId, md5: listedHash(f), size: f.size });
  }
  for (const [g, holder] of Object.entries(reuse ?? {})) {
    for (const [path, f] of listing(holder)) if (mcpReuseGroup(path) === g) served.set(path, { holder, md5: listedHash(f), size: f.size });
  }
  return served;
}

/** Each built file not served as built once the plan is done (own folder or the holder `reuse` names), as "path: why". */
export function servedProblems(own: string, built: ReadonlyMap<string, BuiltFile>, reuse: Readonly<Record<string, string>>, listing: (id: string) => FolderListing): string[] {
  const served = servedFiles(own, reuse, listing);
  const problems: string[] = [];
  for (const [path, file] of built) {
    const s = served.get(path);
    if (!s) problems.push(`${path}: not in ${own} or a release it reuses`);
    else if (s.size !== file.size) problems.push(`${path}: ${s.size} bytes in ${s.holder}, ${file.size} built`);
    else if (s.md5 !== null && s.md5 !== file.md5) problems.push(`${path}: other content in ${s.holder} than built`);
  }
  return problems.sort();
}

/** The release ids a release's MCP manifest needs kept: those its `reuse` names. */
export const reuseHolders = (manifest: { reuse?: Record<string, string> } | null | undefined): string[] => [...new Set(Object.values(manifest?.reuse ?? {}))];
