/**
 * CIV-7913: a cloud job that starts a process for each agency asked storage for the same small file each time: the release pointer, 335
 * times in one job. The public address would answer those from its own copy for five minutes, so the job's data server does too, a file
 * that doesn't exist included. For this job only, in memory; a release's own files and timetables are kept on disk instead (releaseCopy.ts).
 */
import { MCP_FILE_CACHE_SECONDS } from '../../mcp/uploadCheck.js';
import type { StoredObject } from './cloudJobData.js';
import { statusOf } from './releaseCopy.js';

/** The biggest file kept, and the most in all: the job itself needs the memory. */
export const MOST_EACH = 1_000_000, MOST_IN_ALL = 64_000_000;

export interface Answer { object: StoredObject; body: Buffer }
type Kept = Answer | 'missing';

export function askedAgain({ now = Date.now, mostEach = MOST_EACH, mostInAll = MOST_IN_ALL }: { now?(): number; mostEach?: number; mostInAll?: number } = {}) {
  const kept = new Map<string, { at: number; answer: Kept }>(), asking = new Map<string, Promise<unknown>>();
  let answered = 0, bytes = 0;
  const sizeOf = (answer: Kept) => (answer === 'missing' ? 0 : answer.body.length);
  const drop = (key: string) => { bytes -= sizeOf(kept.get(key)!.answer); kept.delete(key); };
  const good = (key: string): Kept | null => {
    const had = kept.get(key);
    if (had && now() - had.at >= MCP_FILE_CACHE_SECONDS * 1000) drop(key);
    return kept.get(key)?.answer ?? null;
  };
  const keep = (key: string, at: number, answer: Kept) => {
    if (kept.has(key)) drop(key);
    if (bytes + sizeOf(answer) > mostInAll) return;
    kept.set(key, { at, answer });
    bytes += sizeOf(answer);
  };
  const missing = () => Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });
  return {
    /**
     * A file's answer from memory, or from `read`, which asks storage. Reads of one file made together share the first. An answer too big to
     * keep is given back as `read` gave it, its body still to be read.
     */
    async file<T extends StoredObject>(key: string, read: () => Promise<T>, whole: (object: T) => Promise<Buffer>): Promise<Answer | T> {
      while (asking.has(key)) await asking.get(key);
      const had = good(key);
      if (had) {
        answered++;
        if (had === 'missing') throw missing();
        return had;
      }
      const at = now(), first = (async () => {
        const object = await read();
        if (!(object.ContentLength !== undefined && object.ContentLength <= mostEach)) return object;
        const { ContentLength, ContentType, ContentEncoding, ETag } = object, answer = { object: { ContentLength, ContentType, ContentEncoding, ETag }, body: await whole(object) };
        if (answer.body.length !== ContentLength) throw Object.assign(new Error('a file broke off'), { name: 'BrokeOff' });
        keep(key, at, answer);
        return answer;
      })();
      const settled = first.then(() => undefined, () => undefined);
      asking.set(key, settled);
      void settled.then(() => { asking.delete(key); });
      try { return await first; } catch (error) {
        if (statusOf(error) === 404) keep(key, at, 'missing');
        throw error;
      }
    },
    /** How many reads of storage that saved. */
    answered: () => answered,
  };
}
