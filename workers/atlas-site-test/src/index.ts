import { API_PATH, APEX_SITE_URL, DEFAULT_R2_PUBLIC_URL, SITE_TEST_DATA_PATH, SITE_URL, apiPath } from '../../../shared/rules/paths';
import vercelJson from '../../../vercel.json';
import type { ReadData } from '../../../shared/request';
import { runApi } from './api';
import { withStorageCounts, type StorageCountsEnv } from '../../storageCounts';
import { ASK_VERSION_HEADER, HASHED_FILE, HASHED_FILE_CACHE, HSTS, NOINDEX_HEADER, NOINDEX_VALUE, REDIRECT_CACHE, VERSION_HEADER, httpsAddress, withCharset } from './vercelDefaults';
import { headersFor, redirectFor, rewriteFor, type VercelConfig } from './vercelRules';

/**
 * CIV-6007: the test copy of the site. It passes the map data through, because data.transitatlas.fyi answers only
 * Atlas's own addresses, reading the public bucket and never writing to it.
 * CIV-6008: every other request is answered as Vercel answers it, from vercel.json itself (vercelRules.ts): its headers,
 * then the first matching redirect, then a real file, then the first matching rewrite (a page, a function in api/ through
 * api.ts, or another address fetched and passed on), else the 404 page.
 * CIV-6012: the same Worker serves the live site as atlas-site-live (wrangler.live.jsonc, SITE_ROLE "live"). There only
 * the public address (SITE_URL) goes without noindex, so its own workers.dev address stays out of search, and the bare
 * address (APEX_SITE_URL) answers a 308 to the same path on SITE_URL, as Vercel's domain setting does today.
 * CIV-7223: an http request gets a 308 to the same address on https before anything else, as on Vercel.
 */
/** WORKER_NAME: which of the three copies this is, for its storage count (CIV-7876). */
interface Env extends StorageCountsEnv { ASSETS: Fetcher; ATLAS_DATA: R2Bucket; SITE_ROLE?: string; WORKER_NAME?: string; CF_VERSION_METADATA?: { id: string } }
const config = vercelJson as VercelConfig;

const NOINDEX = { [NOINDEX_HEADER]: NOINDEX_VALUE };
const LIVE_HOST = new URL(SITE_URL).host;
const APEX_HOST = new URL(APEX_SITE_URL).host;

/** CIV-6012: a request the live Worker answers as the public site, with no noindex. */
export const isLiveAddress = (env: Pick<Env, 'SITE_ROLE'>, url: URL): boolean => env.SITE_ROLE === 'live' && url.host === LIVE_HOST;

const redirectTo = (status: number, location: string, headers: Record<string, string> = {}): Response =>
  new Response(null, { status, headers: { Location: location, 'Cache-Control': REDIRECT_CACHE, ...headers } });

/** CIV-6012: the live Worker sends the bare address to the public one, path and query kept. */
export function apexRedirect(env: Pick<Env, 'SITE_ROLE'>, url: URL): Response | null {
  if (env.SITE_ROLE !== 'live' || url.host !== APEX_HOST) return null;
  return redirectTo(308, `${SITE_URL}${url.pathname}${url.search}`, { 'Strict-Transport-Security': HSTS });
}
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

/**
 * CIV-7253: the functions read Atlas's data from the bucket itself. Asked at its public address, Cloudflare's bot check could
 * answer this Worker too (it did for visits from GitHub's machines), and a shared link then got the city's ready-made picture.
 */
const readDataFrom = (bucket: R2Bucket): ReadData => (url, init) => {
  if (!url.startsWith(`${DEFAULT_R2_PUBLIC_URL}/`)) return fetch(url, init);
  return dataFile(new Request(url, { headers: init?.headers }), bucket, decodeURIComponent(new URL(url).pathname.slice(1)));
};

/**
 * CIV-7305: which uploaded version answered, said only to a request that asks. A new build is checked before visitors get it, by asking for
 * that version by name; Cloudflare ignores a name it can't place and answers from the old one, which would pass every check.
 */
function sayVersion(response: Response, request: Request, env: Env): Response {
  if (request.headers.has(ASK_VERSION_HEADER)) response.headers.set(VERSION_HEADER, env.CF_VERSION_METADATA?.id ?? 'unknown');
  return response;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return sayVersion(await withStorageCounts(env, env.WORKER_NAME ?? 'atlas-site', own => answer(request, own)), request, env);
  },
};

async function answer(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const secure = httpsAddress(url);
  if (secure) return redirectTo(308, secure);
  const apex = apexRedirect(env, url);
  if (apex) return apex;
  const { pathname } = url;
  const prefix = `${SITE_TEST_DATA_PATH}/`;
  const live = isLiveAddress(env, url);
  // CIV-6012: www reads the data from data.transitatlas.fyi, so it doesn't answer the test copies' path to the bucket.
  if (!live && pathname.startsWith(prefix)) return dataFile(request, env.ATLAS_DATA, decodeURIComponent(pathname.slice(prefix.length)));
  return withHeaders(await site(request, env), request, live);
}

/**
 * vercel.json's headers for this address, added to (and replacing) the answer's own, and noindex except on the live address.
 * An error is never kept, and only a real file under /assets/ gets a year: with that on a 404, a browser that asked for a
 * code file at a moment it was missing would hold the "not found" for a year (CIV-7179).
 */
function withHeaders(response: Response, request: Request, live = false): Response {
  const out = new Response(response.body, response);
  // CIV-7304: a file can come with noindex of its own (a _headers file in the build). Only this function says who gets it.
  out.headers.delete(NOINDEX_HEADER);
  for (const [k, v] of headersFor(config, request, new URL(request.url))) out.headers.set(k, v);
  if (response.status >= 400) out.headers.set('Cache-Control', 'no-store');
  else if (HASHED_FILE.test(new URL(request.url).pathname)) out.headers.set('Cache-Control', HASHED_FILE_CACHE);
  out.headers.set('Strict-Transport-Security', HSTS);
  if (!live) for (const [k, v] of Object.entries(NOINDEX)) out.headers.set(k, v);
  return out;
}

/**
 * A static file at exactly this path (no directory index, no trailing-slash redirect), or null.
 * CIV-7616: asked without the visitor's body, which can be read only once while one request can look for several files.
 */
async function file(env: Env, request: Request, path: string, method = request.method): Promise<Response | null> {
  const url = new URL(request.url);
  const [pathname, search = ''] = path.split('?');
  url.pathname = pathname;
  url.search = search;
  const headers = new Headers(request.headers);
  headers.delete('Content-Length');
  const response = await env.ASSETS.fetch(new Request(url, { method, headers, redirect: 'manual' }));
  if (response.status === 404) return null;
  const out = new Response(response.body, response);
  const type = out.headers.get('Content-Type');
  if (type) out.headers.set('Content-Type', withCharset(type));
  // Any site may read a file, as on Vercel.
  out.headers.set('Access-Control-Allow-Origin', '*');
  return out;
}

/**
 * A person's browser, as its name reads: every browser starts "Mozilla/", and so do some preview robots, which also say
 * what they are ("compatible", "bot", facebookexternalhit, which iMessage's preview uses, or the preview service's name).
 */
export function isPersonsBrowser(userAgent: string): boolean {
  return /^Mozilla\//.test(userAgent) && !/compatible;|bot\b|externalhit|cardyb|skypeuripreview|embedly|iframely/i.test(userAgent);
}

/**
 * vercel.json's rewrite for this address. It sends an app's name in the browser name ("whatsapp", "bluesky") to the preview
 * page made for robots, a bare link; an app's own browser can carry that name too, so a person there gets the page any
 * other browser gets (Atlas-Internal #2281).
 */
function pageFor(request: Request, url: URL): string | null {
  const target = rewriteFor(config, request, url);
  if (!target?.startsWith(apiPath('share-preview')) || !isPersonsBrowser(request.headers.get('User-Agent') ?? '')) return target;
  return rewriteFor(config, new Request(url), url);
}

export async function site(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const redirect = redirectFor(config, request, url);
  if (redirect) return redirectTo(redirect.status, redirect.location);
  if (url.pathname !== '/' && !url.pathname.endsWith('/')) {
    const real = await file(env, request, url.pathname + url.search);
    if (real) return real;
  }
  // Vercel's functions answer at their own paths (api/<name>) before any rewrite.
  if (url.pathname.startsWith(`${API_PATH}/`)) {
    const answered = await apiCached(url.pathname + url.search, request, env);
    if (answered) return answered;
  }
  const target = pageFor(request, url);
  if (target) {
    if (/^https?:\/\//.test(target)) return fetch(new Request(target, { method: request.method, headers: request.headers }));
    if (target.startsWith(`${API_PATH}/`)) {
      const answered = await apiCached(target, request, env);
      if (answered) return answered;
    }
    const page = await file(env, request, target);
    if (page) return page;
  }
  const notFound = await file(env, request, '/404.html', request.method === 'HEAD' ? 'HEAD' : 'GET');
  return new Response(notFound?.body ?? 'Not found', { status: 404, headers: notFound?.headers ?? { 'Content-Type': 'text/plain' } });
}

/** A function's answer; the share picture is kept in Cloudflare's cache as long as its Cache-Control allows (s-maxage). */
async function apiCached(target: string, request: Request, env: Env): Promise<Response | null> {
  const cacheable = request.method === 'GET' && target.startsWith(apiPath('share-image'));
  const key = new Request(new URL(target, request.url), { method: 'GET' });
  if (cacheable) {
    const hit = await caches.default.match(key);
    if (hit) return hit;
  }
  const answered = await runApi(target, request, readDataFrom(env.ATLAS_DATA));
  if (answered && cacheable && answered.status === 200) await caches.default.put(key, answered.clone());
  return answered;
}
