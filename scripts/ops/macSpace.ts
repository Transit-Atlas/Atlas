/**
 * CIV-8045 (Strategy, 2026-12-31): one line in `npm run flags` when the Mac runs low on space, or old test files have piled up, so a
 * chat zips them then. It only reads sizes: nothing is zipped or deleted here, and no job runs by itself.
 */
import { existsSync } from 'node:fs';
import { readdir, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';

const MIN_FREE_GB = 150;
const MAX_OLD_GB = 20;
const OLD_DAYS = 30;
/** Smaller files stay as they are when a folder is zipped, so they don't count here either. */
const MIN_BYTES = 100_000;
/** A zip is what an old test file becomes, so one already made never brings the line back. */
const ZIPPED = /\.(zip|gz|tgz|br|zst)$/;
/** Where test builds and reports are kept, in Atlas-worktrees. */
export const TEST_FOLDERS = ['_reports', '_dry-runs', '_keep/handoff/dryrun-files'];
/** `npm run flags` never waits longer than this for the sizes, however busy the Mac is. */
const MOST_MS = 4000;
const AT_ONCE = 32;

export interface OldFiles { bytes: number; /** False when the time ran out first: there is at least this much. */ whole: boolean }

/** The bytes of test files nobody has changed for 30 days, leaving out folders with a .keep file. */
export async function oldTestFiles(root: string, now = Date.now(), mostMs = MOST_MS): Promise<OldFiles> {
  const until = performance.now() + mostMs, old = now - OLD_DAYS * 86_400_000;
  const folders = TEST_FOLDERS.map(f => join(root, f)).filter(f => existsSync(f));
  let bytes = 0, whole = true;
  const readOne = async (folder: string): Promise<void> => {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
    if (entries.some(e => e.name === '.keep')) return;
    for (const e of entries) {
      if (e.isDirectory()) folders.push(join(folder, e.name));
      else if (e.isFile() && !ZIPPED.test(e.name)) {
        if (performance.now() > until) { whole = false; return; }
        const s = await stat(join(folder, e.name)).catch(() => null);
        if (s && s.size >= MIN_BYTES && s.mtimeMs < old) bytes += s.size;
      }
    }
  };
  while (folders.length) {
    if (performance.now() > until) { whole = false; break; }
    await Promise.all(folders.splice(0, AT_ONCE).map(readOne));
  }
  return { bytes, whole };
}

/** The line, or null while there is room and little to zip. */
export function spaceLine(freeBytes: number, old: OldFiles): string | null {
  const gb = (bytes: number) => Math.round(bytes / 1e9), free = gb(freeBytes), test = gb(old.bytes);
  const low = freeBytes < MIN_FREE_GB * 1e9, many = old.bytes > MAX_OLD_GB * 1e9;
  if (!low && !many) return null;
  const files = `${old.whole ? '' : 'at least '}${test} GB of test files unchanged for ${OLD_DAYS} days`;
  return `Mac space: ${free} GB free, ${files}. Tell the manager: Admin zips old test files (CIV-8045); deleting anything for good needs Ryan's yes.`;
}

/** The line for this machine, or null where it isn't the Mac with the test files. */
export async function macSpaceLine(root: string): Promise<string | null> {
  if (!existsSync(root)) return null;
  const [disk, old] = await Promise.all([statfs(root), oldTestFiles(root)]);
  return spaceLine(disk.bavail * disk.bsize, old);
}
