#!/usr/bin/env npx tsx
/**
 * CIV-1430: download, READ-ONLY, what a pinned History v2 rebuild needs for one agency:
 *
 *   npx tsx pipeline/history-v2-fetch-pinned.ts --slug mbta --out <dir> [--latest-only]
 *
 *   <dir>/published/history-v2/{slug}/{periodKey}.json   every published sidecar (private archive bucket)
 *   <dir>/zips/{periodKey}.zip                           the feed each was built from
 *   <dir>/sources.json                                   which zip each period got, or why none
 *
 * A period's zip is, in order: the archived zip whose key ends with the sidecar's mainZipSha256, an archived
 * zip gtfs/archive/{slug}/ named by the period key (when several are, the one whose own hash gives the sidecar's
 * feedSha256, checked after download: CIV-5721; when no stored hash names one, the zip in force in the week the period
 * was read, by vote: CIV-4374, pickPeriodZipByVote; a tie reads the newest upload of the tied zips, CIV-5805; an uncovered week keeps the published period), then (MBTA only) MBTA's own archive
 * (cdn.mbta.com/archive/archived_feeds.txt): the file named by the period key, the feed ending on it, then the
 * one feed in force on the sidecar's refDate; then (CIV-1862, any agency whose config names an MDB feed id, with
 * MDB_REFRESH_TOKEN set) the Mobility Database dataset in force on refDate (pickMdbSource). Uses only list and
 * get; nothing is ever written to R2.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isEntryPoint, parseFlags } from './historyPublishLib.js';
import { newestUpload, selectArchiveForAgency, type ArchiveObject } from './archiveSelection.js';
import { supplementalArchiveStem } from './agencyFeeds.js';
import { feedSetSha256, zipSha256 } from './feedPeek.js';
import { readFeedTables } from './feedDates.js';
import { weekInForce } from './service-days/anchors.js';
import { dayIndex, dayNumber, ymdOf } from './service-days/days.js';
import { KEPT_PUBLISHED } from './history-v2-upload.js';
import type { GtfsCalendar, GtfsCalendarDate } from '../types/gtfs.js';
import JSZip from 'jszip';
import Papa from 'papaparse';
import { historyRouteKey } from './historyRouteKey.js';
import { exchangeMdbToken, fetchMdbDatasets, MDB_FILES_FEED_ID_RE } from './mdbApi.js';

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

/**
 * CIV-5721: several archived zips carry the period key and the keys can't say which the sidecar was built from, so each
 * is read and the one whose own feed hash (feedSetSha256 of that zip alone) is the sidecar's feedSha256 is put first.
 * Only for a period built from its main zip alone (main-only, bus-only): a merged period's hash also covers its
 * supplemental zip. No match keeps the first by name and says so. `buf` is the matched zip, so it isn't read twice.
 */
/** CIV-5721: a period with several zips named by its key whose hash check could not run says why, in its source line. */
export function skippedHashCheck<P extends { source: ZipSource | null; candidates: string[] }>(pick: P, why: string): P {
  if (pick.source?.kind !== 'r2' || pick.candidates.length < 2) return pick;
  return { ...pick, source: { ...pick.source, why: `${pick.source.why}; hash check skipped: ${why}` } };
}

export async function pickPeriodZipByFeedHash(
  pick: { source: ZipSource | null; reason?: string; candidates: string[] },
  feedSha256: string | undefined,
  read: (key: string) => Promise<Buffer | null>,
): Promise<{ pick: { source: ZipSource | null; reason?: string; candidates: string[] }; buf?: Buffer }> {
  if (pick.source?.kind !== 'r2' || pick.candidates.length < 2) return { pick };
  if (!feedSha256) return { pick: skippedHashCheck(pick, 'the stored sidecar has no feedSha256') };
  const n = pick.candidates.length;
  for (const [i, key] of pick.candidates.entries()) {
    const buf = await read(key);
    if (buf && feedSetSha256([buf]) === feedSha256) {
      return { pick: { ...pick, source: { kind: 'r2', key, why: `its hash gives the sidecar feedSha256 (${i + 1} of ${n} archived zips named by the period key)` }, candidates: [key, ...pick.candidates.filter(k => k !== key)] }, buf };
    }
  }
  return { pick: { ...pick, source: { ...pick.source, why: `archived zip named by the period key, first of ${n} by name: no hash match (none of the ${n} gives the sidecar feedSha256)` } } };
}

/** CIV-4374: the week a period was read: its vote-picked weekStart, else the Monday on or before its refDate. */
export function periodAnchorWeek(sc: { refDate: string; refDateQuality?: unknown }): string {
  const q = sc.refDateQuality as { pickedBy?: unknown; weekStart?: unknown } | null | undefined;
  if (q?.pickedBy === 'vote' && typeof q.weekStart === 'string' && /^\d{8}$/.test(q.weekStart)) return q.weekStart;
  const n = dayNumber(sc.refDate);
  return ymdOf(n - dayIndex(n));
}

/** CIV-4374: one candidate zip's vote: its plain sha256 and its trips in the period's anchor week (weekInForce). */
export interface ZipVote { key: string; sha256: string | null; trips: number; inForce: boolean }

/** CIV-4374: why a vote picks no zip; the period is then kept as published. */
export const VOTE_TIE_NO_ORDER = 'vote tie, upload order unknown';
export const VOTE_NO_COVER = 'no zip covers the anchor week';

/**
 * CIV-4374 (History B): several archived zips carry the period key and no stored hash names one. Each is read in the
 * period's anchor week (periodAnchorWeek) as firstFullWeekAnchor reads a week (weekInForce); the one zip in force that
 * week with the most trips wins. CIV-5805: a tie at the top reads the newest upload among the tied zips only
 * (newestUpload, the order selectArchiveForAgency uses; `listUploads` is the archive listing, read only on a tie); a zip
 * that lost the vote is never picked. Upload times missing or equal among the tied zips (VOTE_TIE_NO_ORDER), or no zip
 * in force (VOTE_NO_COVER), give no source, so the period is not rebuilt and its published file stays. The pick's
 * candidates are the winner alone: a winner lacking published routes is not traded for a zip that lost the vote.
 */
export async function pickPeriodZipByVote(
  pick: { source: ZipSource | null; reason?: string; candidates: string[] },
  weekStart: string,
  read: (key: string) => Promise<Buffer | null>,
  listUploads: () => Promise<readonly ArchiveObject[]>,
): Promise<{ pick: { source: ZipSource | null; reason?: string; candidates: string[] }; buf?: Buffer; votes: ZipVote[] }> {
  const votes: ZipVote[] = [];
  const bufs = new Map<string, Buffer>();
  for (const key of pick.candidates) {
    const buf = await read(key);
    if (!buf) { votes.push({ key, sha256: null, trips: 0, inForce: false }); continue; }
    bufs.set(key, buf);
    const t = await readFeedTables(buf);
    const week = weekInForce({ calendar: t.calendar as unknown as GtfsCalendar[], calendarDates: t.calendarDates as unknown as GtfsCalendarDate[], trips: t.trips as Array<{ service_id: string; route_id: string }> }, weekStart);
    votes.push({ key, sha256: zipSha256(buf), trips: week.trips, inForce: week.inForce });
  }
  const covering = votes.filter(v => v.inForce);
  if (covering.length === 0) return { pick: { source: null, reason: VOTE_NO_COVER, candidates: pick.candidates }, votes };
  const top = Math.max(...covering.map(v => v.trips));
  const winners = covering.filter(v => v.trips === top);
  let key = winners[0].key;
  let why = `vote: the zip in force in the week of ${weekStart} (${pick.candidates.indexOf(key) + 1} of ${pick.candidates.length})`;
  if (winners.length > 1) {
    const listing = await listUploads();
    const tied = winners.map(w => listing.find(o => o.key === w.key) ?? { key: w.key, lastModified: null });
    const newest = newestUpload(tied);
    if (!newest) return { pick: { source: null, reason: VOTE_TIE_NO_ORDER, candidates: pick.candidates }, votes };
    key = newest.key;
    why = `vote tie between ${winners.length} zips in force in the week of ${weekStart}; newest upload ${key} (CIV-5805)`;
  }
  return { pick: { source: { kind: 'r2', key, why }, candidates: [key] }, buf: bufs.get(key), votes };
}

export function pickLatestPeriodZip(
  candidates: readonly string[], objects: readonly ArchiveObject[], agency: { lastFeedExpiry?: string | null; lastRawArchiveKey?: string | null },
): { key: string; why: string } | { key: null; why: string } {
  const sel = selectArchiveForAgency(objects.filter(o => candidates.includes(o.key)), agency);
  return sel.ok
    ? { key: sel.key, why: `${candidates.length} archived zips named by the period key; ${sel.reason}, the archive pick reprocess uses` }
    : { key: null, why: `${candidates.length} archived zips named by the period key; ${sel.reason}` };
}

/**
 * datedBy 'download' (CIV-5292): the dataset states no service window, so its window is its download date up to the
 * day before the feed's next download; the fetch then checks the zip's own calendar covers the reference date.
 */
export interface ArchiveFeed { startDate: string; endDate: string; version: string; url: string; datedBy?: 'download' }

/** MBTA's official archived-feed index, read by History's pinned fetch and the MBTA dry-run backfill (CIV-5601). */
export const MBTA_ARCHIVE_INDEX_URL = 'https://cdn.mbta.com/archive/archived_feeds.txt';

export function parseMbtaArchiveIndex(text: string): ArchiveFeed[] {
  return text.trim().split(/\r?\n/).slice(1).flatMap(line => {
    const fields = line.match(/(?:"([^"]*)"|([^,]*))(?:,|$)/g)?.map(f => f.replace(/,$/, '').replace(/^"|"$/g, '')) ?? [];
    if (fields.length < 4 || !/^\d{8}$/.test(fields[0])) return [];
    return [{ startDate: fields[0], endDate: fields[1], version: fields[2], url: fields[3] }];
  });
}

/** One Mobility Database dataset (GET /v1/gtfs_feeds/{id}/datasets). Dates are YYYY-MM-DD. */
export interface MdbDataset { id: string; downloaded_at: string; hosted_url: string; hash?: string; service_date_range_start?: string; service_date_range_end?: string; feed_start_date?: string; feed_end_date?: string }

/**
 * CIV-5249: the MDB feed ids History searches, in order. historyMdbFeedIds when the config lists them (TTC: the full
 * feed mdb-732 before the surface-only mdb-2253), else the one id mdbFeedUrl or feedUrl names.
 */
export function mdbFeedIdsOf(agency: { historyMdbFeedIds?: string[]; mdbFeedUrl?: string; feedUrl?: string }): string[] {
  if (agency.historyMdbFeedIds?.length) return [...agency.historyMdbFeedIds];
  const one = mdbFeedIdOf(agency);
  return one ? [one] : [];
}

/**
 * CIV-5107: a period's zip named in the agency config (historyZipUrls: period key -> public zip URL), for years no
 * archive or Mobility Database dataset holds (TTC 2015-2020 from OpenMobilityData). Read after our own archive and
 * before the Mobility Database; the fetch still checks the zip's calendar covers refDate. Public URLs can vanish:
 * archiving them into R2 is a separate write for Ryan's go.
 */
export function configZipSource(periodKey: string, urls: Readonly<Record<string, string>> | undefined): { source: ZipSource | null; candidates: string[] } {
  const url = urls?.[periodKey];
  if (!url || !/^https:\/\//.test(url)) return { source: null, candidates: [] };
  return { source: { kind: 'url', url, why: 'the agency config names this zip for the period (historyZipUrls)' }, candidates: [url] };
}

/**
 * CIV-5249: History's route key for each row of a zip's routes.txt (historyRouteKey's order: short name, route_id,
 * long name), so a candidate zip can be checked against the period's published routes.
 */
export async function zipHistoryRouteKeys(buf: Buffer): Promise<Set<string> | null> {
  const zip = await JSZip.loadAsync(buf);
  const file = Object.values(zip.files).find(f => !f.dir && /(^|\/)routes\.txt$/.test(f.name));
  if (!file) return null;
  const rows = Papa.parse<Record<string, string>>((await file.async('string')).replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true }).data;
  const keys = new Set<string>();
  for (const r of rows) {
    const key = historyRouteKey({ routeShortName: r.route_short_name, routeId: r.route_id, routeLongName: r.route_long_name }, { longNameFallback: true });
    if (key) keys.add(key);
  }
  return keys;
}

/** CIV-5249: the period's main-feed routes (its supplemental-feed routes come from their own zip). */
export function periodMainRoutes(sc: { routes?: Record<string, unknown>; supplementalRoutes?: Record<string, string[]> | null }): string[] {
  const supplemental = new Set(Object.values(sc.supplementalRoutes ?? {}).flat());
  return Object.keys(sc.routes ?? {}).filter(k => !supplemental.has(k));
}

/** CIV-5249: the published routes a candidate zip lacks; empty when it covers the period. */
export function missingPeriodRoutes(required: readonly string[], zipKeys: ReadonlySet<string>): string[] {
  return required.filter(k => !zipKeys.has(k));
}

/** The MDB feed id (mdb-NNN) an agency config names, from mdbFeedUrl or an MDB feedUrl. */
export function mdbFeedIdOf(agency: { mdbFeedUrl?: string; feedUrl?: string }): string | null {
  for (const url of [agency.mdbFeedUrl, agency.feedUrl]) {
    const m = url?.match(MDB_FILES_FEED_ID_RE);
    if (m) return m[1];
  }
  return null;
}

/**
 * CIV-1862: the Mobility Database's stored datasets as archive feeds, one per distinct file (same hash kept once,
 * the earliest download), with the service window each dataset states.
 * CIV-5292: a dataset with no stated window (every OpenMobilityData copy from 2016-2023) was left out, so whole years
 * had no zip. It now runs from its download date to the day before the feed's next distinct download (the last one
 * to its own download date only), marked datedBy 'download' so the fetch checks the zip's calendar before using it.
 */
export function mdbDatasetsAsArchive(datasets: readonly MdbDataset[]): ArchiveFeed[] {
  const ymd = (d: string | undefined) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10).replace(/-/g, '') : null);
  const byHash = new Map<string, MdbDataset>();
  for (const d of [...datasets].sort((a, b) => a.downloaded_at.localeCompare(b.downloaded_at))) {
    const key = d.hash ?? d.id;
    if (!byHash.has(key)) byHash.set(key, d);
  }
  const kept = [...byHash.values()];
  const dayBefore = (yyyymmdd: string) => {
    const t = new Date(Date.UTC(+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6) - 1, +yyyymmdd.slice(6, 8)) - 86_400_000);
    return t.toISOString().slice(0, 10).replace(/-/g, '');
  };
  return kept.flatMap((d, i) => {
    if (!d.hosted_url) return [];
    const version = `${d.id} (downloaded ${d.downloaded_at.slice(0, 10)})`;
    const start = ymd(d.service_date_range_start ?? d.feed_start_date);
    const end = ymd(d.service_date_range_end ?? d.feed_end_date);
    if (start && end) return [{ startDate: start, endDate: end, version, url: d.hosted_url }];
    const got = ymd(d.downloaded_at);
    if (!got) return [];
    const next = kept.slice(i + 1).map(n => ymd(n.downloaded_at)).find((n): n is string => !!n && n > got);
    return [{ startDate: got, endDate: next ? dayBefore(next) : got, version, url: d.hosted_url, datedBy: 'download' as const }];
  });
}

/** CIV-5292: the first and last service dates a zip's calendar.txt and calendar_dates.txt name; null when neither reads. */
export async function zipServiceRange(buf: Buffer): Promise<{ start: string; end: string } | null> {
  const zip = await JSZip.loadAsync(buf);
  const read = async (name: string) => {
    const file = Object.values(zip.files).find(f => !f.dir && new RegExp(`(^|/)${name}$`).test(f.name));
    return file ? Papa.parse<Record<string, string>>((await file.async('string')).replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true }).data : [];
  };
  const dates: string[] = [];
  for (const r of await read('calendar.txt')) dates.push(r.start_date?.trim(), r.end_date?.trim());
  for (const r of await read('calendar_dates.txt')) if (r.exception_type?.trim() === '1') dates.push(r.date?.trim());
  const ok = dates.filter(d => /^\d{8}$/.test(d ?? '')).sort();
  return ok.length ? { start: ok[0], end: ok[ok.length - 1] } : null;
}

/**
 * CIV-1862: a period's feed from the Mobility Database, when the archive has none. The feeds in force on refDate;
 * with several, the one downloaded last on or before refDate (the file a run on that date would have read), else
 * the earliest after it. The pinned rebuild's per-route match decides which routes it may flag, so a near miss
 * flags nothing.
 */
export function pickMdbSource(refDate: string, feeds: readonly ArchiveFeed[]): { source: ZipSource | null; reason?: string; candidates: string[] } {
  // CIV-5292: a dataset that states its window beats one dated only by its download.
  const covering = feeds.filter(f => f.startDate <= refDate && refDate <= f.endDate);
  const inForce = covering.some(f => !f.datedBy) ? covering.filter(f => !f.datedBy) : covering;
  if (inForce.length === 0) return { source: null, reason: `no Mobility Database dataset in force on ${refDate}`, candidates: [] };
  const downloaded = (f: ArchiveFeed) => (f.version.match(/downloaded (\d{4})-(\d{2})-(\d{2})/)?.slice(1).join('') ?? '');
  const before = inForce.filter(f => downloaded(f) <= refDate).sort((a, b) => downloaded(b).localeCompare(downloaded(a)));
  const after = inForce.filter(f => downloaded(f) > refDate).sort((a, b) => downloaded(a).localeCompare(downloaded(b)));
  const pick = before[0] ?? after[0];
  return {
    source: { kind: 'url', url: pick.url, why: `Mobility Database ${pick.version}, in force ${pick.startDate}-${pick.endDate}${inForce.length > 1 ? ` (${before[0] ? 'last downloaded on or before' : 'first downloaded after'} refDate, of ${inForce.length} in force)` : ''}` },
    // CIV-5292: a window read from download dates is a guess, so the datasets downloaded just before and after are
    // candidates too; the fetch keeps the first whose calendar covers refDate.
    candidates: [...inForce.map(f => f.url), ...(pick.datedBy === 'download' ? downloadNeighbours(feeds, pick) : [])],
  };
}

/** CIV-5292: the two download-dated datasets either side of one, nearest first. */
function downloadNeighbours(feeds: readonly ArchiveFeed[], pick: ArchiveFeed): string[] {
  const dated = feeds.filter(f => f.datedBy === 'download').sort((a, b) => a.startDate.localeCompare(b.startDate));
  const i = dated.indexOf(pick);
  return [dated[i - 1], dated[i + 1], dated[i - 2], dated[i + 2]].filter((f): f is ArchiveFeed => !!f).map(f => f.url);
}

/**
 * CIV-5249: pickMdbSource over each feed id in order. The first id with a dataset in force gives the pick; every
 * id's in-force datasets become candidates, in id order, so the download can fall back when a zip lacks routes.
 */
export function pickMdbSourceAcross(refDate: string, feedsById: ReadonlyArray<{ id: string; feeds: readonly ArchiveFeed[] }>): { source: ZipSource | null; reason?: string; candidates: string[] } {
  let first: ZipSource | null = null;
  const candidates: string[] = [];
  const reasons: string[] = [];
  for (const { id, feeds } of feedsById) {
    const one = pickMdbSource(refDate, feeds);
    if (one.source && !first) first = { ...one.source, why: `${id}: ${one.source.why}` };
    if (one.source?.kind === 'url') candidates.push(one.source.url, ...one.candidates.filter(u => u !== (one.source as { url: string }).url));
    if (!one.source) reasons.push(`${id}: ${one.reason}`);
  }
  return first ? { source: first, candidates } : { source: null, reason: reasons.join('; ') || 'no Mobility Database feed id', candidates: [] };
}

export type ZipSource ={ kind: 'r2'; key: string; why: string } | { kind: 'url'; url: string; why: string };

/**
 * Pick a period's zip from the archive keys and (MBTA) the official index. Null with a reason when none fits.
 * CIV-5721: a key ends with the first 16 hex of its zip's plain sha256, so it is matched against the sidecar's
 * mainZipSha256. The sidecar's feedSha256 (feedSetSha256: a hash over each zip's hash) can't be read from a key; when
 * several zips carry the period key, pickPeriodZipByFeedHash checks them after download.
 */
export function pickZipSource(
  periodKey: string, refDate: string, mainZipSha256: string | undefined, archiveKeys: string[], index: ArchiveFeed[] | null,
): { source: ZipSource | null; reason?: string; candidates: string[] } {
  const zips = archiveKeys.filter(k => k.endsWith('.zip')).sort();
  const stem = (k: string) => k.slice(k.lastIndexOf('/') + 1, -'.zip'.length);
  if (mainZipSha256) {
    const hit = zips.find(k => stem(k).endsWith(`-${mainZipSha256.slice(0, 16)}`));
    if (hit) return { source: { kind: 'r2', key: hit, why: 'content hash in the key matches the sidecar mainZipSha256' }, candidates: [hit] };
  }
  const named = zips.filter(k => stem(k) === periodKey || stem(k).startsWith(`${periodKey}-`));
  if (named.length > 0) return { source: { kind: 'r2', key: named[0], why: `archived zip named by the period key${named.length > 1 ? ` (first of ${named.length} by name; no hash match from the keys)` : ''}` }, candidates: named };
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

/** Every stored dataset of one MDB feed (read-only API calls). */
async function fetchMdbDatasetsOf(feedId: string, refreshToken: string): Promise<MdbDataset[]> {
  const accessToken = await exchangeMdbToken(refreshToken, res => `token exchange: HTTP ${res.status}`);
  return fetchMdbDatasets<MdbDataset>(feedId, accessToken, res => `datasets: HTTP ${res.status}`);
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
    const res = await fetch(MBTA_ARCHIVE_INDEX_URL);
    if (!res.ok) throw new Error(`MBTA archive index: HTTP ${res.status}`);
    index = parseMbtaArchiveIndex(await res.text());
    console.log(`MBTA archive index: ${index.length} feeds`);
  }
  // CIV-1862: the Mobility Database's stored datasets, read when the archive (and MBTA's index) has no feed.
  let mdbFeeds: Array<{ id: string; feeds: ArchiveFeed[] }> | null = null;
  let mdbNote = '';
  // CIV-5292/5107: zips whose own calendar must cover refDate before use (download-dated datasets, config URLs).
  const downloadDated = new Set<string>();
  const agencyConfig = JSON.parse(readFileSync(resolve('config/agencies', `${slug}.json`), 'utf8')) as { historyMdbFeedIds?: string[]; historyZipUrls?: Record<string, string>; mdbFeedUrl?: string; feedUrl?: string };
  const mdbIds = mdbFeedIdsOf(agencyConfig);
  if (mdbIds.length === 0) mdbNote = 'no Mobility Database feed id in the agency config';
  else if (!process.env.MDB_REFRESH_TOKEN) mdbNote = 'MDB_REFRESH_TOKEN not set';
  else {
    const read: Array<{ id: string; feeds: ArchiveFeed[] }> = [];
    const failed: string[] = [];
    for (const mdbId of mdbIds) {
      try {
        const feeds = mdbDatasetsAsArchive(await fetchMdbDatasetsOf(mdbId, process.env.MDB_REFRESH_TOKEN));
        read.push({ id: mdbId, feeds });
        const years = [...new Set(feeds.flatMap(f => [f.startDate.slice(0, 4), f.endDate.slice(0, 4)]))].sort();
        console.log(`Mobility Database ${mdbId}: ${feeds.length} distinct dataset(s) with a service window (${feeds.filter(f => f.datedBy === 'download').length} dated by download)${feeds.length ? `, service ${years[0]}-${years[years.length - 1]}` : ''}`);
        // CIV-5107/5244: the plan lists every dataset's service window, so an archive survey can read the years.
        if (bools.has('--plan-only')) for (const f of feeds) console.log(`  ${mdbId} ${f.startDate}-${f.endDate} ${f.version}`);
      } catch (error) {
        failed.push(`Mobility Database ${mdbId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (read.length) mdbFeeds = read;
    for (const { feeds } of read) for (const f of feeds) if (f.datedBy === 'download') downloadDated.add(f.url);
    if (failed.length) (read.length ? console.log(failed.join('; ')) : (mdbNote = failed.join('; ')));
  }
  if (mdbNote) console.log(`Mobility Database not searched: ${mdbNote}`);

  const sources: Array<Record<string, unknown>> = [];
  // CIV-5805: the archive listing, read once and only when a vote ties.
  let archiveListing: Promise<ArchiveObject[]> | undefined;
  const listArchive = () => (archiveListing ??= r2.r2ListArchiveObjects(`gtfs/archive/${slug}/`));
  for (const key of sidecarKeys) {
    const periodKey = key.slice(key.lastIndexOf('/') + 1, -'.json'.length);
    const body = await r2.r2GetArchive(key);
    if (body == null) { sources.push({ periodKey, error: 'listed but missing' }); continue; }
    writeFileSync(resolve(pubDir, `${periodKey}.json`), body);
    const sc = JSON.parse(body) as { refDate: string; feedSha256?: string; mainZipSha256?: string; refDateQuality?: unknown; routes?: Record<string, unknown>; supplementalRoutes?: Record<string, string[]> };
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
    // CIV-5249: a period with no routes (0 trips on its reference date) is never rebuilt: it would come out empty.
    const required = periodMainRoutes(sc);
    if (required.length === 0 && plan !== 'merged') {
      sources.push({ periodKey, refDate: sc.refDate, zip: null, plan, reason: 'the published period has no routes; not rebuilt (CIV-5249)' });
      console.log(`${periodKey}: SKIPPED (no routes in the published period)`);
      continue;
    }
    let pick = pickZipSource(periodKey, sc.refDate, sc.mainZipSha256, archiveKeys, index);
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
    if (!pick.source) {
      const fromConfig = configZipSource(periodKey, agencyConfig.historyZipUrls);
      if (fromConfig.source?.kind === 'url') { pick = fromConfig; downloadDated.add(fromConfig.source.url); }
    }
    if (!pick.source && mdbFeeds) {
      const mdb = pickMdbSourceAcross(sc.refDate, mdbFeeds);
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
      // CIV-5721: several zips carry the period key: take the one the sidecar's feedSha256 was made from. A --latest-only
      // rebuild keeps its newest-upload pick (CIV-3209); a merged period's hash also covers its supplemental zip.
      let hashed: Buffer | undefined;
      if (bools.has('--latest-only')) pick = skippedHashCheck(pick, '--latest-only keeps the newest upload');
      else if (plan === 'merged') pick = skippedHashCheck(pick, 'a merged period\'s feedSha256 also covers its supplemental zip');
      else {
        ({ pick, buf: hashed } = await pickPeriodZipByFeedHash(pick, sc.feedSha256, k => r2.r2GetArchiveBuffer(k)));
        // CIV-4374: no stored hash names one of the zips: the one in force in the week the period was read, by vote.
        if (!hashed && pick.source?.kind === 'r2' && pick.candidates.length > 1) {
          const weekStart = periodAnchorWeek(sc);
          const vote = await pickPeriodZipByVote(pick, weekStart, k => r2.r2GetArchiveBuffer(k), listArchive);
          for (const v of vote.votes) console.log(`${periodKey}: vote ${v.key} sha256 ${v.sha256?.slice(0, 16) ?? '(unreadable)'}: ${v.trips} trips in the week of ${weekStart}${v.inForce ? '' : ', not in force'}`);
          row.vote = { weekStart, candidates: vote.votes.map(v => ({ ...v, sha256: v.sha256?.slice(0, 16) ?? null })) };
          if (!vote.pick.source) {
            sources.push({ ...row, zip: null, plan, kept: vote.pick.reason, reason: vote.pick.reason });
            console.log(`${KEPT_PUBLISHED}: history-v2/${slug}/${periodKey}.json (${vote.pick.reason})`);
            continue;
          }
          ({ pick, buf: hashed } = vote);
          row.pickedBy = 'vote';
        }
      }
      const hashedKey = hashed ? pick.candidates[0] : null;
      if (!pick.source) throw new Error('unreachable: the hash check dropped the source');
      // CIV-5249: the picked zip must hold every route the published period has. When it doesn't (a surface-only feed
      // for a period with subway, the wrong one of two archived zips), the next candidate of the same kind is tried.
      const download = async (src: ZipSource): Promise<Buffer | null> => {
        if (src.kind === 'r2') return hashed && src.key === hashedKey ? hashed : r2.r2GetArchiveBuffer(src.key);
        const res = await fetch(src.url);
        return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
      };
      const picked: ZipSource = pick.source;
      const others: ZipSource[] = pick.candidates
        .filter(c => c !== (picked.kind === 'r2' ? picked.key : picked.url))
        .map(c => (picked.kind === 'r2'
          ? { kind: 'r2' as const, key: c, why: `the next archived candidate (${picked.key} lacks published routes)` }
          : { kind: 'url' as const, url: c, why: `the next Mobility Database candidate (${picked.url} lacks published routes)` }));
      let buf: Buffer | null = null;
      const lacking: string[] = [];
      for (let src of [picked, ...others]) {
        const got = await download(src);
        if (!got) { if (src === picked) throw new Error('download returned nothing'); continue; }
        // CIV-5292: a dataset dated only by its download is used only when its own calendar covers refDate.
        if (src.kind === 'url' && downloadDated.has(src.url)) {
          const range = await zipServiceRange(got);
          // Only the dataset picked by download date may stand on that date when its calendar can't be read.
          if (range ? !(range.start <= sc.refDate && sc.refDate <= range.end) : src !== picked) {
            lacking.push(range ? `${src.url} runs ${range.start}-${range.end}, not on ${sc.refDate}` : `${src.url} has no readable calendar`);
            continue;
          }
          src = { ...src, why: `${src === picked ? src.why : `Mobility Database ${src.url}, a neighbour of the dataset picked by download date`}; its calendar ${range ? `runs ${range.start}-${range.end}` : "can't be read, so its download date stands"}` };
        }
        const keys = await zipHistoryRouteKeys(got);
        const missing = keys ? missingPeriodRoutes(required, keys) : required;
        if (missing.length === 0) { buf = got; pick = { ...pick, source: src }; break; }
        lacking.push(`${src.kind === 'r2' ? src.key : src.url} lacks ${missing.length} (${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', ...' : ''})`);
      }
      if (!buf) {
        sources.push({ ...row, zip: null, plan, reason: `no candidate zip is in force and holds every published route: ${lacking.join('; ')}` });
        console.log(`${periodKey}: NO COVERING ZIP (${lacking.join('; ')})`);
        continue;
      }
      if (lacking.length) row.skippedCandidates = lacking;
      if (!pick.source) throw new Error('unreachable: no source after a covering download');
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
