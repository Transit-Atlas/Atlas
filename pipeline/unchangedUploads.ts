/**
 * CIV-7610: a refresh sends each agency's files as that agency finishes, since the next release uses them even when this one fails. A file
 * whose bytes match the stored one isn't sent again: R2 gives the MD5 of a file sent in one piece. Size and date never count, and when the
 * stored files can't be listed, every file is sent.
 *
 * One exception: while a rebuild's newer copy still waits in atlas/runs/ for its copy to top-level, the file is sent even if it matches,
 * since that copy leaves alone only top-level files written after its own (promoteRunArtifacts).
 */
import { createHash } from 'node:crypto';
import type { R2ObjectInfo } from './r2.js';

export interface StoredFiles {
  /** The top-level files (atlas/<name>.json). */
  listTopLevel(): Promise<R2ObjectInfo[]>;
  /** Every rebuild's files (atlas/runs/<run id>/<name>.json). */
  listRuns(): Promise<R2ObjectInfo[]>;
  put(key: string, body: string): Promise<unknown>;
}

const md5 = (body: string) => createHash('md5').update(body, 'utf8').digest('hex');

export function unchangedSkipper(store: StoredFiles, warn: (line: string) => void = console.warn) {
  let sent = 0, same = 0;
  let stored: Promise<Map<string, string>> | null = null;
  /** The fingerprint of each top-level file that may be left alone. */
  const load = async (): Promise<Map<string, string>> => {
    try {
      const [top, runs] = await Promise.all([store.listTopLevel(), store.listRuns()]);
      const waiting = new Map<string, number>();
      for (const { key, lastModified } of runs) {
        const name = `atlas/${key.split('/').at(-1)}`;
        waiting.set(name, Math.max(waiting.get(name) ?? 0, lastModified?.getTime() ?? Infinity));
      }
      return new Map(top.flatMap(o => (o.etag && o.lastModified && o.lastModified.getTime() > (waiting.get(o.key) ?? 0) ? [[o.key, o.etag] as const] : [])));
    } catch (err) {
      warn(`  [warn] the stored files could not be listed, so every file is sent: ${err instanceof Error ? err.message : err}`);
      return new Map();
    }
  };
  return {
    async put(key: string, body: string): Promise<void> {
      const files = await (stored ??= load());
      if (files.get(key) === md5(body)) { same++; return; }
      files.delete(key); // whatever happens to this write, the listing no longer says what is stored
      await store.put(key, body);
      sent++;
    },
    counts: () => ({ sent, same }),
  };
}
