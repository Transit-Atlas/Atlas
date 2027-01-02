// Part of scripts/live/live-segment-delay.ts (CIV-4098): setup. Runs when the entry imports it; code moved verbatim.
import { readCsvByLine } from '../live-agency-summary.js';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { MAX_STOP_DELAY_SEC, type RunStopDelay } from '../../../shared/stopDelay.js';
import { onTimeWindow, LIVE_WINDOW_DAYS } from '../../../shared/rules/live.js';
import { daysAfter } from '../../../shared/routeMetrics.js';
import { loadLiveAgencyConfig } from '../live-agency-config.js';
import { localDate, localHour, serviceDateAtLocal } from '../../../shared/liveAgencyConfig.js';
import { assertDistinctFeeds, daysShareByFeed, feedsOverlapping, readFeedCoverage } from '../live-gtfs-feeds.js';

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
/**
 * CIV-6543: service dates whose trips don't match the agency's timetable (live-gtfs-for-window.ts --report), a,b. They are read as days with no
 * service, so nothing on them is measured and none of their trips is scheduled; the weeks still name them, as days left out.
 */
export const DAYS_NOT_MATCHED: ReadonlySet<string> = new Set(String(args['days-not-matched'] ?? '').split(',').filter(Boolean));
/** Set by a batch of routes, which builds the agency summary once itself (CIV-6682). */
export const SKIP_AGENCY_SUMMARY = 'skip-agency-summary' in args;
/** Trips whose headsign contains this text (any case) are another service under the same route number (e.g. replacement buses): left out and counted. Plain text, not a pattern. */
export const EXCLUDE_HEADSIGN = args['exclude-headsign'] ? String(args['exclude-headsign']).toLowerCase() : null;
// A separate service that shares the route number (the 507M shuttle): its own trips carry the name in the headsign; its
// return trips do not, so they are known by starting, in the other direction, where its named trips end.
export const SEPARATE_SERVICE = args['separate-service'] ? String(args['separate-service']).toLowerCase() : null;
// CIV-2033: the departure offset and the delay cap are History's and Live's alike (shared/stopDelay.ts).
export const MAX_DELAY_SEC = MAX_STOP_DELAY_SEC;
// The trip-number swap check's limits (CIV-5585: shared/rules/live.ts, which the method text reads too).
export { SWAP_FIT_SEC, SWAP_FIT_SHARE, SWAP_OFF_SEC } from '../../../shared/rules/live.js';
/**
 * CIV-5312 (CIV-5409): a far-off run that fits another service day's trip is left out as a timetable mismatch only on a
 * service date where at least this share of the route's runs do so. A late bus fits a weekend trip by chance (5-29% of
 * far-off runs on busy TTC routes), so one run alone is not enough; a day the feed ran another day's timetable shows it
 * across most runs.
 */
export const OTHER_DAY_DATE_SHARE = 0.5;

export function readCsvFile(path: string, keep?: (row: Record<string, string>) => boolean): Record<string, string>[] {
  // CIV-5673 (#2381): the Live scripts' quote-aware reader, line by line (Burlington's "DOWNTOWN BURLINGTON, JOHN ST").
  return readCsvByLine(readFileSync(path, 'utf8'), keep);
}
export const gtfsSec = (s: string) => { const [h, m, x] = s.split(':').map(Number); return h * 3600 + m * 60 + x; };

// --- time helpers (the agency's timezone) ---
const localCache = new Map<number, { date: string; hour: number }>();
export function local(epochSec: number): { date: string; hour: number } {
  // Offsets are whole quarter hours, so local date/hour is constant within a UTC quarter hour.
  const key = Math.floor(epochSec / 900);
  const hit = localCache.get(key);
  if (hit) return hit;
  const v = { date: localDate(key * 900_000, TZ), hour: localHour(key * 900_000, TZ) };
  localCache.set(key, v);
  return v;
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
/** GTFS service date: trips after midnight (before the service-day end, 6 a.m., CIV-5478) belong to the previous day. */
export const serviceDateOf = (t: number) => { const l = local(t); return serviceDateAtLocal(l.date, l.hour, LIVE.serviceDayEndHour); };
/** The last service date the route's recordings reach: the newest file can hold only the night before's last buses, or nothing. */
const lastRecordedDate = () => {
  for (const d of [...archiveDates].reverse()) {
    const last = readFileSync(join(ARCHIVE, `${ROUTE}-${d}.jsonl`), 'utf8').trimEnd().split('\n').pop();
    if (last) return serviceDateOf((JSON.parse(last) as { ts: number }).ts);
  }
  return '';
};
/** CIV-7398: the share of the window's days each timetable covers. Figures over the whole window count its trips by it, so a timetable that barely touches the window doesn't choose them. */
export const WINDOW_SHARE: ReadonlyMap<string, number> = FEEDS.length < 2 ? new Map(FEEDS.map(f => [f.key, 1])) : (last => daysShareByFeed(FEEDS, archiveDates.filter(d => d <= last).slice(-DAYS)))(lastRecordedDate());
if (!FEEDS.length) { console.error('live-segment-delay: --gtfs needs a timetable folder (or a comma-separated list of them)'); process.exit(2); }
/** The newest feed's folder: what the agency summary reads its route names from. */
export const GTFS = FEEDS[FEEDS.length - 1].dir;
