/**
 * CIV-6370 fix 3: packs a split release folder in place, as a release publishes it: each agency's per-route files (rows,
 * timetable shards, History routes) go into one pack file per agency (shared/mcpSplitStore mcpPackOf), and the manifest
 * says `packs`. Every packed file is then read back through folderReader (the local server's and the gate's reader) and
 * must equal the file as built, or it throws. The release step and the MCP gate both use it, so the gate's pinned answers
 * are read from the layout the hosted MCP reads.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { mcpPackOf, packFiles, splitPaths, type SplitManifest } from '../shared/mcpSplitStore';
import { folderReader } from './folderReader';

/** The part of a pack file's name that follows its content. */
export const packHash = (text: string) => createHash('md5').update(text).digest('hex').slice(0, 16);

export async function packFolder(out: string): Promise<{ before: number; after: number; packed: number }> {
  const logical: Array<[string, string]> = [];
  const collect = (dir: string) => { for (const name of readdirSync(dir)) { const p = join(dir, name); if (statSync(p).isDirectory()) collect(p); else logical.push([relative(out, p), readFileSync(p, 'utf8')]); } };
  collect(out);
  const packed = packFiles(logical, packHash);
  for (const [path] of logical) if (mcpPackOf(path)) rmSync(join(out, path));
  for (const [path, text] of packed) { mkdirSync(dirname(join(out, path)), { recursive: true }); writeFileSync(join(out, path), text); }
  const manifestPath = join(out, splitPaths.manifest);
  writeFileSync(manifestPath, JSON.stringify({ ...(JSON.parse(readFileSync(manifestPath, 'utf8')) as SplitManifest), packs: true } satisfies SplitManifest));
  const read = folderReader(out);
  let checked = 0;
  for (const [path, text] of logical) {
    if (!mcpPackOf(path)) continue;
    if (JSON.stringify(await read(path)) !== JSON.stringify(JSON.parse(text))) throw new Error(`Packed ${path} does not read back as built.`);
    checked++;
  }
  return { before: logical.length, after: packed.length, packed: checked };
}
