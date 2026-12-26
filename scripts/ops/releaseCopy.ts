/**
 * CIV-7613: one copy of a release's files, shared by every cloud job. On December 25, 44 jobs each read the same 14,000 or so
 * MCP files again, 603,001 billed reads. A job keeps each release file it reads (cloud-job-share.sh hands them to later jobs
 * as an artifact), and a later job answers from those instead of R2.
 *
 * A kept file is used only while R2's own listing gives that key the same ETag, and only if its bytes still hash to it. So a
 * copy can't answer for another release, for a file rewritten since, or with bytes R2 never served. The ETag of a file sent in
 * one piece is its MD5; one sent in several (100 MB and over) has no such check and is always read from R2.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { listedHash, MCP_FILE_CACHE_SECONDS } from '../../mcp/uploadCheck.js';
import { isPackFile, splitPaths } from '../../shared/mcpSplitStore.js';
import { releaseAgenciesPrefix, releaseMcpPrefix } from '../../shared/rules/paths.js';
import type { StoredObject } from './cloudJobData.js';

export const SHARED_FILES = 'cloud-job-release-files';
/** Reads of one folder before its listing and the shared files are fetched: a job after a few files costs less without them. */
export const LIST_AFTER = 25;
/** The most earlier jobs' files one job fetches. */
const MOST_PARTS = 8;
/** A folder counts as covered with this share of its files at hand, so no more earlier jobs' files are fetched for it. */
const COVERED = 0.98;

const FOLDERS = [releaseMcpPrefix, releaseAgenciesPrefix].map(folder => new RegExp(`^${folder('[^/]+')}(?=/)`));
/** The release folder a key is in (its MCP files or its agencies' files): the only files kept. All are on the public address already. */
export const releaseFolderOf = (key: string): string | null => FOLDERS.map(rule => rule.exec(key)?.[0]).find(Boolean) ?? null;

/** An ETag that is the file's MD5; null for a file sent in several pieces. */
const md5Of = (etag: string | null | undefined): string | null => listedHash({ size: null, etag: etag?.replace(/"/g, '') });

export interface KeptFile extends StoredObject { file: string; size: number }
interface Entry { key: string; md5: string; ContentType?: string; ContentEncoding?: string }
/** An earlier job's files: `load` puts them in the folder it is given. */
export interface Part { load(into: string): Promise<void> }

export interface CopySource {
  /** Holds `new` (what this job read) and `shared` (what earlier jobs did). */
  dir: string;
  /** Every key in a folder with its ETag, as R2 has it now. */
  list(folder: string): Promise<Map<string, string>>;
  /** When a file was last written; null when it isn't there. */
  written(key: string): Promise<string | null>;
  /** Earlier jobs' files, newest first. */
  parts(): Promise<Part[]>;
  /** Saves a whole file from R2. */
  download(key: string, to: string): Promise<StoredObject>;
  now?(): number;
  warn?(text: string): void;
}

export function releaseCopy({ dir, list, written, parts, download, now = Date.now, warn = console.error }: CopySource) {
  const own = join(dir, 'new'), shared = join(dir, 'shared');
  for (const d of [own, shared]) mkdirSync(d, { recursive: true });
  const index = new Map<string, KeptFile>(); // by key and MD5
  const packs = new Map<string, KeptFile>(), pending = new Map<string, Promise<KeptFile>>(), checked = new Set<string>();
  const at = (key: string, md5: string) => `${key}\n${md5}`;
  let answered = 0, downloads = 0;

  const loadedIndexes = new Set<string>();
  function readIndexes() {
    for (const name of readdirSync(shared).filter(n => /^index-.*\.jsonl$/.test(n) && !loadedIndexes.has(n))) {
      loadedIndexes.add(name);
      for (const line of readFileSync(join(shared, name), 'utf8').split('\n')) {
        let e: Entry;
        try { e = JSON.parse(line) as Entry; } catch { continue; } // the blank last line, or one cut short
        const file = md5Of(e.md5) && join(shared, e.md5);
        if (!file || !releaseFolderOf(e.key) || !existsSync(file) || index.has(at(e.key, e.md5))) continue;
        index.set(at(e.key, e.md5), { file, size: statSync(file).size, ETag: `"${e.md5}"`, ContentType: e.ContentType, ContentEncoding: e.ContentEncoding });
      }
    }
  }

  let waiting: Promise<Part[]> | null = null, turn: Promise<void> = Promise.resolve();
  /** Fetches earlier jobs' files, newest first, until the folder is covered. One folder at a time. */
  function cover(etags: Map<string, string>): Promise<void> {
    turn = turn.then(async () => {
      const left = await (waiting ??= parts().then(all => all.slice(0, MOST_PARTS)));
      const covered = () => [...etags].filter(([key, etag]) => index.has(at(key, md5Of(etag) ?? ''))).length >= etags.size * COVERED;
      while (left.length && !covered()) {
        const part = left.shift()!;
        await part.load(shared).catch(error => warn(`an earlier job's files were not read: ${String(error)}`));
        readIndexes();
      }
    }).catch(error => warn(`no shared files: ${String(error)}`));
    return turn;
  }

  interface Folder { reads: number; stamp?: string | null; checkedAt: number; etags: Promise<Map<string, string> | null> | null }
  const folders = new Map<string, Folder>();
  /** The folder's ETags; null while it has few reads, or when R2 can't list it (every read then goes to R2, as without a copy). */
  function etagsOf(folder: string): Promise<Map<string, string> | null> {
    const f = folders.get(folder) ?? { reads: 0, checkedAt: 0, etags: null };
    folders.set(folder, f);
    if (++f.reads <= LIST_AFTER) return Promise.resolve(null);
    const fresh = f.etags && now() - f.checkedAt < MCP_FILE_CACHE_SECONDS * 1000;
    if (fresh) return f.etags!;
    // The morning deploy rewrites the live release's MCP files in place, its manifest last. So the manifest is asked for as
    // often as the public address would refresh a file, and a newer one means a new listing.
    const before = f.etags;
    f.checkedAt = now();
    return f.etags = (async () => {
      const stamp = await written(`${folder}/${splitPaths.manifest}`), last = await before;
      if (last && stamp === f.stamp) return last;
      f.stamp = stamp;
      const etags = await list(folder);
      await cover(etags);
      return etags;
    })().catch(error => { warn(`${folder} was not listed: ${String(error)}`); return null; });
  }

  const intact = async (kept: KeptFile): Promise<boolean> => {
    if (checked.has(kept.file)) return true;
    const right = createHash('md5').update(await readFile(kept.file)).digest('hex') === md5Of(kept.ETag);
    if (right) checked.add(kept.file);
    return right;
  };

  async function fetchFile(key: string): Promise<KeptFile> {
    const part = join(own, `${downloads++}.part`), { ContentLength, ContentType, ContentEncoding, ETag } = await download(key, part);
    const { size } = statSync(part);
    if (ContentLength !== undefined && size !== ContentLength) throw new Error(`downloaded ${size} of ${ContentLength} bytes`);
    const kept: KeptFile = { file: part, size, ContentType, ContentEncoding, ETag }, md5 = md5Of(ETag);
    if (md5 && releaseFolderOf(key) && await intact(kept)) {
      kept.file = join(own, md5);
      renameSync(part, kept.file);
      checked.add(kept.file);
      index.set(at(key, md5), kept);
      appendFileSync(join(own, 'index.jsonl'), `${JSON.stringify({ key, md5, ContentType, ContentEncoding } satisfies Entry)}\n`);
    }
    // A pack's name is its content (CIV-6257), so this job's own copy of one is good for as long as it runs.
    if (isPackFile(key)) packs.set(key, kept);
    return kept;
  }

  async function find(key: string): Promise<KeptFile> {
    const mine = packs.get(key);
    if (mine) return mine;
    const folder = releaseFolderOf(key), md5 = md5Of(folder && (await etagsOf(folder))?.get(key)), kept = md5 && index.get(at(key, md5));
    if (kept && await intact(kept).catch(() => false)) {
      answered++;
      if (isPackFile(key)) packs.set(key, kept);
      return kept;
    }
    return fetchFile(key);
  }

  return {
    /** A whole file, from the copy where R2 still has the same one, else from R2 and kept. Reads made together share one. */
    file(key: string): Promise<KeptFile> {
      let copy = pending.get(key);
      if (!copy) {
        copy = find(key).finally(() => pending.delete(key));
        pending.set(key, copy);
      }
      return copy;
    },
    /** How many files came from the copy instead of R2. */
    answered: () => answered,
  };
}
