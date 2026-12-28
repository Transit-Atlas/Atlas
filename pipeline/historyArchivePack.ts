/**
 * CIV-7818: build-history read every History file in the private archive, about 28,600 paid reads and 9 to 32 minutes in every
 * data release, though almost none had changed. One packed copy of them now sits beside them (HISTORY_PACK_KEY), and a build
 * reads from storage only the files the copy lacks.
 *
 * A packed file is used only while storage's own listing gives its key the same ETag, and only if its bytes still hash to it (the
 * ETag of a file sent in one piece is its MD5). So a file rewritten since, a removed one or a damaged copy is never used, and a
 * missing copy only means the build reads everything, as before. The copy stays in the private archive: this repo is public, and
 * agencies that aren't shown on the site have files in it.
 */
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { r2GetArchive, r2GetArchiveBuffer, r2ListArchive, r2ListArchiveObjectsLive, r2PutArchive, type R2ObjectInfo } from './r2.js';

export const HISTORY_PACK_KEY = 'history-pack/files.jsonl.gz';

/** Where a History build reads its archive files from. */
export interface HistoryArchive {
  list(prefix: string): Promise<string[]>;
  get(key: string): Promise<string | null>;
}

/** Every file straight from storage. */
export const storageArchive: HistoryArchive = { list: prefix => r2ListArchive(prefix), get: key => r2GetArchive(key) };

export interface PackDeps {
  list(prefix: string): Promise<Pick<R2ObjectInfo, 'key' | 'etag'>[]>;
  get(key: string): Promise<string | null>;
  getPack(): Promise<Buffer | null>;
  putPack(body: Buffer): Promise<void>;
}

const r2Deps: PackDeps = {
  list: prefix => r2ListArchiveObjectsLive(prefix),
  get: key => r2GetArchive(key),
  getPack: () => r2GetArchiveBuffer(HISTORY_PACK_KEY),
  putPack: body => r2PutArchive(HISTORY_PACK_KEY, body, 'application/gzip'),
};

const md5 = (text: string) => createHash('md5').update(text).digest('hex');
const why = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** One file a line, as JSON: [key, etag, text]. */
type Packed = [key: string, etag: string, text: string];

export function readPack(body: Buffer): Map<string, { etag: string; line: Buffer }> {
  const all = gunzipSync(body), files = new Map<string, { etag: string; line: Buffer }>();
  for (let from = 0, to; from < all.length; from = to + 1) {
    to = all.indexOf(10, from);
    if (to < 0) throw new Error('it ends partway through a file');
    const line = all.subarray(from, to), [key, etag] = JSON.parse(line.toString('utf8')) as Packed;
    files.set(key, { etag, line });
  }
  return files;
}

export interface PackedHistoryArchive extends HistoryArchive {
  /** What the build read from where, for its log. */
  summary(): string;
  /** Writes the copy again when a file was added, changed or removed. Never fails the build. */
  save(): Promise<void>;
}

export async function packedHistoryArchive(deps: PackDeps = r2Deps, log: (line: string) => void = console.log): Promise<PackedHistoryArchive> {
  let kept = new Map<string, { etag: string; line: Buffer }>();
  try {
    const body = await deps.getPack();
    if (body) kept = readPack(body);
    else log('No packed copy of the History files yet: every one is read from storage.');
  } catch (error) {
    kept = new Map();
    log(`The packed copy of the History files can't be used (${why(error)}): every one is read from storage.`);
  }
  const listed = new Map<string, string | null>(), added = new Map<string, { etag: string; line: Buffer }>(), prefixes: string[] = [];
  let used = 0, read = 0;
  return {
    async list(prefix) {
      const objects = await deps.list(prefix);
      prefixes.push(prefix);
      for (const { key, etag } of objects) listed.set(key, etag ?? null);
      return objects.map(o => o.key);
    },
    async get(key) {
      const etag = listed.get(key), have = kept.get(key);
      if (etag && have?.etag === etag) {
        const text = (JSON.parse(have.line.toString('utf8')) as Packed)[2];
        if (md5(text) === etag) { used++; return text; }
        kept.delete(key);
      }
      read++;
      const text = await deps.get(key);
      if (text !== null && etag && md5(text) === etag) added.set(key, { etag, line: Buffer.from(JSON.stringify([key, etag, text] satisfies Packed)) });
      return text;
    },
    summary: () => `History files: ${used} from the packed copy, ${read} read from storage.`,
    async save() {
      // Only what this build listed can be judged gone.
      const stale = [...kept].filter(([key, { etag }]) => prefixes.some(p => key.startsWith(p)) && listed.get(key) !== etag).map(([key]) => key);
      if (!added.size && !stale.length) return;
      const next = new Map(kept);
      for (const key of stale) next.delete(key);
      for (const [key, file] of added) next.set(key, file);
      try {
        const newline = Buffer.from('\n');
        const body = gzipSync(Buffer.concat([...next].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([, { line }]) => [line, newline])));
        await deps.putPack(body);
        log(`Packed copy of the History files written: ${next.size} files, ${(body.length / 1e6).toFixed(1)} MB (${added.size} new or changed, ${stale.length} gone or out of date).`);
      } catch (error) {
        log(`${process.env.GITHUB_ACTIONS ? '::warning title=History packed copy::' : ''}The packed copy of the History files was not written (${why(error)}); the next build reads what it lacks from storage.`);
      }
    },
  };
}
