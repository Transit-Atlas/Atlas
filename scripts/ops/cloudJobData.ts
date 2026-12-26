/** CIV-6880: what cloud-job-data.ts answers, apart from the R2 call itself. */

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
