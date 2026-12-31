/**
 * Local only (CIV-2186; Ryan: "the polling happens in the cloud so why is anything happening on my Mac?"): where the local
 * Live endpoints read their route analysis files (`<slug>-<route>-segments.json`, `-gaps.json`, `<slug>-agency.json`).
 *
 * - **The cloud, by default.** The daily studio-live-refresh.yml builds every recorded agency's files (TTC included) and
 *   writes them to the private Live bucket (MCP_LIVE_BUCKET) under studio-live/runs/<run>/<slug>/, naming the current run
 *   per agency in studio-live/current.json (scripts/studioLiveRun.ts). This reads that pointer and the files it names
 *   with the READ-ONLY keys from their own key file (mcp-coverage.ts mainCheckoutEnv, CIV-5732: account, read-only
 *   key pair and bucket only; the write keys never enter this process). Nothing is written to disk: files are
 *   kept in memory per run, so a new run is read once.
 * - **A folder, only when asked.** Setting LIVE_SEGMENTS_DIR (a local same-zip comparison, or the endpoint tests) reads that
 *   folder instead, as before.
 *
 * Only names found in the pointer or the folder listing are ever read; nothing from a request reaches a key or a path.
 */
import { readFile, readdir, stat } from 'fs/promises';
import { resolve } from 'path';
import { privateBucket } from './privateBucket.js';
import { agencyShows } from '../shared/agencyShows.js';
import type { StoredPart } from '../shared/storedText.js';
import { LIVE_READER_KEPT_CHARS } from '../shared/rules/live.js';
import { STUDIO_LIVE_POINTER, studioFilePlaces, studioLiveRunPrefix, type StudioLivePointer } from '../scripts/studioLiveRun.js';

export interface LiveFiles {
  /** Every file name the source has. */
  list(): Promise<string[]>;
  /** A listed file's text; null when it isn't there. */
  read(name: string): Promise<string | null>;
  /** Changes whenever the file's contents may have (its run, or its modified time): for callers' own caches. */
  stamp(name: string): Promise<string | null>;
}

/** The folder source: LIVE_SEGMENTS_DIR's files. */
export function folderLiveFiles(dir: string): LiveFiles {
  const names = () => readdir(dir).catch(() => [] as string[]);
  return {
    list: names,
    read: async name => ((await names()).includes(name) ? readFile(resolve(dir, name), 'utf8').catch(() => null) : null),
    stamp: async name => ((await names()).includes(name) ? String((await stat(resolve(dir, name))).mtimeMs) : null),
  };
}

/** How long a read pointer is trusted before it is read again (the cloud writes it once a day). */
const POINTER_TTL_MS = 5 * 60_000;

/** The file names a pointer names, each with the object key it is read from, its bytes there when joined (CIV-7705), and its run. */
export function pointerFiles(pointer: StudioLivePointer): Map<string, { key: string; run: string; part?: StoredPart }> {
  const out = new Map<string, { key: string; run: string; part?: StoredPart }>();
  for (const [slug, a] of Object.entries(pointer.agencies)) {
    if (!/^[a-z0-9-]+$/.test(slug)) continue;
    // CIV-4212: an agency whose Live analysis this process may not show (Spokane anywhere but the Mac) is left out of the
    // pointer, so a reader that runs as public never names its files, whatever else gates it.
    if (!agencyShows(slug, 'liveAnalysis')) continue;
    for (const [f, { file, part }] of studioFilePlaces(a)) if (/^[A-Za-z0-9-]+\.json$/.test(f)) out.set(f, { key: `${studioLiveRunPrefix(a.run)}${slug}/${file}`, run: a.run, ...(part ? { part } : {}) });
  }
  return out;
}

/** The cloud source over a reader of the private bucket: a whole object, or one file's bytes in a joined one. */
export function cloudLiveFiles(get: (key: string, part?: StoredPart) => Promise<string | null>, now: () => number = Date.now): LiveFiles {
  let pointer: { at: number; files: ReturnType<typeof pointerFiles> } | null = null;
  const texts = new Map<string, Promise<string | null>>();
  // CIV-6170: what is kept is capped, oldest use first out: with every TTC route analysed, keeping each file opened would
  // have passed the cloud reader's memory.
  const sizes = new Map<string, number>();
  let kept = 0;
  const drop = (key: string) => { kept -= sizes.get(key) ?? 0; sizes.delete(key); texts.delete(key); };
  const keep = (key: string, size: number) => {
    sizes.set(key, size); kept += size;
    for (const old of texts.keys()) { if (kept <= LIVE_READER_KEPT_CHARS) break; if (old !== key && sizes.has(old)) drop(old); }
  };
  const files = async () => {
    if (!pointer || now() - pointer.at > POINTER_TTL_MS) {
      const raw = await get(STUDIO_LIVE_POINTER).catch(() => null);
      pointer = { at: now(), files: raw ? pointerFiles(JSON.parse(raw) as StudioLivePointer) : new Map() };
    }
    return pointer.files;
  };
  return {
    list: async () => [...(await files()).keys()],
    read: async name => {
      const f = (await files()).get(name);
      if (!f) return null;
      const id = f.part ? `${f.key}@${f.part.offset}` : f.key;
      let t = texts.get(id);
      if (t) { texts.delete(id); texts.set(id, t); return t; } // used again: now the newest
      t = (f.part ? get(f.key, f.part) : get(f.key)).catch(() => null);
      texts.set(id, t);
      void t.then(v => { if (v == null) texts.delete(id); else keep(id, v.length); });
      return t;
    },
    stamp: async name => (await files()).get(name)?.run ?? null,
  };
}

let shared: LiveFiles | null = null;

/** Tests and the old-vs-new check: use this source in place of the cloud (null goes back to the real one). */
export function setLiveFilesSource(source: LiveFiles | null): void { shared = source; }

/** The source every local Live endpoint reads: the folder when LIVE_SEGMENTS_DIR is set, else the cloud. */
export function liveFiles(): LiveFiles {
  const dir = process.env.LIVE_SEGMENTS_DIR;
  if (dir) return folderLiveFiles(resolve(dir));
  if (shared) return shared;
  // CIV-2914: no read-only keys throws (privateBucket), never an empty source that reads as "no files built".
  const bucket = privateBucket();
  shared = cloudLiveFiles((key, part) => bucket.get(key, part));
  return shared;
}
