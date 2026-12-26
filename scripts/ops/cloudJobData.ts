/** CIV-6880: what cloud-job-data.ts answers, apart from the R2 call itself. */
import { isPackFile } from '../../shared/mcpSplitStore.js';

/** The bucket key a request asks for; null for anything but a plain read of one file. */
export function publicDataKey(method: string | undefined, url: string | undefined): string | null {
  if (method !== 'GET' && method !== 'HEAD') return null;
  const key = decodeURIComponent(new URL(url ?? '/', 'http://localhost').pathname).slice(1);
  return key === '' ? null : key;
}

interface StoredObject { ContentLength?: number; ContentRange?: string; ContentType?: string; ContentEncoding?: string; ETag?: string }

/** The answer's status and headers: a part of a file (map tiles are read in ranges) is a 206, as the public address gives it. */
export function publicDataAnswer(object: StoredObject): { status: number; headers: Record<string, string> } {
  const headers: Record<string, string> = { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes' };
  const set = (name: string, value: string | number | undefined) => { if (value !== undefined) headers[name] = String(value); };
  set('content-length', object.ContentLength);
  set('content-range', object.ContentRange);
  set('content-type', object.ContentType);
  set('content-encoding', object.ContentEncoding);
  set('etag', object.ETag);
  return { status: object.ContentRange ? 206 : 200, headers };
}

/** CIV-6370: the line a cloud job's log ends with, so a day of heavy R2 reads can be traced to its jobs. */
export const jobReadsText = (reads: number) => `R2 reads by this job: ${reads}\n`;

/** The part of a pack file a request asks for (`bytes=10-21`, as shared/mcpSplitStore.ts asks); null for any other read, which goes to R2 as asked. */
export function packPart(key: string, range: string | undefined): { from: number; to: number } | null {
  const m = isPackFile(key) ? /^bytes=(\d+)-(\d+)$/.exec(range ?? '') : null;
  return m && Number(m[1]) <= Number(m[2]) ? { from: Number(m[1]), to: Number(m[2]) } : null;
}

/**
 * CIV-6370: each file downloaded once, however many reads ask for it, at once or later. A count over every route asked for
 * each route's part of its agency's pack, one billed read each: about 36,000 for a country, against one for each pack.
 * A download that fails isn't kept, so the next read tries again.
 */
export function keepOnce<T>(download: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const kept = new Map<string, Promise<T>>();
  return key => {
    let copy = kept.get(key);
    if (!copy) {
      copy = download(key);
      kept.set(key, copy);
      copy.catch(() => kept.delete(key));
    }
    return copy;
  };
}

/** The answer's headers for a part of a kept pack, as R2 gives them; null when the pack ends before the part starts. */
export function keptPart(object: StoredObject & { size: number }, part: { from: number; to: number }): { to: number; answer: ReturnType<typeof publicDataAnswer> } | null {
  if (part.from >= object.size) return null;
  const to = Math.min(part.to, object.size - 1);
  return { to, answer: publicDataAnswer({ ...object, ContentLength: to - part.from + 1, ContentRange: `bytes ${part.from}-${to}/${object.size}` }) };
}
