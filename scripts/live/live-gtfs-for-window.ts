/**
 * Get every TTC timetable a window of service dates needs for the Live analysis (CIV-1407), and report how well each
 * day's archived vehicle positions match the timetable that day uses.
 *
 *   npx tsx scripts/live/live-gtfs-for-window.ts --days 15 --feeds-dir <dir> --surface <dir> --archive <dir>
 *                                           [--report <file.json>] [--cache <dir>] [--min-share 0.9] [--keep-new <dir>] [--set-routes-aside 1] [--leave-days-out 1] [--skip-bad-days 1]
 *
 * 1. The window is the last --days Toronto service dates before today (the dates scripts/live/live-fetch-archive.ts --days fetches).
 * 2. For each date it picks the stored surface zip with the rule scripts/live/live-gtfs-for-date.ts uses (surfaceKeyForDate),
 *    and unzips each distinct zip into --feeds-dir/<feed start>/, the layout scripts/live/live-analyze.sh reads when a window
 *    spans a timetable change, each with its stop times cut by route for the analysis (stopTimesByRoute.ts). The newest one also goes into --surface, which the agency summary reads route names from.
 *    CIV-6738: when a date has no stored timetable (the TTC has started a new one), the TTC's current zip is downloaded from
 *    Toronto Open Data, or from its Mobility Database copy, and used for the dates it covers. Step 3 checks it like any other.
 *    --keep-new <dir> also leaves that zip there, for live-report-refresh.yml to store.
 * 3. For each date it takes the trip ids the vehicles reported during that SERVICE date (6 a.m. to 6 a.m. Toronto, so
 *    two UTC archive files) and counts how many are in the timetable the analysis will use for it (feedForDate, the
 *    analysis's own rule), and in every other unpacked timetable. A day with positions and no timetable, a match below
 *    --min-share, or another timetable that matches MORE of the day's ids than the chosen one (two TTC feeds share
 *    thousands of trip ids, so a wrong feed can still pass the share) fails the run after the report is written.
 *    A day with no positions at all is reported, not failed: the analysis leaves it out by itself.
 *    --leave-days-out 1 (the trip record only): a day tripRecordDaysLeftOut.ts names passes as left out (CIV-8092), and any other bad
 *    day stops the run only when no day passes (CIV-8098): the report still names it, and the trip record never saves it.
 *    --skip-bad-days 1 (Studio's daily Live files and the MCP's, CIV-6543): a bad day stops the run only when no day passes. The report names it,
 *    and the analysis counts it nowhere (live-segment-delay.ts --days-not-matched).
 *    --set-routes-aside 1 (CIV-7602, the trip record only): a day below --min-share still passes when the miss is only on a few
 *    routes that fit on another day of the window (setRoutesAside, failLastingMisses); the report names them.
 *
 * --agency <slug> (default ttc; CIV-1686): any other agency has no stored surface timetable, so step 2 uses the agency's
 * own static GTFS from the reprocess's archive (gtfs/archive/<slug>/, the zips the pipeline built the map from): newest
 * upload first, each unpacked into --feeds-dir/<zip name>/, until every date of the window is covered or --max-zips
 * (default 10) were read (agencyFeedsForWindow). Dates, service-date bounds and timezone come from the agency
 * (shared/liveAgencyConfig.ts). --surface is optional for it (no agency page reads it). Step 3 is the same.
 *
 * Read-only on R2. Needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_ARCHIVE_BUCKET_NAME.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { readCsv } from './live-agency-summary.js';
import { torontoDate, torontoServiceStart } from './live-fetch-archive.js';
import { LIVE_ARCHIVE_KEPT_DAYS } from '../../shared/rules/live.js';
import type { RouteSetAside } from '../../shared/liveTripRecord.js';
import { leaveDaysOut } from './tripRecordDaysLeftOut.js';
import { localDate, localServiceStart } from '../../shared/liveAgencyConfig.js';
import { daysAfter } from '../../shared/routeMetrics.js';
import { loadLiveAgencyConfig } from './live-agency-config.js';
import { describeFeeds, feedForDate, readFeedCoverage, uncoveredDates, type FeedCoverage } from './live-gtfs-feeds.js';
import { matchShare, surfaceKeyForDate, tripsTxtIds, unzipTxt } from './live-gtfs-for-date.js';
import { LIVE_SURFACE_PREFIX } from './live-store-surface-gtfs.js';
import { joinTimetable } from './joinTimetables.js';
import { cutStopTimesByRoute } from './stopTimesByRoute.js';

/** Where an agency's service date ends (6 a.m. local, shared/serviceDay.ts). */
/** `unscheduledTripId` (#1801): live trip ids with no scheduled trip by design, left out of the match. */
export interface WindowClock { timeZone: string; serviceDayEndHour: number; unscheduledTripId?: RegExp | null }

/**
 * CIV-5823: "now" for the window. With --through <date> the window ends on that service date (a trip-record backfill of
 * older days); the time is that date's following noon UTC, so the local date is the day after it in every zone.
 */
export function nowFor(args: Record<string, string>): number {
  if (!args.through) return Date.now();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.through)) { console.error('live-gtfs-window: --through must be YYYY-MM-DD'); process.exit(2); }
  return Date.parse(`${daysAfter(args.through, 1)}T12:00:00Z`);
}

/** The last `n` Toronto (or the agency's local) service dates before the local date of `nowMs`, oldest first. */
export function windowServiceDates(n: number, nowMs: number, clock?: WindowClock): string[] {
  const today = clock ? localDate(nowMs, clock.timeZone) : torontoDate(nowMs);
  const out: string[] = [];
  for (let i = n; i >= 1; i--) out.push(daysAfter(today, -i));
  return out;
}

/**
 * Distinct trip ids the vehicles reported during one service date: snapshots from 6 a.m. Toronto on `date` up to 6 a.m.
 * the next morning. Archive files are named by UTC day, so a service date is the later part of its own file and the
 * early part of the next one. `files` is the archive folder's file names; `read` returns one file's text.
 */
export function serviceDateTripIds(files: readonly string[], read: (file: string) => string, date: string, clock?: WindowClock): Set<string> {
  return new Set(serviceDateTripRoutes(files, read, date, clock).keys());
}

/** The same trip ids, each with the route it was reported on: the archive keeps one file per route and UTC day (<route>-<date>.jsonl). */
export function serviceDateTripRoutes(files: readonly string[], read: (file: string) => string, date: string, clock?: WindowClock): Map<string, string> {
  const start = (d: string) => clock ? localServiceStart(d, clock.timeZone, clock.serviceDayEndHour) : torontoServiceStart(d);
  const from = start(date), to = start(daysAfter(date, 1));
  const ids = new Map<string, string>();
  for (const day of [date, daysAfter(date, 1)]) {
    for (const f of files) {
      if (!f.endsWith(`-${day}.jsonl`)) continue;
      const route = f.slice(0, -`-${day}.jsonl`.length);
      for (const line of read(f).split('\n')) {
        if (!line) continue;
        const snap = JSON.parse(line) as { ts?: number; v: unknown[][] };
        if (typeof snap.ts !== 'number' || snap.ts < from || snap.ts >= to) continue;
        for (const v of snap.v) if (typeof v[1] === 'string' && v[1] && !clock?.unscheduledTripId?.test(v[1]) && !ids.has(v[1])) ids.set(v[1], route);
      }
    }
  }
  return ids;
}

export interface WindowDayMatch {
  date: string; feed: string | null; matched: number; total: number; share: number | null; problem: string | null;
  /** The same day against every other unpacked timetable. */
  others: Array<{ feed: string; matched: number; share: number }>;
  /** CIV-7602: the routes left out of the match (setRoutesAside); absent when none were. */
  routesSetAside?: RouteSetAside[];
  /** CIV-8092: why the trip record leaves this day out (tripRecordDaysLeftOut.ts); absent on every other day. */
  leftOut?: string;
}

/**
 * CIV-7602: the routes to leave out of a day's match, or null when leaving routes out doesn't explain the miss. A route is left
 * out when most of its trips aren't in the timetable (GRT's December 25: 52 trips on one route in no timetable, every other
 * route's 140 all in it). The other routes together must still reach `minShare`, and the ones left out must carry less than half
 * of the day's trips: a wrong timetable misses on most routes, so it still fails.
 */
export function setRoutesAside(live: ReadonlyMap<string, string>, timetable: ReadonlySet<string>, minShare: number): RouteSetAside[] | null {
  const byRoute = new Map<string, RouteSetAside>();
  for (const [id, route] of live) {
    const r = byRoute.get(route) ?? { route, matched: 0, total: 0 };
    r.total++; if (timetable.has(id)) r.matched++;
    byRoute.set(route, r);
  }
  const mostlyMissing = (r: RouteSetAside) => r.matched * 2 < r.total;
  const aside = [...byRoute.values()].filter(mostlyMissing).sort((a, b) => (a.route < b.route ? -1 : 1));
  const kept = [...byRoute.values()].filter(r => !mostlyMissing(r));
  const sum = (rows: RouteSetAside[], k: 'matched' | 'total') => rows.reduce((n, r) => n + r[k], 0);
  if (!aside.length || !kept.length || sum(aside, 'total') * 2 >= live.size || sum(kept, 'matched') < minShare * sum(kept, 'total')) return null;
  return aside;
}

/**
 * One day's line of the report: the timetable it uses, the share of its live trip ids found there, and the same count
 * for every other timetable. `timetables` is feed key -> its trip ids. With `routeOf` (each trip's route), a day below
 * `minShare` passes when setRoutesAside explains it; another timetable matching more of the day still fails it.
 */
export function dayMatch(date: string, live: Set<string>, feed: FeedCoverage | null, timetables: ReadonlyMap<string, Set<string>>, minShare: number, routeOf?: ReadonlyMap<string, string>): WindowDayMatch {
  const others = [...timetables].filter(([key]) => key !== feed?.key).map(([key, ids]) => { const m = matchShare(live, ids); return { feed: key, matched: m.matched, share: m.share }; });
  if (live.size === 0) return { date, feed: feed?.key ?? null, matched: 0, total: 0, share: null, problem: null, others: [] };
  const chosen = feed ? timetables.get(feed.key) : undefined;
  if (!feed || !chosen) return { date, feed: null, matched: 0, total: live.size, share: null, problem: 'no stored timetable covers this date', others };
  const { matched, total, share } = matchShare(live, chosen);
  const better = others.filter(o => o.matched > matched).sort((a, b) => b.matched - a.matched)[0];
  const aside = routeOf && !better && share < minShare ? setRoutesAside(routeOf, chosen, minShare) : null;
  if (aside) return { date, feed: feed.key, matched, total, share, problem: null, others, routesSetAside: aside };
  const problem = better ? `timetable ${better.feed} matches more of this day (${(better.share * 100).toFixed(1)}%) than the one chosen: wrong timetable for the date`
    : share < minShare ? `below ${(minShare * 100).toFixed(0)}%: the timetable does not match the live feed` : null;
  return { date, feed: feed.key, matched, total, share, problem, others };
}

/**
 * CIV-7602: a route set aside must run service of its own on some days only. One that fits its timetable on no day of the window
 * points to a wrong or missing timetable (a second timetable that never joined), so those days fail as before. `routesOn`: each
 * date's trip ids with their routes.
 */
export function failLastingMisses(rows: readonly WindowDayMatch[], routesOn: ReadonlyMap<string, ReadonlyMap<string, string>>, timetables: ReadonlyMap<string, ReadonlySet<string>>): WindowDayMatch[] {
  const fits = new Set<string>();
  for (const r of rows) {
    const known = r.feed ? timetables.get(r.feed) : undefined;
    // CIV-8098: a day that fails its own check proves nothing about its routes.
    if (!known || r.problem) continue;
    const count = new Map<string, { matched: number; total: number }>();
    for (const [id, route] of routesOn.get(r.date) ?? []) {
      const c = count.get(route) ?? { matched: 0, total: 0 };
      c.total++; if (known.has(id)) c.matched++;
      count.set(route, c);
    }
    for (const [route, c] of count) if (c.matched * 2 >= c.total) fits.add(route);
  }
  let failed = false;
  const checked = rows.map(r => {
    const lasting = (r.routesSetAside ?? []).filter(a => !fits.has(a.route)).map(a => a.route);
    if (!lasting.length) return r;
    failed = true;
    const { routesSetAside: _dropped, ...rest } = r;
    return { ...rest, problem: `below the share, and ${lasting.join(', ')} fits the timetable on no day of the window: the timetable does not match the live feed` };
  });
  // A day failed here was proof for another day's route until now, so the rest are checked again without it.
  return failed ? failLastingMisses(checked, routesOn, timetables) : checked;
}

/** An archived zip of the agency's static GTFS (gtfs/archive/<slug>/<YYYYMMDD>-<hash>.zip). */
export interface ArchivedZip { key: string; lastModified: Date | null }

/**
 * Which of an agency's archived static timetables a window of service dates needs (CIV-1686). Reads zips newest upload
 * first (no upload time: last, by key), keeps each one that covers a date no kept zip covers yet, and stops once every
 * date is covered or `maxZips` were read. `load` unpacks one zip and returns its coverage; `discard` removes one that
 * was read but not kept. Which kept feed a date then uses is the analysis's own rule (feedForDate), checked by the caller.
 */
export async function agencyFeedsForWindow(
  zips: readonly ArchivedZip[], dates: readonly string[], load: (key: string) => Promise<FeedCoverage>,
  discard: (feed: FeedCoverage) => void = () => {}, maxZips = 10,
): Promise<{ feeds: FeedCoverage[]; read: number; uncovered: string[] }> {
  const order = zips.filter(z => z.key.endsWith('.zip')).sort((a, b) =>
    (b.lastModified?.getTime() ?? -Infinity) - (a.lastModified?.getTime() ?? -Infinity) || (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
  const feeds: FeedCoverage[] = [];
  let uncovered = [...dates];
  let read = 0;
  for (const z of order) {
    if (!uncovered.length || read >= maxZips) break;
    const feed = await load(z.key);
    read++;
    const covers = uncovered.filter(d => feedForDate([feed], d));
    if (!covers.length) { discard(feed); continue; }
    feeds.push(feed);
    uncovered = uncovered.filter(d => !covers.includes(d));
  }
  return { feeds, read, uncovered };
}

/** The timetable that covers the most of `dates`, the latest-starting on a tie: one timetable joins one (their trip ids repeat). */
export function mostDates(feeds: readonly FeedCoverage[], dates: readonly string[]): FeedCoverage | null {
  const covers = (f: FeedCoverage) => dates.filter(d => feedForDate([f], d)).length;
  return [...feeds].sort((a, b) => covers(b) - covers(a) || (a.start < b.start ? 1 : -1))[0] ?? null;
}

/** The TTC's current surface timetable: Toronto Open Data's file, then the Mobility Database's copy of it (mdb-2253). */
export const CURRENT_SURFACE_URLS = [
  'https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/bd4809dd-e289-4de8-bbde-c5c00dafbf4f/resource/28514055-d011-4ed7-8bb0-97961dfe2b66/download/surfacegtfs.zip',
  'https://files.mobilitydatabase.org/mdb-2253/latest.zip',
] as const;

/** How long one download of the zip (about 116 MB) may take. */
const SURFACE_DOWNLOAD_TIMEOUT_MS = 5 * 60_000;

async function downloadZip(url: string): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(SURFACE_DOWNLOAD_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * CIV-6738: the TTC's current surface timetable, unpacked into <feedsDir>/<feed start>-current/, when it covers any of
 * `missing` (dates no stored timetable covers); null when it covers none or neither copy can be read, so the date is still
 * reported as having no timetable. The second copy is tried when the first fails or covers none of the dates.
 * `keepZipIn`: a folder the zip used is also written to, for the job that stores it (live-store-surface-gtfs.ts).
 */
export async function currentSurfaceFeed(
  missing: readonly string[], feedsDir: string, download: (url: string) => Promise<Buffer> = downloadZip, keepZipIn?: string,
): Promise<FeedCoverage | null> {
  if (!missing.length) return null;
  const tmp = join(feedsDir, 'current');
  for (const url of CURRENT_SURFACE_URLS) {
    rmSync(tmp, { recursive: true, force: true });
    try {
      const zip = await download(url);
      const files = await unzipTxt(zip, tmp);
      if (!files.includes('trips.txt')) throw new Error('has no trips.txt');
      const feed = readFeedCoverage(tmp, p => readCsv(readFileSync(p, 'utf8')));
      if (uncoveredDates([feed], missing).length < missing.length) {
        const dir = join(feedsDir, `${feed.start.slice(0, 4)}-${feed.start.slice(4, 6)}-${feed.start.slice(6, 8)}-current`);
        rmSync(dir, { recursive: true, force: true });
        renameSync(tmp, dir);
        if (keepZipIn) { mkdirSync(keepZipIn, { recursive: true }); writeFileSync(join(keepZipIn, 'surfacegtfs.zip'), zip); }
        console.log(`live-gtfs-window: ${missing.join(', ')} not in a stored timetable; using the TTC's current one from ${url} (${feed.key}, ${feed.start}-${feed.end})`);
        return { ...feed, dir };
      }
      console.error(`live-gtfs-window: ${url} (${feed.key}, ${feed.start}-${feed.end}) covers none of ${missing.join(', ')}`);
    } catch (err) {
      console.error(`live-gtfs-window: could not use ${url}: ${err instanceof Error ? err.message : err}`);
    }
  }
  rmSync(tmp, { recursive: true, force: true });
  return null;
}

/** The longest window this script reads, in days (a command-line limit, not a sample minimum): what the recorder keeps, as the trend backfill reads (CIV-5237). */
const MAX_WINDOW_DAYS = LIVE_ARCHIVE_KEPT_DAYS;

async function main() {
  await import('../../pipeline/loadEnv.js');
  const argv = process.argv.slice(2);
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) args[argv[i].slice(2)] = argv[++i] ?? '';
  const days = Number(args.days ?? 15);
  const minShare = Number(args['min-share'] ?? 0.9);
  if (!Number.isInteger(days) || days < 1 || days > MAX_WINDOW_DAYS) { console.error(`live-gtfs-window: --days must be a whole number from 1 to ${MAX_WINDOW_DAYS}`); process.exit(2); }
  const agency = args.agency ?? 'ttc';
  if (agency !== 'ttc') return otherAgency(agency, days, minShare, args);
  if (!args['feeds-dir'] || !args.surface) { console.error('live-gtfs-window: give --feeds-dir <dir> and --surface <dir>'); process.exit(2); }
  const feedsDir = resolve(args['feeds-dir']);
  const surface = resolve(args.surface);
  const archiveDir = resolve(args.archive ?? join(process.env.LIVE_DATA ?? '../_live-data', 'archive'));
  const cache = resolve(args.cache ?? join(process.env.RUNNER_TEMP ?? '../_feeds', 'surface-cache'));
  if (!existsSync(archiveDir)) { console.error(`live-gtfs-window: no archive folder at ${archiveDir}`); process.exit(1); }

  const dates = windowServiceDates(days, nowFor(args));
  const { r2GetArchiveBuffer, r2ListArchiveObjects } = await import('../../pipeline/r2.js');
  const keys = (await r2ListArchiveObjects(LIVE_SURFACE_PREFIX)).map(o => o.key);
  const wanted = [...new Set(dates.map(d => surfaceKeyForDate(keys, d)).filter((k): k is string => !!k))].sort();

  mkdirSync(cache, { recursive: true });
  const feeds: FeedCoverage[] = [];
  const tripIds = new Map<string, Set<string>>();
  for (const key of wanted) {
    const local = join(cache, basename(key));
    if (!existsSync(local)) {
      const body = await r2GetArchiveBuffer(key);
      if (!body) { console.error(`live-gtfs-window: could not read ${key}`); process.exit(1); }
      writeFileSync(local, body);
    }
    const dir = join(feedsDir, basename(key, '.zip'));
    const files = await unzipTxt(readFileSync(local), dir);
    if (!files.includes('trips.txt')) { console.error(`live-gtfs-window: ${key} has no trips.txt`); process.exit(1); }
    const feed = readFeedCoverage(dir, p => readCsv(readFileSync(p, 'utf8')));
    feeds.push(feed);
    tripIds.set(feed.key, tripsTxtIds(readFileSync(join(dir, 'trips.txt'), 'utf8')));
    console.log(`live-gtfs-window: ${key} -> ${dir} (${feed.key}, ${feed.start}-${feed.end})`);
  }
  const current = await currentSurfaceFeed(uncoveredDates(feeds, dates), feedsDir, downloadZip, args['keep-new'] && resolve(args['keep-new']));
  if (current) {
    feeds.push(current);
    tripIds.set(current.key, tripsTxtIds(readFileSync(join(current.dir, 'trips.txt'), 'utf8')));
  }
  if (!feeds.length) { console.error(`live-gtfs-window: no surface GTFS, stored in ${LIVE_SURFACE_PREFIX} or current, covers a date up to ${dates.at(-1)}`); process.exit(1); }
  // The agency summary reads route names from one folder: the newest timetable.
  const newest = [...feeds].sort((a, b) => (a.start < b.start ? -1 : 1)).at(-1)!;
  cpSync(newest.dir, surface, { recursive: true });
  for (const f of feeds) cutStopTimesByRoute(f.dir);

  checkAndReport(archiveDir, dates, feeds, tripIds, minShare, args.report);
}

/** Whether the trip record may save the day: it has positions, passes its own check and isn't left out by name. */
const passesItsCheck = (r: WindowDayMatch): boolean => r.total > 0 && !r.problem && !r.leftOut;

/** Whether the days' checks stop the run here: any bad day does, but the trip record (CIV-8098) and Studio's Live files (CIV-6543) stop only when no day passes. */
export const windowStops = (rows: readonly WindowDayMatch[], goesOnWithout: boolean): boolean =>
  rows.some(r => r.problem) && !(goesOnWithout && rows.some(passesItsCheck));

/** Step 3, the same for every agency: each date's match against the timetable it uses; writes --report, exits 1 on a problem. */
function checkAndReport(archiveDir: string, dates: string[], feeds: FeedCoverage[], tripIds: Map<string, Set<string>>, minShare: number, report: string | undefined, clock?: WindowClock, routesAside = false, leaveOutFor?: string, skipBadDays = false): void {
  const files = readdirSync(archiveDir);
  const read = (f: string) => readFileSync(join(archiveDir, f), 'utf8');
  const routesOn = new Map<string, Map<string, string>>();
  const checked = failLastingMisses(dates.map(date => {
    const feed = feedForDate(feeds, date);
    const live = serviceDateTripRoutes(files, read, date, clock);
    routesOn.set(date, live);
    return dayMatch(date, new Set(live.keys()), feed, tripIds, minShare, routesAside ? live : undefined);
  }), routesOn, tripIds);
  const rows = leaveOutFor ? leaveDaysOut(leaveOutFor, checked) : checked;
  for (const r of rows) {
    const share = r.share == null ? (r.total ? 'no timetable' : 'no positions') : `${(r.share * 100).toFixed(1)}%`;
    const rest = r.others.map(o => `${o.feed} ${(o.share * 100).toFixed(1)}%`).join(', ');
    console.log(`live-gtfs-window: ${r.date} ${r.feed ?? '-'} ${r.matched}/${r.total} ${share}${rest ? ` (other: ${rest})` : ''}${r.problem ? `  <-- ${r.problem}` : ''}${r.leftOut ? `  (left out: ${r.leftOut})` : ''}${r.routesSetAside ? `  (set aside: ${r.routesSetAside.map(a => `${a.route} ${a.matched}/${a.total}`).join(', ')})` : ''}`);
  }
  const problems = rows.filter(r => r.problem);
  const withPositions = rows.filter(r => r.total > 0).length;
  const ok = problems.length === 0 && withPositions > 0;
  if (report) {
    mkdirSync(resolve(report, '..'), { recursive: true });
    writeFileSync(resolve(report), JSON.stringify({ schema: 1, from: dates[0], to: dates.at(-1), minShare, feeds: feeds.map(f => ({ key: f.key, start: f.start, end: f.end })), days: rows, ok }, null, 2));
  }
  if (!withPositions) { console.error('live-gtfs-window: no archived positions for any date of the window'); process.exit(1); }
  // CIV-8098, CIV-6543: the trip record and Studio's Live files go on with the days that pass; each says which days these were (unsavedDays, unmatchedDays).
  if (problems.length && !windowStops(rows, leaveOutFor != null || skipBadDays)) { console.log(`live-gtfs-window: ${problems.length} day(s) can't be checked against a timetable and won't be used; the others will`); return; }
  if (problems.length) { console.error(`live-gtfs-window: ${problems.length} day(s) cannot be analysed against the stored timetables (${describeFeeds(feeds)})`); process.exit(1); }
}

/** --agency <slug> other than the TTC: the agency's own archived static GTFS (see the header). */
async function otherAgency(agency: string, days: number, minShare: number, args: Record<string, string>): Promise<void> {
  if (!args['feeds-dir']) { console.error('live-gtfs-window: give --feeds-dir <dir>'); process.exit(2); }
  const live = loadLiveAgencyConfig(agency);
  const clock: WindowClock = { timeZone: live.timeZone, serviceDayEndHour: live.serviceDayEndHour, unscheduledTripId: live.unscheduledTripId };
  const feedsDir = resolve(args['feeds-dir']);
  const archiveDir = resolve(args.archive ?? join(process.env.LIVE_DATA ?? '../_live-data', `archive-${agency}`));
  const cache = resolve(args.cache ?? join(process.env.RUNNER_TEMP ?? '../_feeds', 'archive-cache'), agency);
  const maxZips = Number(args['max-zips'] ?? 10);
  if (!existsSync(archiveDir)) { console.error(`live-gtfs-window: no archive folder at ${archiveDir}`); process.exit(1); }

  const dates = windowServiceDates(days, nowFor(args), clock).filter(d => !live.recordedFrom || d >= live.recordedFrom);
  if (!dates.length) { console.error(`live-gtfs-window: no date of the window is on or after ${live.recordedFrom}, when ${agency}'s recordings start to count`); process.exit(1); }
  const { r2GetArchiveBuffer, r2ListArchiveObjects } = await import('../../pipeline/r2.js');
  const prefix = `gtfs/archive/${agency}/`;
  const zips = await r2ListArchiveObjects(prefix);
  if (!zips.length) { console.error(`live-gtfs-window: no archived GTFS in ${prefix}`); process.exit(1); }
  mkdirSync(cache, { recursive: true });
  const unpackTo = (root: string) => async (key: string): Promise<FeedCoverage> => {
    const local = join(cache, key.slice('gtfs/archive/'.length).replace(/\//g, '__'));
    if (!existsSync(local)) {
      const body = await r2GetArchiveBuffer(key);
      if (!body) throw new Error(`could not read ${key}`);
      writeFileSync(local, body);
    }
    const dir = join(root, basename(key, '.zip'));
    const files = await unzipTxt(readFileSync(local), dir);
    if (!files.includes('trips.txt')) throw new Error(`${key} has no trips.txt`);
    return readFeedCoverage(dir, p => readCsv(readFileSync(p, 'utf8')));
  };
  const discard = (feed: FeedCoverage) => rmSync(feed.dir, { recursive: true, force: true });
  const { feeds, read, uncovered } = await agencyFeedsForWindow(zips, dates, unpackTo(feedsDir), discard, maxZips);
  for (const f of feeds) console.log(`live-gtfs-window: ${agency} ${basename(f.dir)} (${f.key}, ${f.start}-${f.end})`);
  console.log(`live-gtfs-window: read ${read} of ${zips.length} archived zips; ${uncovered.length ? `no timetable for ${uncovered.join(', ')}` : 'every date covered'}`);
  if (!feeds.length) { console.error(`live-gtfs-window: no archived ${agency} timetable covers ${dates[0]}..${dates.at(-1)}`); process.exit(1); }
  // CIV-6311: the agency's other timetables (GRT's ION light rail) join the main one each day uses, so their trips are found too.
  const { supplementalArchiveStem } = await import('../../pipeline/agencyFeeds.js');
  for (let n = 0; n < live.secondTimetables; n++) {
    const others = await r2ListArchiveObjects(`gtfs/archive/${supplementalArchiveStem(agency, n)}/`);
    for (const feed of feeds) {
      const own = dates.filter(d => feedForDate(feeds, d) === feed);
      const found = await agencyFeedsForWindow(others, own, unpackTo(join(cache, `second-${n + 1}`, feed.key)), discard, maxZips);
      const best = mostDates(found.feeds, own);
      if (best) joinTimetable(feed.dir, best.dir, `second${n + 1}:`, feed);
      console.log(`live-gtfs-window: ${agency} second timetable ${n + 1} for ${feed.key}: ${best ? `${best.key} (${best.start}-${best.end})` : `none of ${others.length} covers its ${own.length} days`}`);
    }
  }
  const tripIds = new Map(feeds.map(f => [f.key, tripsTxtIds(readFileSync(join(f.dir, 'trips.txt'), 'utf8'))] as const));
  if (args.surface) {
    const newest = [...feeds].sort((a, b) => (a.start < b.start ? -1 : 1)).at(-1)!;
    cpSync(newest.dir, resolve(args.surface), { recursive: true });
  }
  // After the join, so the second timetable's routes have files of their own too.
  for (const f of feeds) cutStopTimesByRoute(f.dir);
  checkAndReport(archiveDir, dates, feeds, tripIds, minShare, args.report, clock, args['set-routes-aside'] === '1', args['leave-days-out'] === '1' ? agency : undefined, args['skip-bad-days'] === '1');
}

if (process.argv[1] && resolve(process.argv[1]).endsWith('live-gtfs-for-window.ts')) {
  main().catch(err => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
}
