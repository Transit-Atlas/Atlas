/**
 * CIV-6370 fix 3: packs a split release folder in place, as a release publishes it: each agency's per-route files (rows,
 * timetable shards, History routes) go into one pack file per agency (shared/mcpSplitStore mcpPackOf), and the manifest
 * says `packs`. `compress` (pipeline/compressedFiles' `compressed`) stores each file in a pack compressed (CIV-7969); passed in, as that
 * module brings storage code the site's build doesn't have. Every packed file is then read back through folderReader (the local server's
 * and the gate's reader) and must equal the file as built, or it throws. The release step and the MCP gate both use it, so the gate's pinned answers
 * are read from the layout the hosted MCP reads.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { isPackFile, mcpPackOf, packFiles, splitPaths, type SplitManifest } from '../shared/mcpSplitStore';
import { folderReader } from './folderReader';

/** The part of a pack file's name that follows its content. */
export const packHash = (content: string | Uint8Array) => createHash('md5').update(content).digest('hex');

/** One pack at a time (CIV-7610): with every file held at once, a release's 44,600 files ran past Node's 4 GB limit on GitHub's machines. */
export async function packFolder(out: string, compress: ((text: string) => Uint8Array) | null = null): Promise<{ before: number; after: number; packed: number; /** The packs' size, and what their files take unpacked. */ packBytes: number; plainBytes: number }> {
  const members = new Map<string, string[]>(); // each pack's files, by path
  let loose = 0;
  const collect = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) { collect(p); continue; }
      const path = relative(out, p), pack = mcpPackOf(path)?.pack;
      if (!pack) loose++;
      else (members.get(pack) ?? members.set(pack, []).get(pack)!).push(path);
    }
  };
  collect(out);
  // Said first, since the reader below follows it. A pack that fails throws, so a folder half done is never uploaded.
  const manifestPath = join(out, splitPaths.manifest);
  writeFileSync(manifestPath, JSON.stringify({ ...(JSON.parse(readFileSync(manifestPath, 'utf8')) as SplitManifest), packs: true } satisfies SplitManifest));
  const read = folderReader(out);
  let packed = 0, written = 0, packBytes = 0, plainBytes = 0;
  for (const paths of members.values()) {
    const files = paths.map(path => [path, readFileSync(join(out, path), 'utf8')] as const);
    const packs = packFiles<string | Uint8Array>(files, packHash, compress);
    for (const path of paths) { plainBytes += statSync(join(out, path)).size; rmSync(join(out, path)); }
    for (const [path, content] of packs) {
      mkdirSync(dirname(join(out, path)), { recursive: true });
      writeFileSync(join(out, path), content);
      if (isPackFile(path)) packBytes += statSync(join(out, path)).size;
    }
    for (const [path, text] of files) if (JSON.stringify(await read(path)) !== JSON.stringify(JSON.parse(text))) throw new Error(`Packed ${path} does not read back as built.`);
    packed += files.length;
    written += packs.length;
  }
  return { before: loose + packed, after: loose + written, packed, packBytes, plainBytes };
}
