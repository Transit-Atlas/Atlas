#!/usr/bin/env npx tsx
/**
 * CIV-1430: download, READ-ONLY, what a pinned History v2 rebuild needs for one agency:
 *
 *   npx tsx pipeline/history-v2-fetch-pinned.ts --slug mbta --out <dir> [--latest-only]
 *
 *   <dir>/published/history-v2/{slug}/{periodKey}.json   every published sidecar (private archive bucket)
 *   <dir>/zips/{periodKey}.zip                           the feed each was built from
 *   <dir>/sources.json                                   which zip each period got, or why none
 *   <dir>/versions.json                                  (--plan-only, CIV-5110) every archived zip and MDB dataset
 *
 * A period's zip is, in order: the archived zip whose content hash the sidecar records (feedSha256), an archived
 * zip gtfs/archive/{slug}/ named by the period key, then (MBTA only) MBTA's own archive
 * (cdn.mbta.com/archive/archived_feeds.txt): the file named by the period key, the feed ending on it, then the
 * one feed in force on the sidecar's refDate; then (CIV-1862, any agency whose config names an MDB feed id, with
 * MDB_REFRESH_TOKEN set) the Mobility Database dataset in force on refDate (pickMdbSource). Uses only list and
 * get; nothing is ever written to R2.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isEntryPoint, parseFlags } from './historyPublishLib.js';
import { selectArchiveForAgency, type ArchiveObject } from './archiveSelection.js';
import { supplementalArchiveStem } from './agencyFeeds.js';
import { feedSetSha256 } from './feedPeek.js';

/**
 * CIV-3209: a superseding rebuild (--latest-only) reads the period History shows now, so when several archived zips
 * carry its period key it takes the one reprocess and the map read (selectArchiveForAgency: the newest upload), not
 * the first by name. TransLink has 10 zips for 20270103; the first by name gave figures neither History nor the map shows.
 */
export interface LatestOnlyRead { key: string; refDate?: string; routes?: Record<string, unknown>; supplementalRoutes?: Record<string, string[]> | null }

/** CIV-3495: a sidecar whose every route came from a supplemental feed (a rail-only period, CIV-437). */
export function isSupplementalOnly(r: LatestOnlyRead): boolean {
  const supp = new Set(Object.values(r.supplementalRoutes ?? {}).flat());
  const keys = Object.keys(r.routes ?? {});
  return supp.size > 0 && keys.length > 0 && keys.every(k => supp.has(k));
}

/**
 * CIV-3495: the period a superseding rebuild reads: the latest refDate among sidecars holding main-feed routes.
 * LA Metro's latest sidecar by refDate is its rail-only period (6 rail routes); its bus routes sit in the period before.
 */
export function latestMainSidecar<T extends LatestOnlyRead>(reads: readonly T[]): T | undefined {
  return [...reads].filter(r => !isSupplementalOnly(r)).sort((a, b) => (a.refDate ?? '').localeCompare(b.refDate ?? '') || a.key.localeCompare(b.key)).at(-1);
}

/** CIV-3495: extra backfill flags for the kept period: --bus-only when the agency has supplemental feeds but the period
 *  holds none of their routes (it was built bus-only); null when it holds some (a merged period, not supported here). */
export function latestOnlyBackfillArgs(supplementalFeedUrls: readonly string[], kept: LatestOnlyRead): string[] | null {
  if (supplementalFeedUrls.length === 0) return [];
  return Object.values(kept.supplementalRoutes ?? {}).flat().length === 0 ? ['--bus-only'] : null;
}

/**
 * CIV-5040: how a published period of an agency with supplemental feeds (SEPTA's rail) is rebuilt. 'bus-only': the
 * sidecar holds no supplemental routes, so it was built with --bus-only and is rebuilt that way; 'merged': it holds
 * both, so the rebuild needs the same supplemental zip; 'rail-only': only supplemental routes (CIV-437, its own
 * --rail-only run), not rebuilt here. 'main-only': the agency has no supplemental feeds.
 */
export type SupplementalPlan = 'main-only' | 'bus-only' | 'merged' | 'rail-only';
export function supplementalPlanFor(supplementalFeedUrls: readonly string[], sidecar: LatestOnlyRead): SupplementalPlan {
  if (supplementalFeedUrls.length === 0) return 'main-only';
  if (Object.values(sidecar.supplementalRoutes ?? {}).flat().length === 0) return 'bus-only';
  return isSupplementalOnly(sidecar) ? 'rail-only' : 'merged';
}

/**
 * CIV-5040: a supplemental feed's archived zips are named by that feed's own end date (rawFeedArchiveKey), not by the
 * main feed's period, so the period's one is found by content: the zip whose set hash with the period's main zip
 * (feedSetSha256, main then supplemental) is the sidecar's feedSha256. Candidates are tried nearest first: ending on
 * or after the period's refDate, earliest first, then the rest, latest first. Null when none matches.
 */
export function supplementalCandidateOrder(keys: readonly string[], refDate: string): string[] {
  const end = (k: string) => (k.slice(k.lastIndexOf('/') + 1).match(/^(\d{8})/) ?? [])[1] ?? '';
  const zips = keys.filter(k => k.endsWith('.zip'));
  const after = zips.filter(k => end(k) >= refDate).sort((a, b) => end(a).localeCompare(end(b)) || a.localeCompare(b));
  const before = zips.filter(k => end(k) < refDate).sort((a, b) => end(b).localeCompare(end(a)) || a.localeCompare(b));
  return [...after, ...before];
}

export async function matchSupplementalZip(
  mainZip: Buffer, feedSha256: string, candidates: readonly string[], read: (key: string) => Promise<Buffer | null>,
): Promise<{ key: string; buf: Buffer } | null> {
  for (const key of candidates) {
    const buf = await read(key);
    if (buf && feedSetSha256([mainZip, buf]) === feedSha256) return { key, buf };
  }
  return null;
}

export function pickLatestPeriodZip(
  candidates: readonly string[], objects: readonly ArchiveObject[], agency: { lastFeedExpiry?: string | null; lastRawArchiveKey?: string | null },
): { key: string; why: string } | { key: null; why: string } {
  const sel = selectArchiveForAgency(objects.filter(o => candidates.includes(o.key)), agency);
  return sel.ok
    ? { key: sel.key, why: `${candidates.length} archived zips named by the period key; ${sel.reason}, the archive pick reprocess uses` }
    : { key: null, why: `${candidates.length} archived zips named by the period key; ${sel.reason}` };
}

export interface ArchiveFeed { startDate: string; endDate: string; version: string; url: string }

export function parseMbtaArchiveIndex(text: string): ArchiveFeed[] {
  return text.trim().split(/\r?\n/).slice(1).flatMap(line => {
    const fields = line.match(/(?:"([^"]*)"|([^,]*))(?:,|$)/g)?.map(f => f.replace(/,$/, '').replace(/^"|"$/g, '')) ?? [];
    if (fields.length < 4 || !/^\d{8}$/.test(fields[0])) return [];
    return [{ startDate: fields[0], endDate: fields[1], version: fields[2], url: fields[3] }];
  });
}

/** One Mobility Database dataset (GET /v1/gtfs_feeds/{id}/datasets). Dates are YYYY-MM-DD. */
export interface MdbDataset { id: string; downloaded_at: string; hosted_url: string; hash?: string; service_date_range_start?: string; service_date_range_end?: string; feed_start_date?: string; feed_end_date?: string }

/** The MDB feed id (mdb-NNN) an agency config names, from mdbFeedUrl or an MDB feedUrl. */
export function mdbFeedIdOf(agency: { mdbFeedUrl?: string; feedUrl?: string }): string | null {
  for (const url of [agency.mdbFeedUrl, agency.feedUrl]) {
    const m = url?.match(/files\.mobilitydatabase\.org\/(mdb-\d+)\//);
    if (m) return m[1];
  }
  return null;
}

/**
 * CIV-1862: the Mobility Database's stored datasets as archive feeds, one per distinct file (same hash kept once,
 * the earliest download), with the service window each dataset states. Datasets with no stated window are left out.
 */
export function mdbDatasetsAsArchive(datasets: readonly MdbDataset[]): ArchiveFeed[] {
  const ymd = (d: string | undefined) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10).replace(/-/g, '') : null);
  const byHash = new Map<string, MdbDataset>();
  for (const d of [...datasets].sort((a, b) => a.downloaded_at.localeCompare(b.downloaded_at))) {
    const key = d.hash ?? d.id;
    if (!byHash.has(key)) byHash.set(key, d);
  }
  return [...byHash.values()].flatMap(d => {
    const start = ymd(d.service_date_range_start ?? d.feed_start_date);
    const end = ymd(d.service_date_range_end ?? d.feed_end_date);
    if (!start || !end || !d.hosted_url) return [];
    return [{ startDate: start, endDate: end, version: `${d.id} (downloaded ${d.downloaded_at.slice(0, 10)})`, url: d.hosted_url }];
  });
}

/** CIV-5110: the MDB feed ids MDB_FEED_IDS names for a slug ("slug=mdb-1+mdb-2,other=mdb-3"), or null when it names none. */
export function mdbFeedIdsFromEnv(raw: string | undefined, slug: string): string[] | null {
  for (const part of (raw ?? '').split(',')) {
    const [s, ids] = part.trim().split('=');
    if (s !== slug || !ids) continue;
    const list = ids.split('+').map(id => id.trim()).filter(id => /^mdb-\d+$/.test(id));
    return list.length ? list : null;
  }
  return null;
}

/**
 * CIV-1862: a period's feed from the Mobility Database, when the archive has none. The feeds in force on refDate;
 * with several, the one downloaded last on or before refDate (the file a run on that date would have read), else
 * the earliest after it. The pinned rebuild's per-route match decides which routes it may flag, so a near miss
 * flags nothing.
 */
export function pickMdbSource(refDate: string, feeds: readonly ArchiveFeed[]): { source: ZipSource | null; reason?: string; candidates: string[] } {
  const inForce = feeds.filter(f => f.startDate <= refDate && refDate <= f.endDate);
  if (inForce.length === 0) return { source: null, reason: `no Mobility Database dataset in force on ${refDate}`, candidates: [] };
  const downloaded = (f: ArchiveFeed) => (f.version.match(/downloaded (\d{4})-(\d{2})-(\d{2})/)?.slice(1).join('') ?? '');
  const before = inForce.filter(f => downloaded(f) <= refDate).sort((a, b) => downloaded(b).localeCompare(downloaded(a)));
  const after = inForce.filter(f => downloaded(f) > refDate).sort((a, b) => downloaded(a).localeCompare(downloaded(b)));
  const pick = before[0] ?? after[0];
  return {
    source: { kind: 'url', url: pick.url, why: `Mobility Database ${pick.version}, in force ${pick.startDate}-${pick.endDate}${inForce.length > 1 ? ` (${before[0] ? 'last downloaded on or before' : 'first downloaded after'} refDate, of ${inForce.length} in force)` : ''}` },
    candidates: inForce.map(f => f.url),
  };
}

export type ZipSource ={ kind: 'r2'; key: string; why: string } | { kind: 'url'; url: string; why: string };

/** Pick a period's zip from the archive keys and (MBTA) the official index. Null with a reason when none fits. */
export function pickZipSource(
  periodKey: string, refDate: string, feedSha256: string | undefined, archiveKeys: string[], index: ArchiveFeed[] | null,
): { source: ZipSource | null; reason?: string; candidates: string[] } {
  const zips = archiveKeys.filter(k => k.endsWith('.zip')).sort();
  const stem = (k: string) => k.slice(k.lastIndexOf('/') + 1, -'.zip'.length);
  if (feedSha256) {
    const hit = zips.find(k => stem(k).endsWith(`-${feedSha256.slice(0, 16)}`));
    if (hit) return { source: { kind: 'r2', key: hit, why: 'content hash matches the sidecar feedSha256' }, candidates: [hit] };
  }
  const named = zips.filter(k => stem(k) === periodKey || stem(k).startsWith(`${periodKey}-`));
  if (named.length > 0) return { source: { kind: 'r2', key: named[0], why: `archived zip named by the period key${named.length > 1 ? ` (first of ${named.length})` : ''}` }, candidates: named };
  if (index) {
    const base = (u: string) => u.slice(u.lastIndexOf('/') + 1);
    const byName = index.find(f => base(f.url) === `${periodKey}.zip`);
    // The backfill named each zip by its archive file, so the file named by the period key is the source even when
    // the sidecar's refDate falls after the index's listed end date (the feed's own calendar runs longer).
    if (byName) return { source: { kind: 'url', url: byName.url, why: `MBTA archive file named by the period key (listed ${byName.startDate}-${byName.endDate})` }, candidates: [byName.url] };
    const byEnd = index.filter(f => f.endDate === periodKey && f.startDate <= refDate && refDate <= f.endDate);
    if (byEnd.length === 1) return { source: { kind: 'url', url: byEnd[0].url, why: 'MBTA archive feed ending on the period key, in force on refDate' }, candidates: byEnd.map(f => f.url) };
    const inForce = index.filter(f => f.startDate <= refDate && refDate <= f.endDate);
    if (inForce.length === 1) return { source: { kind: 'url', url: inForce[0].url, why: 'the one MBTA archive feed in force on refDate' }, candidates: [inForce[0].url] };
    if (inForce.length > 1) return { source: null, reason: `${inForce.length} MBTA archive feeds are in force on ${refDate}; none is named by or ends on ${periodKey}`, candidates: inForce.map(f => f.url) };
  }
  return { source: null, reason: `no archived zip for period ${periodKey}${index ? ' and no MBTA archive feed in force on ' + refDate : ''}`, candidates: [] };
}

const MDB_API = 'https://api.mobilitydatabase.org/v1';

/** Every stored dataset of one MDB feed (read-only API calls). */
async function fetchMdbDatasets(feedId: string, refreshToken: string): Promise<MdbDataset[]> {
  const tok = await fetch(`${MDB_API}/tokens`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: refreshToken }) });
  if (!tok.ok) throw new Error(`token exchange: HTTP ${tok.status}`);
  const { access_token } = await tok.json() as { access_token: string };
  const all: MdbDataset[] = [];
  for (let offset = 0; ; offset += 100) {
    const res = await fetch(`${MDB_API}/gtfs_feeds/${feedId}/datasets?limit=100&offset=${offset}`, { headers: { Authorization: `Bearer ${access_token}` } });
    if (!res.ok) throw new Error(`datasets: HTTP ${res.status}`);
    const page = await res.json() as MdbDataset[];
    if (!Array.isArray(page) || page.length === 0) break;
    all.push(...page);
    if (page.length < 100) break;
  }
  return all;
}

async function main(): Promise<void> {
  await import('./loadEnv.js');
  const { values, bools } = parseFlags(process.argv.slice(2), ['--slug', '--out'], ['--latest-only', '--plan-only']);
  const slug = values['--slug'];
  const out = values['--out'];
  if (!slug || !out || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error('Usage: history-v2-fetch-pinned.ts --slug <slug> --out <dir>');
  const r2 = await import('./r2.js');
  const pubDir = resolve(out, 'published', 'history-v2', slug);
  const zipDir = resolve(out, 'zips');
  mkdirSync(pubDir, { recursive: true });
  mkdirSync(zipDir, { recursive: true });
  // CIV-5040: an agency with supplemental feeds (SEPTA's rail) splits its periods by how each was built (supplementalPlanFor).
  const indexAgency = (JSON.parse(readFileSync(resolve('public/data/index.json'), 'utf8')) as { agencies: Array<{ slug: string; supplementalFeedUrls?: string[] }> }).agencies.find(a => a.slug === slug);
  const supplementalUrls = indexAgency?.supplementalFeedUrls ?? [];
  const busOnlyDir = resolve(out, 'zips-bus-only');
  const supplementalDir = resolve(out, 'supplemental-1');
  let supplementalKeys: string[] | null = null;
  const supplementalCache = new Map<string, Buffer | null>();
  const readSupplemental = async (key: string) => {
    if (!supplementalCache.has(key)) supplementalCache.set(key, await r2.r2GetArchiveBuffer(key));
    return supplementalCache.get(key)!;
  };

  let sidecarKeys = (await r2.r2ListArchive(`history-v2/${slug}/`)).filter(k => k.endsWith('.json')).sort();
  // CIV-3209: --latest-only keeps just the period History shows (the latest refDate), for a superseding rebuild.
  // CIV-3495: the latest main-feed period; a rail-only sidecar (CIV-437) is skipped.
  if (bools.has('--latest-only')) {
    const reads = await Promise.all(sidecarKeys.map(async key => ({ ...(JSON.parse((await r2.r2GetArchive(key)) ?? '{}') as Omit<LatestOnlyRead, 'key'>), key })));
    const latest = latestMainSidecar(reads);
    if (!latest) throw new Error(`${slug}: no published sidecar holds main-feed routes`);
    const skipped = reads.filter(r => r.key !== latest.key && isSupplementalOnly(r) && (r.refDate ?? '') > (latest.refDate ?? ''));
    console.log(`${slug}: --latest-only keeps ${latest.key} (read ${latest.refDate})${skipped.length ? `; skipped later supplemental-only ${skipped.map(r => r.key).join(', ')}` : ''}`);
    sidecarKeys = [latest.key];
    // A main-feed-only period of an agency with supplemental feeds was built with --bus-only, and is rebuilt the same way.
    const indexJson = JSON.parse(readFileSync(resolve('public/data/index.json'), 'utf8')) as { agencies: Array<{ slug: string; supplementalFeedUrls?: string[] }> };
    const urls = indexJson.agencies.find(a => a.slug === slug)?.supplementalFeedUrls ?? [];
    const backfillArgs = latestOnlyBackfillArgs(urls, latest);
    if (backfillArgs === null) throw new Error(`${slug}: ${latest.key} holds supplemental-feed routes; a superseding rebuild of a merged period isn't supported`);
    writeFileSync(resolve(out, 'backfill-args.txt'), backfillArgs.join('\n'));
    if (backfillArgs.length) console.log(`${slug}: backfill args ${backfillArgs.join(' ')} (the period holds main-feed routes only)`);
  }
  const archiveKeys = await r2.r2ListArchive(`gtfs/archive/${slug}/`);
  console.log(`${slug}: ${sidecarKeys.length} published sidecar(s), ${archiveKeys.length} archived object(s)`);
  let index: ArchiveFeed[] | null = null;
  if (slug === 'mbta') {
    const res = await fetch('https://cdn.mbta.com/archive/archived_feeds.txt');
    if (!res.ok) throw new Error(`MBTA archive index: HTTP ${res.status}`);
    index = parseMbtaArchiveIndex(await res.text());
    console.log(`MBTA archive index: ${index.length} feeds`);
  }
  // CIV-1862: the Mobility Database's stored datasets, read when the archive (and MBTA's index) has no feed.
  let mdbFeeds: ArchiveFeed[] | null = null;
  let mdbNote = '';
  const agencyConfig = JSON.parse(readFileSync(resolve('config/agencies', `${slug}.json`), 'utf8')) as { mdbFeedUrl?: string; feedUrl?: string };
  // CIV-5110: a read-only listing may name other MDB feed ids for a slug (an agency whose feed moved to a new id, or
  // whose config names none): MDB_FEED_IDS="hamilton=mdb-2358+mdb-2618,grt=mdb-721+mdb-3150". Only --plan-only reads it.
  const overrideIds = bools.has('--plan-only') ? mdbFeedIdsFromEnv(process.env.MDB_FEED_IDS, slug) : null;
  const mdbIds = overrideIds ?? [mdbFeedIdOf(agencyConfig)].filter((id): id is string => id != null);
  const mdbId = mdbIds.join('+') || null;
  if (!mdbId) mdbNote = 'no Mobility Database feed id in the agency config';
  else if (!process.env.MDB_REFRESH_TOKEN) mdbNote = 'MDB_REFRESH_TOKEN not set';
  else {
    try {
      const datasets: MdbDataset[] = [];
      for (const id of mdbIds) datasets.push(...await fetchMdbDatasets(id, process.env.MDB_REFRESH_TOKEN));
      mdbFeeds = mdbDatasetsAsArchive(datasets);
      console.log(`Mobility Database ${mdbId}: ${mdbFeeds.length} distinct dataset(s) with a service window`);
    } catch (error) {
      mdbNote = `Mobility Database ${mdbId}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  // CIV-5110: --plan-only also lists every feed version Atlas could read for the agency: each archived zip and each
  // distinct MDB dataset with its service window, so a count of schedules (not only of published periods) can be made.
  if (bools.has('--plan-only')) {
    writeFileSync(resolve(out, 'versions.json'), `${JSON.stringify({
      slug, mdbIds, mdbNote: mdbNote || null,
      archive: archiveKeys.filter(k => k.endsWith('.zip')),
      mdb: (mdbFeeds ?? []).map(f => ({ startDate: f.startDate, endDate: f.endDate, version: f.version })).sort((a, b) => a.startDate.localeCompare(b.startDate)),
    }, null, 2)}\n`);
  }
  if (mdbNote) console.log(`Mobility Database not searched: ${mdbNote}`);

  const sources: Array<Record<string, unknown>> = [];
  for (const key of sidecarKeys) {
    const periodKey = key.slice(key.lastIndexOf('/') + 1, -'.json'.length);
    const body = await r2.r2GetArchive(key);
    if (body == null) { sources.push({ periodKey, error: 'listed but missing' }); continue; }
    writeFileSync(resolve(pubDir, `${periodKey}.json`), body);
    const sc = JSON.parse(body) as { refDate: string; feedSha256?: string; refDateQuality?: unknown; routes?: Record<string, unknown>; supplementalRoutes?: Record<string, string[]> };
    const plan = supplementalPlanFor(supplementalUrls, { key, ...sc });
    if (plan === 'rail-only') {
      sources.push({ periodKey, refDate: sc.refDate, zip: null, plan, reason: 'rail-only period (CIV-437): rebuilt by its own --rail-only run, not here' });
      console.log(`${periodKey}: RAIL-ONLY (CIV-437), not rebuilt here`);
      continue;
    }
    if (plan === 'merged' && (supplementalUrls.length !== 1 || !sc.feedSha256)) {
      const reason = supplementalUrls.length !== 1 ? `${supplementalUrls.length} supplemental feeds: matching more than one isn't supported` : 'no feedSha256 on the sidecar, so its supplemental zip cannot be told apart';
      sources.push({ periodKey, refDate: sc.refDate, zip: null, plan, reason });
      console.log(`${periodKey}: NO SUPPLEMENTAL ZIP (${reason})`);
      continue;
    }
    let pick = pickZipSource(periodKey, sc.refDate, sc.feedSha256, archiveKeys, index);
    if (bools.has('--latest-only') && pick.source?.kind === 'r2' && pick.candidates.length > 1) {
      const indexJson = JSON.parse(readFileSync(resolve('public/data/index.json'), 'utf8')) as { agencies: Array<{ slug: string; lastFeedExpiry?: string | null; lastRawArchiveKey?: string | null }> };
      const latest = pickLatestPeriodZip(pick.candidates, await r2.r2ListArchiveObjects(`gtfs/archive/${slug}/`), indexJson.agencies.find(a => a.slug === slug) ?? {});
      pick = latest.key ? { ...pick, source: { kind: 'r2', key: latest.key, why: latest.why } } : { ...pick, source: null, reason: latest.why };
    } else if (bools.has('--latest-only') && !pick.source) {
      // CIV-3495: no zip carries the period key (MARTA's 20260822 period was read from the zip archived as 20261211):
      // take the archive's live zip, as reprocess does. The backfill's pin refuses it unless it reads the published week.
      const indexJson = JSON.parse(readFileSync(resolve('public/data/index.json'), 'utf8')) as { agencies: Array<{ slug: string; lastFeedExpiry?: string | null; lastRawArchiveKey?: string | null }> };
      const live = selectArchiveForAgency(await r2.r2ListArchiveObjects(`gtfs/archive/${slug}/`), indexJson.agencies.find(a => a.slug === slug) ?? {});
      if (live.ok) pick = { ...pick, source: { kind: 'r2', key: live.key, why: `no zip carries the period key; the live archived zip (${live.reason}), held to the published week by the pin` }, candidates: [live.key] };
    }
    if (!pick.source && mdbFeeds) {
      const mdb = pickMdbSource(sc.refDate, mdbFeeds);
      pick = mdb.source ? mdb : { ...mdb, reason: `${pick.reason}; ${mdb.reason}` };
    } else if (!pick.source && mdbNote) pick = { ...pick, reason: `${pick.reason}; ${mdbNote}` };
    const row: Record<string, unknown> = { periodKey, refDate: sc.refDate, refDateQuality: sc.refDateQuality ?? null, candidates: pick.candidates };
    if (!pick.source) { sources.push({ ...row, zip: null, reason: pick.reason }); console.log(`${periodKey}: NO ZIP (${pick.reason})`); continue; }
    // CIV-5107: --plan-only records where the zip would come from, without downloading it.
    if (bools.has('--plan-only')) {
      sources.push({ ...row, plan, zip: pick.source, planOnly: true });
      console.log(`${periodKey}: would use ${pick.source.kind === 'r2' ? pick.source.key : pick.source.url} (${pick.source.why})`);
      continue;
    }
    try {
      let buf: Buffer | null;
      if (pick.source.kind === 'r2') buf = await r2.r2GetArchiveBuffer(pick.source.key);
      else {
        const res = await fetch(pick.source.url);
        buf = res.ok ? Buffer.from(await res.arrayBuffer()) : null;
      }
      if (!buf) throw new Error('download returned nothing');
      if (plan === 'merged') {
        supplementalKeys ??= await r2.r2ListArchive(`gtfs/archive/${supplementalArchiveStem(slug, 0)}/`);
        const hit = await matchSupplementalZip(buf, sc.feedSha256!, supplementalCandidateOrder(supplementalKeys, sc.refDate), readSupplemental);
        if (!hit) {
          sources.push({ ...row, zip: pick.source, plan, supplemental: null, reason: `no archived ${supplementalUrls[0]} zip makes the sidecar's feedSha256 with this period's main zip (${supplementalKeys.length} tried)` });
          console.log(`${periodKey}: NO SUPPLEMENTAL ZIP (none of ${supplementalKeys.length} archived matches the sidecar's feed hash)`);
          continue;
        }
        mkdirSync(supplementalDir, { recursive: true });
        writeFileSync(resolve(supplementalDir, `${periodKey}.zip`), hit.buf);
        row.supplemental = { url: supplementalUrls[0], key: hit.key, why: 'feed set hash matches the sidecar feedSha256' };
        console.log(`${periodKey}: supplemental ${hit.key} (feed set hash matches the sidecar)`);
      }
      if (plan === 'bus-only') mkdirSync(busOnlyDir, { recursive: true });
      writeFileSync(resolve(plan === 'bus-only' ? busOnlyDir : zipDir, `${periodKey}.zip`), buf);
      sources.push({ ...row, plan, zip: pick.source, bytes: buf.length });
      console.log(`${periodKey}: ${pick.source.kind === 'r2' ? pick.source.key : pick.source.url} (${pick.source.why}, ${buf.length} bytes)`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sources.push({ ...row, zip: null, reason: `download failed: ${message}` });
      console.log(`${periodKey}: download failed: ${message}`);
    }
  }
  // CIV-5040: the backfill flags for the merged periods in zips/ (the bus-only ones in zips-bus-only/ take --bus-only).
  if (supplementalUrls.length === 1) writeFileSync(resolve(out, 'supplemental-args.txt'), `--supplemental-zip-dir\n${supplementalUrls[0]}=${supplementalDir}\n`);
  writeFileSync(resolve(out, 'sources.json'), JSON.stringify({ slug, sidecars: sidecarKeys.length, archiveKeys: archiveKeys.filter(k => k.endsWith('.zip')).sort(), periods: sources }, null, 2));
}

if (isEntryPoint(import.meta.url)) main().catch(err => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
