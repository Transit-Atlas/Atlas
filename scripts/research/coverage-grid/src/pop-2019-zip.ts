#!/usr/bin/env npx tsx
/**
 * CIV-5482, read-only: download one agency's fall-2019 GTFS for the population read, and say which day to read it at.
 *
 *   npx tsx scripts/research/coverage-grid/src/pop-2019-zip.ts --slug ttc --out <dir>
 *
 * Writes <dir>/<slug>.zip and <dir>/<slug>.source.json ({ slug, source, readAt, sha256, ... }).
 * The source is found per agency, in this order; the first zip whose own calendar covers the read day wins:
 *   0. a "url" pinned in catalog/pop-2019-feeds.json;
 *   1. History: the archived zip behind a published 2019 History period (pickZipSource), else the zip the agency config
 *      names for that period (historyZipUrls); the period nearest the catalog's refDate first;
 *   2. the Mobility Database datasets of the agency's feed ids (public hosted URLs); needs MDB_REFRESH_TOKEN (the
 *      Actions secret) or ~/.config/atlas-mdb/token;
 *   3. Atlas's own archive (gtfs/archive/<slug>/): a zip whose calendar covers the day.
 * An agency with none fails loudly, listing what each step said. source.json records the step as "source".
 * Uses only list and get; nothing is ever written to R2.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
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
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 200);

const hist = await import('../../../../pipeline/history-v2-fetch-pinned.js');
const agencyConfig = JSON.parse(readFileSync(resolve('config/agencies', `${slug}.json`), 'utf8')) as { historyMdbFeedIds?: string[]; historyZipUrls?: Record<string, string>; mdbFeedUrl?: string; feedUrl?: string };
const hasR2 = !!(process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_ACCOUNT_ID && process.env.R2_ARCHIVE_BUCKET_NAME);
const r2 = hasR2 ? await import('../../../../pipeline/r2.js') : null;

type Got = { buf: Buffer; info: Record<string, unknown>; readAt: string };
const tried: string[] = [];

/** Accept a zip when its own calendar covers the catalog's read day (or, failing that, the period's own day). */
async function accept(buf: Buffer, info: Record<string, unknown>, alt?: string, trusted = false): Promise<Got | null> {
  const range = await hist.zipServiceRange(buf);
  const covers = (d: string) => !!range && range.start <= d && d <= range.end;
  const readAt = covers(catalog.refDate) ? catalog.refDate : alt && covers(alt) ? alt : trusted && alt ? alt : null;
  if (!readAt) { tried.push(`${String(info.url ?? info.archiveKey)}: calendar ${range ? `${range.start}-${range.end}` : 'unreadable'} does not cover ${catalog.refDate}`); return null; }
  return { buf, info: { ...info, serviceRange: range }, readAt };
}
async function download(url: string): Promise<Buffer | null> {
  const res = await fetch(url);
  if (!res.ok) { tried.push(`${url}: HTTP ${res.status}`); return null; }
  return Buffer.from(await res.arrayBuffer());
}

async function fromHistory(): Promise<Got | null> {
  // The published 2019 periods (R2 sidecars), else the 2019 keys of the agency config's own period zips.
  const periods: Array<{ periodKey: string; refDate: string; feedSha256?: string }> = [];
  if (r2) {
    try {
      for (const key of (await r2.r2ListArchive(`history-v2/${slug}/`)).filter(k => k.endsWith('.json'))) {
        const sc = JSON.parse((await r2.r2GetArchive(key)) ?? '{}') as { refDate?: string; feedSha256?: string };
        if (sc.refDate?.startsWith('2019')) periods.push({ periodKey: key.slice(key.lastIndexOf('/') + 1, -'.json'.length), refDate: sc.refDate, feedSha256: sc.feedSha256 });
      }
    } catch (e) { tried.push(`history sidecars: ${reason(e)}`); }
  } else tried.push('history sidecars: no R2 keys');
  for (const k of Object.keys(agencyConfig.historyZipUrls ?? {})) if (k.startsWith('2019') && !periods.some(p => p.periodKey === k)) periods.push({ periodKey: k, refDate: k });
  if (!periods.length) { tried.push('history: no 2019 period'); return null; }
  periods.sort((a, b) => days(a.refDate, catalog.refDate) - days(b.refDate, catalog.refDate));
  const archiveKeys = r2 ? await r2.r2ListArchive(`gtfs/archive/${slug}/`).catch(() => [] as string[]) : [];
  for (const p of periods) {
    const base = { periodKey: p.periodKey, periodRefDate: p.refDate };
    const pick = hist.pickZipSource(p.periodKey, p.refDate, p.feedSha256, archiveKeys, null);
    if (pick.source?.kind === 'r2' && r2) {
      const buf = await r2.r2GetArchiveBuffer(pick.source.key);
      const got = buf && await accept(buf, { how: 'history-archive', ...base, archiveKey: pick.source.key, why: pick.source.why }, p.refDate, true);
      if (got) return got;
    } else tried.push(`history ${p.periodKey}: ${pick.reason ?? 'no archived zip'}`);
    const cfg = hist.configZipSource(p.periodKey, agencyConfig.historyZipUrls);
    if (cfg.source?.kind === 'url') {
      const buf = await download(cfg.source.url);
      const got = buf && await accept(buf, { how: 'history-config-url', ...base, url: cfg.source.url, why: cfg.source.why }, p.refDate);
      if (got) return got;
    }
  }
  return null;
}

async function mdbToken(): Promise<string | null> {
  if (process.env.MDB_REFRESH_TOKEN) return process.env.MDB_REFRESH_TOKEN;
  const f = resolve(homedir(), '.config/atlas-mdb/token');
  return existsSync(f) ? readFileSync(f, 'utf8').trim() : null;
}
async function fromMdb(): Promise<Got | null> {
  const ids = hist.mdbFeedIdsOf(agencyConfig);
  if (!ids.length) { tried.push('mdb: no feed id in the agency config'); return null; }
  const refresh = await mdbToken();
  if (!refresh) { tried.push('mdb: no MDB_REFRESH_TOKEN'); return null; }
  const API = 'https://api.mobilitydatabase.org/v1';
  const tok = await fetch(`${API}/tokens`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: refresh }) });
  if (!tok.ok) { tried.push(`mdb: token exchange HTTP ${tok.status}`); return null; }
  const { access_token } = await tok.json() as { access_token: string };
  const feedsById: Array<{ id: string; feeds: ReturnType<typeof hist.mdbDatasetsAsArchive> }> = [];
  for (const id of ids) {
    const all: Array<Parameters<typeof hist.mdbDatasetsAsArchive>[0][number]> = [];
    try {
      for (let offset = 0; ; offset += 100) {
        const res = await fetch(`${API}/gtfs_feeds/${id}/datasets?limit=100&offset=${offset}`, { headers: { Authorization: `Bearer ${access_token}` } });
        if (!res.ok) throw new Error(`datasets HTTP ${res.status}`);
        const page = await res.json() as typeof all;
        if (!Array.isArray(page) || !page.length) break;
        all.push(...page);
        if (page.length < 100) break;
      }
      feedsById.push({ id, feeds: hist.mdbDatasetsAsArchive(all) });
    } catch (e) { tried.push(`mdb ${id}: ${reason(e)}`); }
  }
  const pick = hist.pickMdbSourceAcross(catalog.refDate, feedsById);
  if (!pick.source) { tried.push(`mdb: ${pick.reason}`); return null; }
  // The pick first, then the other datasets in force (and download-dated neighbours); the first calendar that covers wins.
  const urls = [...new Set([(pick.source as { url: string }).url, ...pick.candidates])];
  for (const url of urls) {
    const buf = await download(url);
    const got = buf && await accept(buf, { how: 'mdb', url, why: pick.source.why });
    if (got) return got;
  }
  return null;
}

async function fromArchive(): Promise<Got | null> {
  if (!r2) { tried.push('archive: no R2 keys'); return null; }
  const keys = (await r2.r2ListArchive(`gtfs/archive/${slug}/`)).filter(k => k.endsWith('.zip'));
  // Name stems are the feed's end date (or "unknown"): a 2019 calendar can only be in a zip that ends by mid-2020, or an unnamed one.
  const stem = (k: string) => k.slice(k.lastIndexOf('/') + 1).split('-')[0];
  for (const key of keys.filter(k => stem(k) === 'unknown' || (stem(k) >= catalog.refDate && stem(k) <= '20200731')).sort()) {
    const buf = await r2.r2GetArchiveBuffer(key);
    const got = buf && await accept(buf, { how: 'atlas-archive', archiveKey: key });
    if (got) return got;
  }
  tried.push(`archive: ${keys.length} zip(s), none covers ${catalog.refDate}`);
  return null;
}

let got: Got | null = null;
if (feed.source === 'url' && feed.url) {
  const buf = await download(feed.url);
  got = buf && await accept(buf, { how: 'catalog-url', url: feed.url, ...(feed.note ? { note: feed.note } : {}) });
}
for (const step of [fromHistory, fromMdb, fromArchive]) {
  if (got) break;
  try { got = await step(); } catch (e) { tried.push(`${step.name}: ${reason(e)}`); }
}
if (!got) throw new Error(`${slug}: no fall-2019 zip from the catalog URL, History, the Mobility Database or the Atlas archive. ${tried.join(' | ')}`);

const { buf, info, readAt } = got;
const sha256 = createHash('sha256').update(buf).digest('hex');
const outsideFall = !isFall(readAt);
writeFileSync(resolve(out, `${slug}.zip`), buf);
writeFileSync(resolve(out, `${slug}.source.json`), `${JSON.stringify({ slug, source: info.how, ...info, readAt, outsideFall, sha256, bytes: buf.length }, null, 2)}\n`);
console.log(`${slug}: ${info.how} read at ${readAt}${outsideFall ? ' (outside fall 2019)' : ''}, ${buf.length} bytes`);
