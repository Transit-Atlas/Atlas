/**
 * CIV-5833 (from CIV-5818; Ryan: docs "auto-updated without us needing to manually do anything"): the R2 inventory
 * ARCHITECTURE.md used to carry as a pasted table. Pure helpers: fold a bucket's object list into per-prefix counts and
 * sizes, and write the report. The listing is in r2-inventory.ts; the weekly cloud run is r2-inventory-weekly.yml.
 */

export interface ObjectEntry { key: string; size: number; lastModified?: string }

export interface PrefixRow { prefix: string; objects: number; bytes: number; newest?: string }

export interface BucketInventory { bucket: string; objects: number; bytes: number; prefixes: PrefixRow[]; error?: string }

/** A key's prefix to `depth` path segments ("atlas/releases/" at depth 2); a key with fewer segments is "(top level)". */
export function prefixOf(key: string, depth: number): string {
  const parts = key.split('/');
  if (parts.length <= 1) return '(top level)';
  return `${parts.slice(0, Math.min(depth, parts.length - 1)).join('/')}/`;
}

/** Counts and sizes per prefix, biggest first, plus the bucket's totals. */
export function foldBucket(bucket: string, objects: Iterable<ObjectEntry>, depth = 2): BucketInventory {
  const rows = new Map<string, PrefixRow>();
  let count = 0, bytes = 0;
  for (const o of objects) {
    count++; bytes += o.size;
    const p = prefixOf(o.key, depth);
    const row = rows.get(p) ?? { prefix: p, objects: 0, bytes: 0 };
    row.objects++; row.bytes += o.size;
    if (o.lastModified && (!row.newest || o.lastModified > row.newest)) row.newest = o.lastModified;
    rows.set(p, row);
  }
  return { bucket, objects: count, bytes, prefixes: [...rows.values()].sort((a, b) => b.bytes - a.bytes || a.prefix.localeCompare(b.prefix)) };
}

/** Bytes in the largest unit that keeps the number at or above 1 (1024-based, one decimal). */
export function humanBytes(n: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n, u = 0;
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++; }
  return u === 0 ? `${v} B` : `${v.toFixed(1)} ${units[u]}`;
}

const count = (n: number) => n.toLocaleString('en-US');

/** The most prefix rows a bucket shows; the rest are added up in one last row, so the report stays a page. */
export const MAX_PREFIX_ROWS = 15;
export function capped(prefixes: PrefixRow[], max = MAX_PREFIX_ROWS): PrefixRow[] {
  if (prefixes.length <= max) return prefixes;
  const rest = prefixes.slice(max - 1);
  return [...prefixes.slice(0, max - 1), {
    prefix: `${rest.length} smaller prefixes`,
    objects: rest.reduce((n, p) => n + p.objects, 0),
    bytes: rest.reduce((n, p) => n + p.bytes, 0),
    newest: rest.map(p => p.newest ?? '').sort().at(-1) || undefined,
  }];
}

/** The report as Markdown: totals per bucket, then each bucket's biggest prefixes. */
export function inventoryMarkdown(buckets: BucketInventory[], when: string, depth = 2): string {
  const unseen = buckets.filter(b => b.error).map(b => b.bucket);
  const lines = [
    '# R2 inventory',
    '',
    `Written automatically by \`npm run r2-inventory\` (CIV-5833), weekly from the cloud (r2-inventory-weekly.yml). Last run: ${when}. Read-only; do not edit by hand.`,
    '',
    ...(unseen.length ? [`**Not the full total.** This run's key can't see ${unseen.length} of the ${buckets.length} buckets: ${unseen.join(', ')}.`, ''] : []),
    '| Bucket | Objects | Size |',
    '|---|---:|---:|',
    ...buckets.map(b => `| ${b.bucket} | ${b.error ? 'not listed' : count(b.objects)} | ${b.error ? b.error : humanBytes(b.bytes)} |`),
  ];
  for (const b of buckets) {
    if (b.error) continue;
    lines.push('', `## ${b.bucket}`, '', `By prefix (${depth} ${depth === 1 ? 'level' : 'levels'} deep), biggest first.`, '', '| Prefix | Objects | Size | Newest object |', '|---|---:|---:|---|');
    for (const p of capped(b.prefixes)) lines.push(`| ${p.prefix.endsWith('/') ? `\`${p.prefix}\`` : p.prefix} | ${count(p.objects)} | ${humanBytes(p.bytes)} | ${p.newest ? p.newest.slice(0, 10) : ''} |`);
  }
  return `${lines.join('\n')}\n`;
}
