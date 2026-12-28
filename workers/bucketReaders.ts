import { boundText, partText, storedText, type BoundStored, type StoredPart } from '../shared/storedText';

/**
 * CIV-5350: the two ways the Workers read one key of an R2 bucket, once: the recorder's pack run and the Live reader's
 * snapshot store read its bytes; the Live files sources (atlas-mcp, atlas-live-read) read its text. A missing key is
 * null. Read only; the bucket types are the part of R2Bucket these use, so no Worker's own types are needed here.
 */

/** The key's bytes, or null when the bucket has none. */
export const bucketBytes = (bucket: { get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null> }) =>
  async (key: string): Promise<Uint8Array | null> => {
    const obj = await bucket.get(key);
    return obj ? new Uint8Array(await obj.arrayBuffer()) : null;
  };

/** The key's text, stored plain or compressed (CIV-7760), or with `part` one file joined in it (CIV-7705); null when the bucket has none. */
export const bucketText = (bucket: { get(key: string, options?: { range: { offset: number; length: number } }): Promise<(BoundStored & { arrayBuffer(): Promise<ArrayBuffer> }) | null> }) =>
  async (key: string, part?: StoredPart): Promise<string | null> => {
    if (part) {
      const piece = await bucket.get(key, { range: { offset: part.offset, length: part.length } });
      return piece ? partText(new Uint8Array(await piece.arrayBuffer()), part) : null;
    }
    const obj = await bucket.get(key);
    return obj ? boundText(obj) : null;
  };

/**
 * CIV-3165: a fetch that reads our published files through a Worker's R2 binding to the public data bucket (ATLAS_DATA), read
 * only, so the site's bot protection never stands between a Worker and our own data (a caller from a data centre made the
 * public URL answer 403). A URL under the data address maps to the bucket key of the same path. The hosted MCP reads its
 * release with it, and the Live reader its agency names (CIV-7529).
 */
export function bucketGet(bucket: { get(key: string, options?: { range?: { offset: number; length: number } }): Promise<{ body: BodyInit | null; httpMetadata?: { contentEncoding?: string } } | null> }): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    // CIV-3310 (#1999): splitUrl encodes each part of the path once more for servers that decode it (a route key's file is
    // rows/Weekday/id%3ATL-3.json); the bucket doesn't, so the key is the path decoded once. Undecoded, every route keyed
    // by id (TransLink's Expo Line, all of Clemson's) read nothing and route_frequency said "No route data".
    const key = new URL(typeof input === 'string' || input instanceof URL ? input : input.url).pathname.replace(/^\/+/, '').split('/').map(decodeURIComponent).join('/');
    // CIV-6370 fix 3: a packed file is one byte range of its pack (urlReader sends Range: bytes=a-b).
    const range = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get('Range') ?? '');
    if (range) {
      const offset = Number(range[1]), length = Number(range[2]) - offset + 1;
      const part = await bucket.get(key, { range: { offset, length } });
      return part ? new Response(part.body, { status: 206, headers: { 'content-type': 'application/octet-stream' } }) : new Response(null, { status: 404 });
    }
    const obj = await bucket.get(key);
    const encoding = obj?.httpMetadata?.contentEncoding;
    if (obj && encoding) return new Response(storedText(new Uint8Array(await new Response(obj.body).arrayBuffer()), encoding), { headers: { 'content-type': 'application/json' } });
    return obj ? new Response(obj.body, { headers: { 'content-type': 'application/json' } }) : new Response(null, { status: 404 });
  }) as typeof fetch;
}
