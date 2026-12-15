import { SITE_TEST_DATA_PATH } from '../../../shared/rules/paths';

/**
 * CIV-6007: the test copy of the site. Pages are static files; this code only passes the map data through, because
 * data.transitatlas.fyi answers only Atlas's own addresses. It reads the public bucket and never writes to it.
 */
interface Env { ASSETS: Fetcher; ATLAS_DATA: R2Bucket }

const NOINDEX = { 'X-Robots-Tag': 'noindex, nofollow' };
const plain = (status: number, text: string, headers: Record<string, string> = {}) =>
  new Response(text, { status, headers: { ...NOINDEX, 'Cache-Control': 'no-store', ...headers } });

/** The bytes a `Range: bytes=…` header asks for; null for none or one this doesn't read, which gets the whole file. */
export function readRange(header: string | null): R2Range | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) return { suffix: Number(m[2]) };
  const offset = Number(m[1]);
  if (!m[2]) return { offset };
  return Number(m[2]) < offset ? null : { offset, length: Number(m[2]) - offset + 1 };
}

async function dataFile(request: Request, bucket: R2Bucket, key: string): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405, 'Read only', { Allow: 'GET, HEAD' });
  const range = readRange(request.headers.get('Range'));
  let object: R2ObjectBody | null;
  try {
    object = await bucket.get(key, range ? { range } : undefined);
  } catch (error) {
    // R2 throws for a range that starts past the end of the file.
    if (range) return plain(416, 'Range not satisfiable');
    throw error;
  }
  if (!object) return plain(404, 'Not found');
  const headers = new Headers(NOINDEX);
  object.writeHttpMetadata(headers);
  headers.set('ETag', object.httpEtag);
  headers.set('Accept-Ranges', 'bytes');
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-cache');
  let length = object.size;
  if (range) {
    const start = 'suffix' in range ? Math.max(0, object.size - range.suffix) : range.offset ?? 0;
    const end = 'suffix' in range || range.length === undefined ? object.size : Math.min(object.size, start + range.length);
    length = end - start;
    headers.set('Content-Range', `bytes ${start}-${end - 1}/${object.size}`);
  }
  headers.set('Content-Length', String(length));
  return new Response(request.method === 'HEAD' ? null : object.body, {
    status: range ? 206 : 200,
    headers,
    // A file stored gzipped is passed on as it is, not gzipped again.
    ...(headers.has('Content-Encoding') ? { encodeBody: 'manual' as const } : {}),
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const prefix = `${SITE_TEST_DATA_PATH}/`;
    if (pathname.startsWith(prefix)) return dataFile(request, env.ATLAS_DATA, decodeURIComponent(pathname.slice(prefix.length)));
    return env.ASSETS.fetch(request);
  },
};
