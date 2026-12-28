/**
 * CIV-2914: the one way local code reads the private Live bucket (MCP_LIVE_BUCKET: Live analysis, Studio's files, the
 * MCP's Live files), with the READ-ONLY keys from their own key file (mcp-coverage.ts mainCheckoutEnv and
 * liveReadKeysFile, CIV-5732; the write keys never enter this process). Without them it throws: a reader that quietly answered
 * "nothing" would look like missing data, not a missing key.
 */
import '../scripts/ops/count-reads.mjs';
import { s3Text, partText, type StoredPart } from '../shared/storedText.js';
import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { r2ReadClient } from '../shared/r2ReadClient.js';
import { mainCheckoutEnv } from './mcp-coverage.js';

export interface PrivateBucket {
  /** A file's text, or with `part` the text of one file joined in it (CIV-7705); null when it isn't there. */
  get(key: string, part?: StoredPart): Promise<string | null>;
  /** Every key under a prefix. */
  list(prefix: string): Promise<string[]>;
}

export const NO_READ_KEYS = 'The private Live bucket needs the read-only keys (R2_ACCOUNT_ID, R2_LIVE_READ_ACCESS_KEY_ID and R2_LIVE_READ_SECRET_ACCESS_KEY, and MCP_LIVE_BUCKET) in ~/.config/atlas-live-read/keys.env: run `npx tsx scripts/ops/setup-live-read-keys.ts` once to copy them there.';

/**
 * #1928: the Live bucket's own read-only token, both values or neither. CIV-4288: no fallback to R2_RO_*: the Live
 * buckets refuse that token (403 on 2026-12-07), so falling back turned a missing key into a confusing "access denied".
 */
export function liveReadKeys(env: Partial<Record<string, string>>): { accessKeyId?: string; secretAccessKey?: string } {
  if (env.R2_LIVE_READ_ACCESS_KEY_ID && env.R2_LIVE_READ_SECRET_ACCESS_KEY) return { accessKeyId: env.R2_LIVE_READ_ACCESS_KEY_ID, secretAccessKey: env.R2_LIVE_READ_SECRET_ACCESS_KEY };
  return {};
}

let shared: PrivateBucket | null = null;

export function privateBucket(): PrivateBucket {
  if (shared) return shared;
  const env = mainCheckoutEnv();
  const { R2_ACCOUNT_ID: account, MCP_LIVE_BUCKET: bucket } = env;
  const { accessKeyId, secretAccessKey } = liveReadKeys(env);
  if (!account || !accessKeyId || !secretAccessKey || !bucket) throw new Error(NO_READ_KEYS);
  const s3 = r2ReadClient(account, accessKeyId, secretAccessKey);
  shared = {
    async get(key, part) {
      try {
        if (part) return partText(await (await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=${part.offset}-${part.offset + part.length - 1}` }))).Body!.transformToByteArray(), part);
        return await s3Text(await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key })));
      } catch (e) { if ((e as { name?: string }).name === 'NoSuchKey') return null; throw e; }
    },
    async list(prefix) {
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const r = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
        for (const o of r.Contents ?? []) if (o.Key) keys.push(o.Key);
        token = r.IsTruncated ? r.NextContinuationToken : undefined;
      } while (token);
      return keys;
    },
  };
  return shared;
}
