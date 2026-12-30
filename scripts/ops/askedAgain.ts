/**
 * CIV-7913: a cloud job that starts a process for each agency asked storage for the same small file each time: the release pointer, 335
 * times in one job. The public address keeps no copy of these files, so each one was a billed read. The job's data server keeps
 * each for five minutes, as long as our files let a browser keep them, a file that doesn't exist included. For this job only, in memory; a release's own files and timetables are kept on disk instead (releaseCopy.ts).
 * A request that asks for the newest (wantsNewest) always goes to storage: a count reads the pointer before and after to see a new release.
 */
import { MCP_FILE_CACHE_SECONDS } from '../../mcp/uploadCheck.js';
import type { StoredObject } from './cloudJobData.js';
import { statusOf } from './releaseCopy.js';

/** The biggest file kept, and the most in all: the job itself needs the memory. */
export const MOST_EACH = 1_000_000, MOST_IN_ALL = 64_000_000;

export interface Answer { object: StoredObject; body: Buffer }
type Kept = Answer | 'missing';
/** A file whose body broke off: its reader gets a broken answer, as from storage itself, never one that looks whole or missing. */
export class BrokeOff extends Error { override name = 'BrokeOff'; }

/** Whether a request asks for the file as it is now: with a cache header that says so, or an address made new (`?v=2`; our own visits' mark isn't one). */
export function wantsNewest(url: string | undefined, headers: { 'cache-control'?: string; pragma?: string }): boolean {
  return /no-cache|no-store|max-age=0/i.test(`${headers['cache-control'] ?? ''} ${headers.pragma ?? ''}`)
    || [...new URL(url ?? '/', 'http://localhost').searchParams.keys()].some(name => name !== 'atlas_internal');
}

export function askedAgain({ now = Date.now, mostEach = MOST_EACH, mostInAll = MOST_IN_ALL }: { now?(): number; mostEach?: number; mostInAll?: number } = {}) {
  const kept = new Map<string, { at: number; turn: number; answer: Kept }>(), asking = new Map<string, Promise<unknown>>();
  let answered = 0, bytes = 0, turns = 0;
  const sizeOf = (answer: Kept) => (answer === 'missing' ? 0 : answer.body.length);
  const drop = (key: string) => { bytes -= sizeOf(kept.get(key)!.answer); kept.delete(key); };
  const good = (key: string): Kept | null => {
    const had = kept.get(key);
    if (had && now() - had.at >= MCP_FILE_CACHE_SECONDS * 1000) drop(key);
    return kept.get(key)?.answer ?? null;
  };
  const keep = (key: string, at: number, turn: number, answer: Kept) => {
    if ((kept.get(key)?.turn ?? 0) > turn) return; // read after this one
    if (kept.has(key)) drop(key);
    if (bytes + sizeOf(answer) > mostInAll) for (const old of [...kept.keys()]) good(old); // drops what is too old
    if (bytes + sizeOf(answer) > mostInAll) return;
    kept.set(key, { at, turn, answer });
    bytes += sizeOf(answer);
  };
  const missing = () => Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });
  return {
    /**
     * A file's answer from memory, or from `read`, which asks storage. Reads of one file made together share the first. An answer too big to
     * keep is given back as `read` gave it, its body still to be read.
     */
    async file<T extends StoredObject>(key: string, read: () => Promise<T>, whole: (object: T) => Promise<Buffer>, newest = false): Promise<Answer | T> {
      while (!newest && asking.has(key)) await asking.get(key);
      if (newest && kept.has(key)) drop(key); // whatever this read finds, the older answer is done with
      const had = good(key);
      if (had) {
        answered++;
        if (had === 'missing') throw missing();
        return had;
      }
      const at = now(), turn = ++turns, first = (async () => {
        const object = await read();
        if (!(object.ContentLength !== undefined && object.ContentLength <= mostEach)) return object;
        const { ContentLength, ContentType, ContentEncoding, ETag } = object, body = await whole(object).catch(() => null);
        if (body?.length !== ContentLength) throw new BrokeOff();
        const answer = { object: { ContentLength, ContentType, ContentEncoding, ETag }, body: body! };
        keep(key, at, turn, answer);
        return answer;
      })();
      const settled = first.then(() => undefined, () => undefined);
      asking.set(key, settled);
      void settled.then(() => { if (asking.get(key) === settled) asking.delete(key); });
      try { return await first; } catch (error) {
        if (statusOf(error) === 404) keep(key, at, turn, 'missing');
        throw error;
      }
    },
    /** How many reads of storage that saved. */
    answered: () => answered,
  };
}
