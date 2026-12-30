/**
 * r2.ts — Shared Cloudflare R2 client for Atlas pipeline scripts.
 * Uses the AWS S3 SDK (R2 is S3-compatible).
 *
 * Required env vars (add to .env.local):
 *   R2_ACCOUNT_ID
 *   R2_BUCKET_NAME        — public bucket (live GeoJSON)
 *   R2_PUBLIC_URL         — e.g. https://pub-xxx.r2.dev
 *   R2_ARCHIVE_BUCKET_NAME — private bucket (raw GTFS zip archive)
 *   R2_ACCESS_KEY_ID
 *   R2_SECRET_ACCESS_KEY
 */
import '../shared/count-reads.mjs';
import { S3Client, PutObjectCommand, GetObjectCommand, ListObjectsV2Command, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { s3Text } from '../shared/storedText.js';
import { createHash } from 'node:crypto';
import { keptReleaseText } from './keptReleaseReads.js';
import { appendFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { stagingBucketProblem } from './stagingGuard.js';
import { pinnedArchiveListing, pinnedArchiveObjects } from './archiveListingPin.js';

const R2_WRITE_KEYS = new Set(['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']);

/**
 * Worktrees link .env.local to the main checkout's .env.dev-public, which has no
 * R2 write keys on purpose, so pipeline writes there stop here instead of touching R2.
 */
/** The public bucket, refusing a staging run (ATLAS_ENV=staging) that would use production (#1129). */
export function publicBucketName(): string {
  const bucket = requireEnv('R2_BUCKET_NAME');
  const problem = stagingBucketProblem(bucket);
  if (problem) throw new Error(`Refusing a staging run: ${problem}.`);
  return bucket;
}

/**
 * The private bucket Studio's and the hosted MCP's Live files go to (MCP_LIVE_BUCKET). Refuses the public bucket, and
 * refuses a run that can't tell because R2_BUCKET_NAME is unset (CIV-2988: the old check passed when it was unset).
 */
export function privateLiveBucketName(): string {
  const bucket = requireEnv('MCP_LIVE_BUCKET');
  const publicBucket = process.env.R2_BUCKET_NAME;
  if (!publicBucket) throw new Error('Missing env var: R2_BUCKET_NAME. Needed to confirm MCP_LIVE_BUCKET is not the public bucket; refusing.');
  if (bucket === publicBucket) throw new Error('MCP_LIVE_BUCKET is the public bucket; refusing.');
  return bucket;
}

export function requireEnv(key: string): string {
  const v = process.env[key];
  if (v) return v;
  // Set only in tests (src/test/noRealStorage.ts, CIV-7888): a test that gets here forgot to mock storage, whoever swallows this error.
  (globalThis as { atlasStorageAsked?: (key: string) => void }).atlasStorageAsked?.(key);
  if (R2_WRITE_KEYS.has(key)) {
    throw new Error(
      `Missing env var: ${key}. Refusing to talk to R2 without write keys. ` +
      'This is expected in a worktree (its .env.local is .env.dev-public, which has no R2 write keys): ' +
      'use --dry-run there, or run real uploads from the main checkout.',
    );
  }
  throw new Error(`Missing env var: ${key}`);
}

let cachedR2Client: S3Client | undefined;

export function getR2Client() {
  const accountId = requireEnv('R2_ACCOUNT_ID');
  const accessKeyId = requireEnv('R2_ACCESS_KEY_ID');
  const secretAccessKey = requireEnv('R2_SECRET_ACCESS_KEY');
  if (cachedR2Client) return cachedR2Client;

  cachedR2Client = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    // GitHub Actions runners intermittently fail R2's dual-stack connection
    // race with AggregateError/ETIMEDOUT. R2 is reachable over IPv4, so keep
    // the archive pipeline on a single stable address family.
    requestHandler: {
      requestTimeout: 600_000,
      // CIV-7162: without this the limit above only prints a warning, so one upload R2 never answered held a feed refresh,
      // and every site deploy behind it, for 73 minutes. As an error it is retried (withR2Retries).
      throwOnRequestTimeout: true,
      // Nothing sent or received for 2 minutes is a dead connection, a download that stops halfway included, which the
      // limit above doesn't cover (it ends when the answer starts).
      socketTimeout: 120_000,
      connectionTimeout: 30_000,
      // CIV-5857: 32, so the MCP files upload's 24 at a time (MCP_UPLOAD_CONCURRENCY) isn't held to 10; callers set
      // their own concurrency, so this only lifts the cap.
      httpsAgent: { family: 4, keepAlive: true, maxSockets: 32 },
    },
  });
  return cachedR2Client;
}

export function r2PublicUrl(key: string): string {
  const base = requireEnv('R2_PUBLIC_URL').replace(/\/$/, '');
  return `${base}/${key}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

const RETRYABLE_PATTERN = /ssl|tls|bad record mac|ECONNRESET|ETIMEDOUT|ENETUNREACH|EAI_AGAIN|EADDRNOTAVAIL|timeout|socket hang up|EPIPE|InternalError|ServiceUnavailable|SlowDown|TooManyRequests|Please try again/i;

/**
 * Node's AggregateError from internalConnectMultiple (dual-stack IPv4/IPv6 connect
 * racing) carries an empty `.message` — the real signal is `.code`/`.name`, or on
 * the nested per-attempt errors in `.errors`. Checking `.message` alone missed this
 * shape entirely and let connect-level timeouts crash the whole pipeline instead of
 * retrying (e.g. the 2026-07-20 and 2026-07-27 GTFS refresh Action failures).
 */
export function isRetryableR2Error(err: unknown): boolean {
  if (err == null) return false;
  const e = err as { message?: unknown; code?: unknown; name?: unknown; errors?: unknown; $metadata?: { httpStatusCode?: unknown } };
  // R2 answers a passing fault with a 5xx such as InternalError ("We encountered an internal error. Please try
  // again."); a retry succeeds, while failing the agency broke 7 agencies in one dry run (CIV-4901).
  const status = e.$metadata?.httpStatusCode;
  // CIV-5857: 429 (too many requests) too, so a busy upload backs off and retries instead of dropping a file.
  if (typeof status === 'number' && (status >= 500 || status === 429)) return true;
  const haystack = [e.message, e.code, e.name].filter(v => typeof v === 'string').join(' ');
  if (RETRYABLE_PATTERN.test(haystack)) return true;
  if (Array.isArray(e.errors)) return e.errors.some(isRetryableR2Error);
  return false;
}

/**
 * CIV-5210: one R2 request, tried up to maxAttempts times while its error is retryable (isRetryableR2Error), waiting
 * 0.5, 1 and 2 s between tries; any other error, or the last try's, is thrown. Every R2 call here retries through it.
 */
export async function withR2Retries<T>(run: () => Promise<T>, maxAttempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (err) {
      if (attempt < maxAttempts && isRetryableR2Error(err)) {
        await sleep(500 * 2 ** (attempt - 1));
        continue;
      }
      throw err;
    }
  }
}

/** A read's missing key as null; any other error thrown on. */
const nullIfMissing = (err: unknown): null => {
  if ((err as { name?: unknown })?.name === 'NoSuchKey') return null;
  throw err;
};

/**
 * Cache-Control for objects whose key never gets new content, such as the PMTiles archives under
 * atlas/releases/<releaseId>/. R2 sends no Cache-Control unless the object carries one, so
 * browsers loading tiles straight from the data domain would re-download ranges (#840).
 */
export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

export interface R2PutOptions {
  /** Stored on the object and served as its Cache-Control header. */
  cacheControl?: string;
  /** How the body is compressed (CIV-7760). Only for r2PutBytes: the rclone fallback doesn't pass it on. */
  contentEncoding?: string;
}

/** The S3 object metadata shared by every upload path, so single PUT, multipart and rclone agree. */
export function r2ObjectHeaders(contentType: string, options: R2PutOptions = {}): { ContentType: string; CacheControl?: string; ContentEncoding?: string } {
  return {
    ContentType: contentType,
    ...(options.cacheControl ? { CacheControl: options.cacheControl } : {}),
    ...(options.contentEncoding ? { ContentEncoding: options.contentEncoding } : {}),
  };
}

async function rclonePutFile(key: string, filePath: string, bucket: string, options: R2PutOptions = {}): Promise<void> {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { execFile } = await import('node:child_process');
  const execFileAsync = promisify(execFile);
  const configDir = await mkdtemp(`${tmpdir()}/atlas-rclone-`);
  const configPath = `${configDir}/rclone.conf`;
  const accountId = requireEnv('R2_ACCOUNT_ID');

  await writeFile(configPath, `[atlas]\ntype = s3\nprovider = Cloudflare\naccess_key_id = ${requireEnv('R2_ACCESS_KEY_ID')}\nsecret_access_key = ${requireEnv('R2_SECRET_ACCESS_KEY')}\nendpoint = https://${accountId}.r2.cloudflarestorage.com\n`, { mode: 0o600 });
  try {
    console.warn('  Falling back to rclone for the large R2 upload...');
    await execFileAsync('rclone', [
      'copyto', filePath, `atlas:${bucket}/${key}`,
      '--config', configPath,
      '--s3-chunk-size', '32M',
      '--s3-upload-concurrency', '1',
      '--no-check-dest',
      '--bind', '0.0.0.0',
      '--disable-http2',
      '--retries', '10',
      '--low-level-retries', '20',
      ...(options.cacheControl ? ['--header-upload', `Cache-Control: ${options.cacheControl}`] : []),
    ], { maxBuffer: 2 * 1024 * 1024 });
  } finally {
    await rm(configDir, { recursive: true, force: true });
  }
  console.log(`  rclone upload complete: ${key}`);
}

/**
 * CIV-4139: no-write mode (ATLAS_NO_WRITE=1, the weekly refresh's no-write dispatch). Every upload and delete is
 * skipped and listed instead, so refresh code can run in the cloud on read-only keys before merge. Reads still work.
 * Each skipped write is printed and, when ATLAS_NO_WRITE_LOG names a file, appended there for the run's artifact.
 */
export function r2NoWrite(): boolean {
  return process.env.ATLAS_NO_WRITE === '1';
}

function skipWrite(kind: 'put' | 'delete', bucket: string, key: string, bytes?: number): boolean {
  if (!r2NoWrite()) return false;
  const line = `${kind}\t${bucket}\t${key}${bytes != null ? `\t${bytes}` : ''}`;
  console.log(`  no-write: skipped ${kind} ${bucket}/${key}`);
  const log = process.env.ATLAS_NO_WRITE_LOG;
  if (log) appendFileSync(log, `${line}\n`);
  return true;
}

async function r2PutRaw(key: string, body: string | Buffer | import('fs').ReadStream, contentType: string, bucket: string, contentLength?: number, options: R2PutOptions = {}): Promise<void> {
  if (skipWrite('put', bucket, key, contentLength ?? (typeof body === 'string' || Buffer.isBuffer(body) ? Buffer.byteLength(body) : undefined))) return;
  const client = getR2Client();
  const params: any = { Bucket: bucket, Key: key, Body: body, ...r2ObjectHeaders(contentType, options) };
  if (contentLength != null) params.ContentLength = contentLength;
  await withR2Retries(() => client.send(new PutObjectCommand(params)));
}

export async function r2Put(key: string, body: string, contentType = 'application/json', options: R2PutOptions = {}): Promise<string> {
  await r2PutRaw(key, body, contentType, publicBucketName(), undefined, options);
  return r2PublicUrl(key);
}

/** Upload bytes to R2 in one request. */
export async function r2PutBytes(key: string, body: Buffer, contentType: string, options: R2PutOptions = {}): Promise<void> {
  await r2PutRaw(key, body, contentType, publicBucketName(), body.length, options);
}

/**
 * Upload a file to R2. Uses multipart upload for files ≥100 MB (reliable on large
 * files where single-PUT hits SSL "bad record mac" errors mid-stream on Node 24).
 * Falls back to buffered PutObject for small files.
 */
export async function r2PutFile(key: string, filePath: string, contentType: string, options: R2PutOptions = {}): Promise<string> {
  const { statSync, readFileSync, createReadStream } = await import('fs');
  const size = statSync(filePath).size;
  const bucket = publicBucketName();
  if (skipWrite('put', bucket, key, size)) return r2PublicUrl(key);

  if (size >= 100 * 1024 * 1024) {
    // Multipart upload — tolerates transient SSL errors per part
    const client = getR2Client();
    const maxPartRetries = 2;
    // Retry the whole multipart upload on transient SSL errors
    for (let attempt = 1; attempt <= maxPartRetries; attempt++) {
      const up = new Upload({
        client,
        params: { Bucket: bucket, Key: key, Body: createReadStream(filePath), ...r2ObjectHeaders(contentType, options), ContentLength: size },
        partSize: 32 * 1024 * 1024,
        leavePartsOnError: false,
        queueSize: 1,
      });
      let lastPct = 0;
      up.on('httpUploadProgress', (p) => {
        const pct = p.total ? Math.round((p.loaded ?? 0) / p.total * 100) : 0;
        if (pct !== lastPct && pct % 5 === 0) {
          process.stdout.write(`\r  upload ${key}: ${pct}%   `);
          lastPct = pct;
        }
      });
      try {
        await up.done();
        process.stdout.write('\n');
        return r2PublicUrl(key);
      } catch (err) {
        if (attempt < maxPartRetries && isRetryableR2Error(err)) {
          console.warn(`\n  multipart upload error (attempt ${attempt}), retrying...`);
          await new Promise(r => setTimeout(r, 1000 * attempt));
          continue;
        }
        if (isRetryableR2Error(err)) {
          await rclonePutFile(key, filePath, bucket, options);
          return r2PublicUrl(key);
        }
        throw err;
      }
    }
  }

  const body = readFileSync(filePath);
  await r2PutRaw(key, body, contentType, bucket, body.length, options);
  return r2PublicUrl(key);
}

/** Upload binary to the private archive bucket — no public URL returned. */
export async function r2PutArchive(key: string, body: Buffer, contentType: string): Promise<void> {
  await r2PutRaw(key, body, contentType, requireEnv('R2_ARCHIVE_BUCKET_NAME'));
}

/** Stable, collision-safe archive stem for a raw GTFS snapshot. */
export function rawFeedArchiveKey(feedExpiry: string | null, feedVersion: string | null, body: Buffer): string {
  const label = (feedExpiry ?? feedVersion ?? 'unknown')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'unknown';
  return `${label}-${rawFeedDigest(body)}`;
}

/** The content hash a raw archive key ends with (first 16 hex of the zip's sha256). */
export function rawFeedDigest(body: Buffer): string {
  return createHash('sha256').update(body).digest('hex').slice(0, 16);
}

/** Upload JSON text to the private archive bucket. */
export async function r2PutArchiveJson(key: string, body: string): Promise<void> {
  await r2PutRaw(key, body, 'application/json', requireEnv('R2_ARCHIVE_BUCKET_NAME'));
}

async function r2GetRaw(key: string, bucket: string): Promise<string | null> {
  const kept = process.env.ATLAS_KEPT_RELEASE && bucket === publicBucketName() ? await keptReleaseText(key) : null; // CIV-7773: dry runs only
  if (kept !== null) return kept;
  const client = getR2Client();
  return withR2Retries(async () => {
    try {
      const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return await s3Text(res);
    } catch (err) { return nullIfMissing(err); }
  });
}

/** Read text from the private archive bucket. */
export async function r2GetArchive(key: string): Promise<string | null> {
  return r2GetRaw(key, requireEnv('R2_ARCHIVE_BUCKET_NAME'));
}

/** Read binary (e.g. an archived GTFS zip) from the private archive bucket. */
export async function r2GetArchiveBuffer(key: string): Promise<Buffer | null> {
  const client = getR2Client();
  return withR2Retries(async () => {
    try {
      const res = await client.send(new GetObjectCommand({ Bucket: requireEnv('R2_ARCHIVE_BUCKET_NAME'), Key: key }));
      return Buffer.from(await res.Body!.transformToByteArray());
    } catch (err) { return nullIfMissing(err); }
  });
}

export async function r2Get(key: string): Promise<string | null> {
  return r2GetRaw(key, publicBucketName());
}

export interface R2ObjectInfo {
  key: string;
  lastModified: Date | null;
  size: number | null;
  /** R2's ETag, unquoted: the content's MD5 for a file sent in one piece, or "<hash>-<parts>" for one sent in parts. */
  etag?: string | null;
}

async function r2ListAll(bucket: string, prefix: string): Promise<string[]> {
  return (await r2ListAllObjects(bucket, prefix)).map(obj => obj.key);
}

async function r2ListAllObjects(bucket: string, prefix: string): Promise<R2ObjectInfo[]> {
  const client = getR2Client();
  const keys: R2ObjectInfo[] = [];
  let token: string | undefined;
  do {
    const res: any = await withR2Retries(() => client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token })));
    for (const obj of res.Contents ?? []) {
      if (!obj.Key) continue;
      keys.push({
        key: obj.Key,
        lastModified: obj.LastModified ? new Date(obj.LastModified) : null,
        size: typeof obj.Size === 'number' ? obj.Size : null,
        etag: typeof obj.ETag === 'string' ? obj.ETag.replace(/"/g, '') : null,
      });
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

export async function r2List(prefix: string): Promise<string[]> {
  return r2ListAll(publicBucketName(), prefix);
}

/** List public-bucket objects with sizes (read-only). */
export async function r2ListObjects(prefix: string): Promise<R2ObjectInfo[]> {
  return r2ListAllObjects(publicBucketName(), prefix);
}

/**
 * What sits directly under a prefix of the public bucket, without listing what is inside its folders: "atlas/releases/" gives the
 * release ids as folders, and "atlas/" the top-level agency files as objects.
 */
export async function r2ListOneLevel(prefix: string): Promise<{ folders: string[]; objects: R2ObjectInfo[] }> {
  const folders: string[] = [], objects: R2ObjectInfo[] = [];
  let token: string | undefined;
  do {
    const page = await withR2Retries(() => getR2Client().send(new ListObjectsV2Command({ Bucket: publicBucketName(), Prefix: prefix, Delimiter: '/', ContinuationToken: token })));
    for (const { Prefix } of page.CommonPrefixes ?? []) if (Prefix) folders.push(Prefix.slice(prefix.length, -1));
    for (const { Key, LastModified, Size, ETag } of page.Contents ?? []) if (Key) objects.push({ key: Key, lastModified: LastModified ?? null, size: Size ?? null, etag: ETag?.replace(/"/g, '') ?? null });
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return { folders, objects };
}

/** Delete keys from the public bucket in batches of 1000. Callers own the safety checks. */
export async function r2DeleteKeys(keys: string[]): Promise<number> {
  const bucket = publicBucketName();
  if (r2NoWrite()) { for (const key of keys) skipWrite('delete', bucket, key); return 0; }
  const client = getR2Client();
  let deleted = 0;
  for (let i = 0; i < keys.length; i += 1000) {
    const batch = keys.slice(i, i + 1000);
    const res = await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch.map(Key => ({ Key })), Quiet: true } }));
    if (res.Errors?.length) {
      throw new Error(`R2 delete failed for ${res.Errors.length} keys, first: ${res.Errors[0].Key} ${res.Errors[0].Code}`);
    }
    deleted += batch.length;
  }
  return deleted;
}

export async function r2ListArchive(prefix: string): Promise<string[]> {
  return r2ListAll(requireEnv('R2_ARCHIVE_BUCKET_NAME'), prefix);
}

/**
 * List archive objects with their LastModified timestamps (read-only). CIV-6370: under a run that pinned one listing of
 * gtfs/archive/ (ATLAS_ARCHIVE_LISTING, archiveListingPin.ts), a prefix inside it is read from that listing, not listed
 * again: a rebuild listed each agency's folder in every step that picks a zip (one ListObjects per agency per step, up
 * to 80k a day), and the pin already holds what the run reads.
 */
export async function r2ListArchiveObjects(prefix: string): Promise<R2ObjectInfo[]> {
  const pinned = pinnedArchiveListing();
  if (pinned && prefix.startsWith(pinned.prefix)) return pinnedArchiveObjects(pinned, prefix);
  return r2ListArchiveObjectsLive(prefix);
}

/** The archive as it is now, never a pinned listing: for a check made right before writing to it (archiveIfMissing). */
export async function r2ListArchiveObjectsLive(prefix: string): Promise<R2ObjectInfo[]> {
  return r2ListAllObjects(requireEnv('R2_ARCHIVE_BUCKET_NAME'), prefix);
}
