/**
 * CIV-7610: a refresh sends each agency's files as that agency finishes, since the next release uses them even when this one fails. A file
 * whose bytes match the stored one isn't sent again: R2 gives the MD5 of a file sent in one piece. Size and date never count, and when the
 * stored files can't be listed, every file is sent.
 *
 * One exception: a stored file older than the last rebuild's (REBUILD_MADE_KEY) is sent even if it matches. That rebuild may still be
 * finished, days later, and its copy to top-level leaves alone only files written after its own were made (promoteRunArtifacts).
 */
import type { R2ObjectInfo } from './r2.js';
import { storedFingerprints } from './compressedFiles.js';
import { REBUILD_MADE_KEY } from './runArtifacts.js';

export interface StoredFiles {
  /** The top-level files (atlas/<name>.json). */
  listTopLevel(): Promise<R2ObjectInfo[]>;
  put(key: string, body: string): Promise<unknown>;
}

export function unchangedSkipper(store: StoredFiles, warn: (line: string) => void = console.warn) {
  let sent = 0, same = 0;
  let stored: Promise<Map<string, string>> | null = null;
  /** The fingerprint of each top-level file that may be left alone. */
  const load = async (): Promise<Map<string, string>> => {
    try {
      const top = await store.listTopLevel();
      const rebuilt = top.find(o => o.key === REBUILD_MADE_KEY);
      const since = rebuilt ? rebuilt.lastModified?.getTime() ?? Infinity : 0;
      return new Map(top.flatMap(o => (o.etag && o.lastModified && o.lastModified.getTime() > since ? [[o.key, o.etag] as const] : [])));
    } catch (err) {
      warn(`  [warn] the stored files could not be listed, so every file is sent: ${err instanceof Error ? err.message : err}`);
      return new Map();
    }
  };
  return {
    async put(key: string, body: string): Promise<void> {
      const files = await (stored ??= load());
      const there = files.get(key);
      if (there) for (const print of storedFingerprints(body)) if (print === there) { same++; return; }
      files.delete(key); // whatever happens to this write, the listing no longer says what is stored
      await store.put(key, body);
      sent++;
    },
    counts: () => ({ sent, same }),
  };
}
