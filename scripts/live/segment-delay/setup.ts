// Part of scripts/live/live-segment-delay.ts (CIV-4098): setup. Runs when the entry imports it; code moved verbatim.
import { readFileSync, readdirSync } from 'fs';
import { MAX_STOP_DELAY_SEC, type RunStopDelay } from '../../../shared/stopDelay.js';
import { onTimeWindow, LIVE_WINDOW_DAYS } from '../../../shared/rules/live.js';
import { daysAfter } from '../../../shared/routeMetrics.js';
import { loadLiveAgencyConfig } from '../live-agency-config.js';
import { assertDistinctFeeds, feedsOverlapping, readFeedCoverage } from '../live-gtfs-feeds.js';

const args: Record<string, string> = {};
process.argv.slice(2).forEach((a, i, all) => { if (a.startsWith('--')) args[a.slice(2)] = all[i + 1]; });
/** One or several timetable folders (--gtfs a,b): a window that spans a feed change uses each date's own feed (CIV-297). */
const FEED_ARG = String(args.gtfs ?? '').split(',').map(x => x.trim()).filter(Boolean);
export const ARCHIVE = args.archive;
export const ROUTE = args.route ?? '504';
export const OUT = args.out;
export const AGENCY = args.agency ?? 'ttc';
export const LIVE = loadLiveAgencyConfig(AGENCY);
/** CIV-2222: the agency's own on-time window where it publishes one (TTC: 30 s early to 5 min late), else Atlas's. */
export const WINDOW = onTimeWindow(AGENCY);
/** #1789: per service date, runs with no departure from their trip's first stop, rated at the first stop they served. */
export const partwayByDate = new Map<string, { runs: number; far: number; rematched: number }>();
/** The trip starts given to runs that started partway: dropped again when the same trip on the same day is already rated. */
export const partwayStarts = new Set<RunStopDelay>();
export const TZ = LIVE.timeZone;
export const DAYS = Number(args.days ?? LIVE_WINDOW_DAYS);
export const OBS_OUT = args['obs-out'];
/** Optional: a folder to write the string-line data into, one file per service day (the last 3), <route>-<date>.json. */
export const STRINGS_DIR = args['strings-dir'];
/** Optional: write each measured end-to-end trip time (for hand-checking). */
export const RUNTIMES_OUT = args['runtimes-out'];
// CIV-2919: Speed. --speed-out is the private traversal file (start time and duration per stretch, plus seconds stuck while
// STUCK_TIME is on, CIV-4075; no vehicle ids);
// --speed-summary-out is the figures built from it (summarizeSpeed), the only file a reader may use.
export const SPEED_OUT = args['speed-out'];
export const SPEED_SUMMARY_OUT = args['speed-summary-out'];
/** CIV-4173 trial: every counted stuck spot, tagged when it meets the red-light test (STUCK_TIME.redLight); review only. */
export const STUCK_SPOTS_OUT = args['stuck-spots-out'];
/** Trips whose headsign contains this text (any case) are another service under the same route number (e.g. replacement buses): left out and counted. Plain text, not a pattern. */
export const EXCLUDE_HEADSIGN = args['exclude-headsign'] ? String(args['exclude-headsign']).toLowerCase() : null;
// A separate service that shares the route number (the 507M shuttle): its own trips carry the name in the headsign; its
// return trips do not, so they are known by starting, in the other direction, where its named trips end.
export const SEPARATE_SERVICE = args['separate-service'] ? String(args['separate-service']).toLowerCase() : null;
// CIV-2033: the departure offset and the delay cap are History's and Live's alike (shared/stopDelay.ts).
export const MAX_DELAY_SEC = MAX_STOP_DELAY_SEC;
/** A run whose median delay is this far off its own trip may be on a swapped trip number... */
export const SWAP_OFF_SEC = 900;
/** ...when another scheduled trip on the same pattern fits within this many seconds at this share of stops. */
export const SWAP_FIT_SEC = 180;
export const SWAP_FIT_SHARE = 0.8;
/**
 * CIV-5312 (CIV-5409): a far-off run that fits another service day's trip is left out as a timetable mismatch only on a
 * service date where at least this share of the route's runs do so. A late bus fits a weekend trip by chance (5-29% of
 * far-off runs on busy TTC routes), so one run alone is not enough; a day the feed ran another day's timetable shows it
 * across most runs.
 */
export const OTHER_DAY_DATE_SHARE = 0.5;

export function readCsvFile(path: string, keep?: (row: Record<string, string>) => boolean): Record<string, string>[] {
  const lines = readFileSync(path, 'utf8').split(/\r?\n/);
  const header = lines[0].replace(/^﻿/, '').split(',');
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    // TTC and Kingston files quote some fields but never embed commas in them.
    const cells = lines[i].split(',').map(c => c.replace(/^"|"$/g, ''));
    const row: Record<string, string> = {};
    header.forEach((h, j) => { row[h] = cells[j] ?? ''; });
    if (!keep || keep(row)) rows.push(row);
  }
  return rows;
}
export const gtfsSec = (s: string) => { const [h, m, x] = s.split(':').map(Number); return h * 3600 + m * 60 + x; };

// --- time helpers (the agency's timezone) ---
const partsFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', hourCycle: 'h23' });
const localCache = new Map<number, { date: string; hour: number }>();
export function local(epochSec: number): { date: string; hour: number } {
  // Offsets are whole quarter hours, so local date/hour is constant within a UTC quarter hour.
  const key = Math.floor(epochSec / 900);
  const hit = localCache.get(key);
  if (hit) return hit;
  const v = localUncached(key * 900);
  localCache.set(key, v);
  return v;
}
function localUncached(epochSec: number): { date: string; hour: number } {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(epochSec * 1000)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}
export const hourOf = (t: number) => local(t).hour;
/** Epoch of GTFS "noon minus 12h" for a local service date. */
export function serviceDayStart(date: string): number {
  const noonUtc = Date.parse(`${date}T12:00:00Z`) / 1000;
  const h = local(noonUtc).hour; // local hour at 12:00Z, e.g. 8 in EDT
  return noonUtc + (12 - h) * 3600 - 12 * 3600;
}
export const prevDate = (d: string) => daysAfter(d, -1);

// --- static GTFS ---
// With one folder this is exactly the single timetable. With several, each feed's trip, service and shape ids are
// prefixed with its key (the TTC reuses service ids 1-4 in every feed), the stops are merged (the newest feed wins), and
// each service date is looked up in the one feed that covers it (feedForDate).
const ALL_FEEDS = FEED_ARG.map(d => readFeedCoverage(d, readCsvFile)).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
assertDistinctFeeds(ALL_FEEDS);
/** Given several folders, a date no feed covers is an error (one folder keeps the old behaviour: such days are dropped). */
export const STRICT = ALL_FEEDS.length > 1;
// Only the feeds that overlap the analysis window are used, so a window inside one feed is analysed exactly as with that
// feed alone. The window is the last --days archive dates (by file name).
const archiveDates = readdirSync(ARCHIVE).filter(f => f.startsWith(`${ROUTE}-`) && f.endsWith('.jsonl')).map(f => f.slice(ROUTE.length + 1, -6)).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
export const FEEDS = STRICT && archiveDates.length ? feedsOverlapping(ALL_FEEDS, archiveDates.slice(-DAYS)[0], archiveDates[archiveDates.length - 1]) : ALL_FEEDS;
if (!FEEDS.length) { console.error('live-segment-delay: --gtfs needs a timetable folder (or a comma-separated list of them)'); process.exit(2); }
/** The newest feed's folder: what the agency summary reads its route names from. */
export const GTFS = FEEDS[FEEDS.length - 1].dir;
