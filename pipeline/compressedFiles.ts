/**
 * CIV-7760: agency files and Live results stored compressed, to pay for less storage. Off unless ATLAS_STORE_COMPRESSED=1. Every reader
 * takes both kinds (shared/storedText.ts), so releases stored plain stay readable and the switch can go either way at any time.
 *
 * Brotli, as Cloudflare sends browsers today; it passes a stored Brotli file on as it is. The same text always gives the same bytes, so
 * R2's fingerprint still says whether a file has changed. Files read by byte range (the MCP packs) are never compressed whole: each file in
 * one is compressed on its own, with a switch of its own (compressPacks, CIV-7969).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { brotliCompressSync, constants } from 'node:zlib';
import { r2Put, r2PutBytes, r2PutFile } from './r2.js';

type Env = Record<string, string | undefined>;

export const storeCompressed = (env: Env = process.env): boolean => env.ATLAS_STORE_COMPRESSED === '1';

/**
 * CIV-7969: whether the files in the MCP's packs are compressed. `cannot` is why the hosted MCP can't read them (hostedReads, for
 * MCP_READS_COMPRESSED_PACKS), null when it can. A dry run compresses whatever the hosted MCP says, as with packs.
 */
export const compressPacks = (cannot: string | null, dryRun: boolean, env: Env = process.env): boolean => env.ATLAS_COMPRESS_PACKS === '1' && (dryRun || !cannot);

/** Files this large after compression go up plain, as they always have. */
const ONE_PIECE = 100 * 1024 * 1024;

export function compressed(text: string | Buffer): Buffer {
  const body = Buffer.from(text as string);
  return brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } });
}

/** What the S3 client's PutObject takes for a JSON file, compressed when the switch is on. */
export function storedBody(text: string | Buffer, env: Env = process.env): { Body: string | Buffer; ContentEncoding?: string } {
  return storeCompressed(env) ? { Body: compressed(text), ContentEncoding: 'br' } : { Body: text };
}

const md5 = (body: string | Buffer) => createHash('md5').update(body).digest('hex');

/** The fingerprints R2 may hold for this text: plain, or compressed, whatever the switch says now, so moving it sends nothing again. */
export function* storedFingerprints(text: string | Buffer): Generator<string> {
  yield md5(text);
  yield md5(compressed(text));
}

/** Uploads one JSON file to the public bucket. */
export async function putStoredJson(key: string, text: string): Promise<void> {
  const { Body, ContentEncoding } = storedBody(text);
  if (ContentEncoding && Body.length < ONE_PIECE) await r2PutBytes(key, Body as Buffer, 'application/json', { contentEncoding: ContentEncoding });
  else await r2Put(key, text);
}

export async function putStoredJsonFile(key: string, filePath: string, options: { cacheControl?: string } = {}): Promise<void> {
  const { Body, ContentEncoding } = storeCompressed() ? storedBody(readFileSync(filePath)) : { Body: '', ContentEncoding: undefined };
  if (ContentEncoding && Body.length < ONE_PIECE) await r2PutBytes(key, Body as Buffer, 'application/json', { ...options, contentEncoding: ContentEncoding });
  else await r2PutFile(key, filePath, 'application/json', options);
}
