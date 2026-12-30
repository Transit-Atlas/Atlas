/**
 * CIV-5833: `npm run -s r2-inventory [-- --out <file>] [--depth N]` prints (or writes) the R2 inventory: every bucket's
 * object count and size, by prefix. Read-only: it only lists.
 *
 * Keys: R2_ACCOUNT_ID with R2_INVENTORY_ACCESS_KEY_ID / R2_INVENTORY_SECRET_ACCESS_KEY (the cloud run's read-only pair),
 * else, on the Mac, ~/.config/atlas/cf-r2-read.env (CLOUDFLARE_ACCOUNT_ID, R2_ADMIN_READ_*). The buckets are R2's own
 * list when the key may list buckets, else R2_INVENTORY_BUCKETS (space-separated).
 */
import '../../shared/count-reads.mjs';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ListBucketsCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { r2ReadClient } from '../../shared/r2ReadClient';
import { type BucketInventory, type ObjectEntry, foldBucket, inventoryMarkdown } from './r2Inventory';

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const depth = Math.max(1, Number(opt('--depth')) || 2);
const out = opt('--out');

const env: Record<string, string | undefined> = { ...process.env };
const local = join(homedir(), '.config', 'atlas', 'cf-r2-read.env');
// Only where the key isn't set at all: one set to nothing means no key (CIV-7888).
if (env.R2_INVENTORY_ACCESS_KEY_ID === undefined && existsSync(local)) {
  for (const l of readFileSync(local, 'utf8').split('\n')) {
    const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  env.R2_ACCOUNT_ID ??= env.CLOUDFLARE_ACCOUNT_ID;
  env.R2_INVENTORY_ACCESS_KEY_ID = env.R2_ADMIN_READ_ACCESS_KEY_ID;
  env.R2_INVENTORY_SECRET_ACCESS_KEY = env.R2_ADMIN_READ_SECRET_ACCESS_KEY;
}
const { R2_ACCOUNT_ID: account, R2_INVENTORY_ACCESS_KEY_ID: id, R2_INVENTORY_SECRET_ACCESS_KEY: secret } = env;
if (!account || !id || !secret) { console.error('No read-only R2 key: set R2_ACCOUNT_ID and R2_INVENTORY_ACCESS_KEY_ID / _SECRET_ACCESS_KEY.'); process.exit(2); }

const s3 = r2ReadClient(account, id, secret);

async function bucketNames(): Promise<string[]> {
  try {
    const r = await s3.send(new ListBucketsCommand({}));
    const names = (r.Buckets ?? []).map(b => b.Name!).filter(Boolean);
    if (names.length) return names.sort();
  } catch { /* an Object Read key may not list buckets */ }
  const fixed = (env.R2_INVENTORY_BUCKETS ?? '').split(/\s+/).filter(Boolean);
  if (!fixed.length) { console.error('The key cannot list buckets and R2_INVENTORY_BUCKETS is empty.'); process.exit(2); }
  return fixed.sort();
}

async function* objects(bucket: string): AsyncGenerator<ObjectEntry> {
  let token: string | undefined;
  do {
    const r = await s3.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token }));
    for (const o of r.Contents ?? []) yield { key: o.Key!, size: o.Size ?? 0, lastModified: o.LastModified?.toISOString() };
    token = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);
}

async function collect(bucket: string): Promise<BucketInventory> {
  const list: ObjectEntry[] = [];
  try { for await (const o of objects(bucket)) list.push(o); } catch (e) {
    return { bucket, objects: 0, bytes: 0, prefixes: [], error: `refused (${(e as { name?: string }).name ?? 'error'})` };
  }
  return foldBucket(bucket, list, depth);
}

const inventory: BucketInventory[] = [];
for (const b of await bucketNames()) inventory.push(await collect(b));
if (inventory.every(b => b.error)) { console.error(`No bucket could be listed: ${inventory.map(b => `${b.bucket} ${b.error}`).join(', ')}.`); process.exit(1); }
const md = inventoryMarkdown(inventory, new Date().toISOString().replace(/\.\d+Z$/, 'Z'), depth);
if (out) { writeFileSync(out, md); console.log(`Wrote ${out}: ${inventory.length} buckets.`); } else process.stdout.write(md);
