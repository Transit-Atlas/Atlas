/**
 * Download and peek a feed without processing it, and refresh's choice among an agency's sources.
 */
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { calendarWithTrips, latestAdvertisedServiceDate } from './feedFreshness.js';
import type { FeedCandidate } from './feedSourceCandidates.js';
import { feedZipProblem } from './feedZipCheck.js';
import { agencyIdMatches, type AgencyIdPick } from './filterGtfs.js';
import { parseCsvFirstRow } from './parseGtfs.js';
import { zipCsvRows } from './zipRows.js';
import { isFeedExpired, shouldReplaceExpiredFeed } from './refreshMeta.js';

/**
 * #1423: a key for a zip's contents, not its bytes: sha256 (first 16 hex) of its file entries' sorted
 * (name, CRC32, uncompressed size), read from the central directory without unpacking. Some publishers
 * re-zip the same files on every download (zenbus, passio3, ridesystems), so the byte hash changes weekly
 * with no schedule change. Null when the central directory can't be read (not a zip, ZIP64 sizes).
 */
export function zipContentKey(buf: Buffer, include: (name: string) => boolean = () => true): string | null {
  const EOCD = 0x06054b50;
  const CDH = 0x02014b50;
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === EOCD) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) return null;
  const entries: string[] = [];
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CDH) return null;
    const crc = buf.readUInt32LE(p + 16);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    if (size === 0xffffffff || p + 46 + nameLen > buf.length) return null;
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    if (!name.endsWith('/') && include(name)) entries.push(`${name}\t${crc}\t${size}`);
    p += 46 + nameLen + extraLen + commentLen;
  }
  if (entries.length === 0) return null;
  return createHash('sha256').update(entries.sort().join('\n')).digest('hex').slice(0, 16);
}

/**
 * CIV-3115 (Strategy's definition, Ryan's pick 2026-11-27): the files that are the timetable itself, the trips and their
 * stop times. Calendars, feed_info and re-zipping are left out: on-demand exporters rebuild the zip and roll the calendar
 * end on every download (Waco, Bowling Green) while their trips stay the same.
 */
const TIMETABLE_FILES = new Set(['trips.txt', 'stop_times.txt', 'frequencies.txt']);

/** A key for the timetable's own contents (zipContentKey over TIMETABLE_FILES); it changes only when trips or times do. */
export function timetableContentKey(buf: Buffer): string | null {
  return zipContentKey(buf, name => TIMETABLE_FILES.has(name.slice(name.lastIndexOf('/') + 1)));
}

export async function peekFeedInfo(buf: Buffer): Promise<{ feedExpiry: string | null; feedVersion: string | null }> {
  try {
    const zip = await JSZip.loadAsync(buf);
    const readRows = (name: string) => zipCsvRows(zip, name);
    const feedInfoRows = await readRows('feed_info.txt');
    const row = feedInfoRows[0] ?? {};
    // #1768: only services some trip runs on, as processing records it, so a peek never reads as newer than the same feed.
    const served = calendarWithTrips(await readRows('calendar.txt'), await readRows('calendar_dates.txt'), (await readRows('trips.txt')).map(t => t.service_id));
    return {
      feedExpiry: latestAdvertisedServiceDate({
        feedInfoEnd: row.feed_end_date,
        calendarEnds: served.calendar.map(calendar => calendar.end_date),
        calendarDates: served.calendarDates,
      }),
      feedVersion: row.feed_version || null,
    };
  } catch {
    return { feedExpiry: null, feedVersion: null };
  }
}

/**
 * CIV-5604: feed_info.txt's first row alone (end date and version); nulls without the file or on an unreadable zip.
 * The archive scripts' reading (backfill-mdb-history, migrate-gtfs-archive), not the calendar-aware
 * peekFeedInfo above. CIV-5850: the row goes through the shared CSV parser (parseCsvFirstRow), so quoted
 * headers and values are read as written in the CSV — quotes removed, doubled quotes unescaped, commas
 * inside quotes kept in their field — as History's dry runs read it (historyBackfillDryRun's readFeedInfoLine).
 */
export async function peekFeedInfoRow(buf: Buffer): Promise<{ feedExpiry: string | null; feedVersion: string | null }> {
  try {
    const zip = await JSZip.loadAsync(buf);
    const entry = zip.file('feed_info.txt') ??
      zip.file(Object.keys(zip.files).find(f => f.endsWith('/feed_info.txt') && !zip.files[f].dir) ?? '');
    if (!entry) return { feedExpiry: null, feedVersion: null };
    const row = parseCsvFirstRow(await entry.async('text'));
    return { feedExpiry: row?.feed_end_date || null, feedVersion: row?.feed_version || null };
  } catch {
    return { feedExpiry: null, feedVersion: null };
  }
}

/** agency_name values in a feed's agency.txt (only the configured agency_id's, when set), for the gate's name check (CIV-3282). */
export async function peekAgencyNames(buf: Buffer, agencyId?: AgencyIdPick | null): Promise<string[]> {
  try {
    const zip = await JSZip.loadAsync(buf);
    const rows = await zipCsvRows(zip, 'agency.txt');
    return [...new Set(rows.filter(row => !agencyId || agencyIdMatches(agencyId, row.agency_id ?? '')).map(row => row.agency_name?.trim()).filter((name): name is string => !!name))];
  } catch {
    return [];
  }
}

/** A feed's agency.txt and routes.txt rows (CIV-7321); null when the zip can't be read or has no routes.txt. */
export async function peekAgencyRoutes(buf: Buffer): Promise<{ agencies: Array<Record<string, string>>; routes: Array<Record<string, string>> } | null> {
  try {
    const zip = await JSZip.loadAsync(buf);
    const routes = await zipCsvRows(zip, 'routes.txt');
    return routes.length ? { agencies: await zipCsvRows(zip, 'agency.txt'), routes } : null;
  } catch {
    return null;
  }
}

// CIV-2976 D4: refresh's download is the one copy (downloadFeed.ts; size limits in feedSizeLimits.ts).
export { downloadFeedBuffer as downloadFeed } from './downloadFeed.js';

export interface PickedFeedSource {
  buf: Buffer | null;
  peekedExpiry: string | null;
  peekedVersion: string | null;
  selectedCandidate: FeedCandidate | null;
  firstCandidateError: Error | null;
}

/**
 * Refresh's source choice: the first source that is a usable GTFS zip (#1251: an empty or invalid one is skipped),
 * unless it has ended and a later source is dated and current.
 */
export async function pickFeedSource(
  feedCandidates: FeedCandidate[],
  opts: { download: (url: string) => Promise<Buffer>; expiryToday: string; log: (msg: string) => void },
): Promise<PickedFeedSource> {
  let buf: Buffer | null = null;
  let peekedExpiry: string | null = null;
  let peekedVersion: string | null = null;
  let selectedCandidate: FeedCandidate | null = null;
  let firstCandidateError: Error | null = null;
  for (const candidate of feedCandidates) {
    try {
      const candidateBuf = await opts.download(candidate.url);
      // #1251: an empty or broken zip is no source: try the next one rather than keep it as the first usable.
      const problem = await feedZipProblem(candidateBuf);
      if (problem) throw new Error(problem);
      const metadata = await peekFeedInfo(candidateBuf);
      // Keep the first usable source unless a dated current candidate is found.
      // An expired primary must yield to a current configured or derived backup,
      // but an undated backup is not enough evidence to replace known data.
      if (!buf) {
        buf = candidateBuf;
        peekedExpiry = metadata.feedExpiry;
        peekedVersion = metadata.feedVersion;
        selectedCandidate = candidate;
        if (!isFeedExpired(metadata.feedExpiry, opts.expiryToday)) break;
      } else if (shouldReplaceExpiredFeed({
        selectedExpiry: peekedExpiry,
        candidateExpiry: metadata.feedExpiry,
        todayYmd: opts.expiryToday,
      })) {
        buf = candidateBuf;
        peekedExpiry = metadata.feedExpiry;
        peekedVersion = metadata.feedVersion;
        selectedCandidate = candidate;
        break;
      }
      opts.log(`\n  [warn] ${candidate.kind} feed expired (${metadata.feedExpiry ?? 'unknown'}) — trying next source\n`);
    } catch (error) {
      firstCandidateError ??= error instanceof Error ? error : new Error(String(error));
      opts.log(`\n  [warn] ${candidate.kind} feed failed (${error instanceof Error ? error.message : String(error)}) — trying next source\n`);
    }
  }
  return { buf, peekedExpiry, peekedVersion, selectedCandidate, firstCandidateError };
}

/**
 * CIV-1223: one hash for the zips a refresh reads (the main feed, then each supplemental in config order), so a
 * set the release gate refused is recognised when the same zips are served again.
 */
/**
 * CIV-5721: the plain sha256 (hex) of one zip. Its first 16 hex are the content hash its raw archive key ends with
 * (rawFeedDigest), so a History sidecar recording it (mainZipSha256) finds its zip from the archive keys alone.
 */
export function zipSha256(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

export function feedSetSha256(bufs: readonly Buffer[]): string {
  const hash = createHash('sha256');
  for (const buf of bufs) hash.update(createHash('sha256').update(buf).digest('hex'));
  return hash.digest('hex');
}
