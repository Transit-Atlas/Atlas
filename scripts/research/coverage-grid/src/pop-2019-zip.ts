#!/usr/bin/env npx tsx
/**
 * CIV-5482, read-only: download one agency's fall-2019 GTFS for the population read, and say which day to read it at.
 *
 *   npx tsx scripts/research/coverage-grid/src/pop-2019-zip.ts --slug ttc --out <dir>
 *
 * Writes <dir>/<slug>.zip and <dir>/<slug>.source.json ({ slug, source, readAt, sha256, ... }).
 * - "url" feeds: the public file in catalog/pop-2019-feeds.json, read at the catalog's refDate.
 * - "history" feeds: the archived zip behind the agency's published 2019 History period (pickZipSource, the same
 *   choice the pinned History rebuild makes), read at that period's own refDate. The 2019 sidecar nearest the catalog's
 *   refDate is used; one outside September-November is flagged (outsideFall). Needs the read-only R2 keys.
 * Uses only list and get; nothing is ever written to R2.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Feed = { source: string; url?: string | null; note?: string };
const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i === -1 ? undefined : process.argv[i + 1]; };
const slug = arg('slug'), out = arg('out');
if (!slug || !out || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error('Usage: pop-2019-zip.ts --slug <slug> --out <dir>');
const catalog = JSON.parse(readFileSync(new URL('../catalog/pop-2019-feeds.json', import.meta.url), 'utf8')) as { refDate: string; feeds: Record<string, Feed> };
const feed = catalog.feeds[slug];
if (!feed) throw new Error(`${slug} is not in catalog/pop-2019-feeds.json`);
mkdirSync(resolve(out), { recursive: true });

/** Days between two YYYYMMDD dates. */
const days = (a: string, b: string) => Math.abs(Date.UTC(+a.slice(0, 4), +a.slice(4, 6) - 1, +a.slice(6)) - Date.UTC(+b.slice(0, 4), +b.slice(4, 6) - 1, +b.slice(6))) / 864e5;
const isFall = (d: string) => d.startsWith('2019') && ['09', '10', '11'].includes(d.slice(4, 6));

let buf: Buffer; let info: Record<string, unknown>;
if (feed.source === 'url' && feed.url) {
  const res = await fetch(feed.url);
  if (!res.ok) throw new Error(`${slug}: ${feed.url} HTTP ${res.status}`);
  buf = Buffer.from(await res.arrayBuffer());
  info = { source: 'url', url: feed.url, readAt: catalog.refDate, outsideFall: !isFall(catalog.refDate) };
} else if (feed.source === 'history') {
  const r2 = await import('../../../../pipeline/r2.js');
  const { pickZipSource } = await import('../../../../pipeline/history-v2-fetch-pinned.js');
  const keys = (await r2.r2ListArchive(`history-v2/${slug}/`)).filter(k => k.endsWith('.json'));
  const reads: Array<{ key: string; periodKey: string; refDate: string; feedSha256?: string }> = [];
  for (const key of keys) {
    const sc = JSON.parse((await r2.r2GetArchive(key)) ?? '{}') as { refDate?: string; feedSha256?: string };
    if (sc.refDate?.startsWith('2019')) reads.push({ key, periodKey: key.slice(key.lastIndexOf('/') + 1, -'.json'.length), refDate: sc.refDate, feedSha256: sc.feedSha256 });
  }
  if (!reads.length) throw new Error(`${slug}: no published 2019 History period`);
  reads.sort((a, b) => days(a.refDate, catalog.refDate) - days(b.refDate, catalog.refDate));
  const period = reads[0];
  const pick = pickZipSource(period.periodKey, period.refDate, period.feedSha256, await r2.r2ListArchive(`gtfs/archive/${slug}/`), null);
  if (pick.source?.kind !== 'r2') throw new Error(`${slug}: no archived zip for History period ${period.periodKey} (${pick.reason ?? 'not in the archive'})`);
  const got = await r2.r2GetArchiveBuffer(pick.source.key);
  if (!got) throw new Error(`${slug}: ${pick.source.key} listed but missing`);
  buf = got;
  info = { source: 'history', periodKey: period.periodKey, archiveKey: pick.source.key, why: pick.source.why, readAt: period.refDate, outsideFall: !isFall(period.refDate) };
} else {
  throw new Error(`${slug}: source "${feed.source}" has no file yet (resolve its fall-2019 URL in catalog/pop-2019-feeds.json first)`);
}
const sha256 = createHash('sha256').update(buf).digest('hex');
writeFileSync(resolve(out, `${slug}.zip`), buf);
writeFileSync(resolve(out, `${slug}.source.json`), `${JSON.stringify({ slug, ...info, sha256, bytes: buf.length }, null, 2)}\n`);
console.log(`${slug}: ${info.source} read at ${info.readAt}${info.outsideFall ? ' (outside fall 2019)' : ''}, ${buf.length} bytes`);
