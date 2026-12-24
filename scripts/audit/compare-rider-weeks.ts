#!/usr/bin/env npx tsx
/**
 * For CIV-6050 (fixes list item 8, CIV-6134): the "which week does Atlas read" scan, kept so the
 * next chat does not rewrite it. For a run date, it runs each checkout's own picker
 * (pickRiderWeek in pipeline/serviceDays.ts, loaded from that checkout) over the same feeds, then
 * lists, per agency, the date each version reads for every day of the week (Monday to Sunday,
 * Saturday included) and the trips per route where the two versions differ. Read-only: it reads
 * the two checkouts and the feed folder and writes nothing; print the output or redirect it.
 *
 * A feed it cannot read is listed with the reason, never skipped silently. The folder holds one
 * `<slug>.zip` per agency; any other entry, dot entries aside, is listed as unreadable. Feed rows
 * are read once here (the zip's own calendar files, as serviceWeekKey reads them, and the file
 * date read as pipeline/readWeek.ts reads it: the earliest of the run date and the date-like
 * feed version, each side reading its own feed version), and each side picks with its own
 * anchor and agency flag (anchorWeekWhenRoutesDrop from its own config/agencies/<slug>.json,
 * when present).
 * Trips are counted before the agency's route filters, the same inputs the picker itself gets:
 * this scan answers which week is read, not what the published map then draws. Each checkout needs
 * its dependencies installed for its picker module to load, as with compare-dry-runs.ts --base-src.
 *
 * Run:
 *   npx tsx scripts/audit/compare-rider-weeks.ts --base=<checkout> --change=<checkout> --feeds=<dir> --run-date=<YYYY-MM-DD>
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import JSZip from 'jszip';
import { parseCsv } from '../../pipeline/parseGtfs.js';
import { ALL_DAYS, type DayName } from '../../shared/rules/days.js';
import { isYmd } from '../../shared/feedAvailability.js';
import type { GtfsCalendar, GtfsCalendarDate, GtfsFeedInfo } from '../../types/gtfs.js';

/** One checkout's picker, its anchor rule and its feed-version date reading. */
export type RiderWeekSide = Pick<typeof import('../../pipeline/serviceDays.js'), 'pickRiderWeek' | 'serviceAnchor' | 'feedVersionDate'>;
type SidePick = { side: RiderWeekSide; anchorWeekWhenRoutesDrop?: boolean };

export interface FeedRows {
  calendar: GtfsCalendar[];
  calendarDates: GtfsCalendarDate[];
  trips: Array<{ service_id: string; route_id: string }>;
  routes: Array<{ route_id: string; route_short_name?: string; route_long_name?: string }>;
  /** feed_info.txt's first feed_version, for each side's own file date reading; null when absent. */
  feedVersion: string | null;
}

/** A checkout's picker module (pipeline/serviceDays.ts): this checkout's, or the one under srcDir. */
export async function loadRiderWeekSide(srcDir: string): Promise<RiderWeekSide> {
  const path = resolve(srcDir, 'pipeline/serviceDays.ts');
  if (!existsSync(path)) throw new Error(`No pipeline/serviceDays.ts in ${srcDir}: that folder is not a checkout.`);
  return await import(pathToFileURL(path).href) as RiderWeekSide;
}

/** YYYYMMDD from YYYYMMDD or YYYY-MM-DD; throws on anything else, including impossible dates. */
export function normalizeRunDate(date: string): string {
  const ymd = date.replace(/-/g, '');
  if (!isYmd(ymd) || ymdOfDayNumber(dayNumber(ymd)) !== ymd) throw new Error(`Not a date: ${date} (use YYYY-MM-DD or YYYYMMDD)`);
  return ymd;
}

const dayNumber = (ymd: string): number => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8))) / 86400000;
const ymdOfDayNumber = (n: number): string => {
  const d = new Date(n * 86400000);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
};
const fmtDate = (ymd: string | null): string => (ymd ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : 'none');

/**
 * The file date a side picks with, as pipeline/readWeek.ts reads it: the earliest valid
 * (eight-digit) date of the run date and the side's feed-version date, or null when neither
 * is one. A feed with no date-like feed_version still gets the run date, so the listing-end
 * safeguard (pipeline/service-days/listingEnd.ts) can trip as it does in a real run.
 */
export function earliestFileDate(runDateYmd: string, versionDate: string | null): string | null {
  return [runDateYmd, versionDate].filter((d): d is string => !!d && /^\d{8}$/.test(d)).sort()[0] ?? null;
}

/**
 * One feed zip as the picker reads it: its own calendar.txt and calendar_dates.txt (no calendar
 * synthesized from calendar_dates, as in serviceWeekKey), trips, routes and feed version. A file
 * nested in a folder inside the zip is found by name. Throws when the zip cannot be read or has
 * no trips.txt.
 */
export async function readFeedZip(buf: Buffer): Promise<FeedRows> {
  const zip = await JSZip.loadAsync(buf);
  const file = (name: string) => zip.file(name) ?? zip.file(Object.keys(zip.files).find(f => f.endsWith(`/${name}`)) ?? '');
  const rows = async <T>(name: string): Promise<T[]> => {
    const entry = file(name);
    return entry ? parseCsv<T>(await entry.async('text')) : [];
  };
  if (!file('trips.txt')) throw new Error('no trips.txt in the zip');
  return {
    calendar: await rows<GtfsCalendar>('calendar.txt'),
    calendarDates: await rows<GtfsCalendarDate>('calendar_dates.txt'),
    trips: await rows<FeedRows['trips'][number]>('trips.txt'),
    routes: await rows<FeedRows['routes'][number]>('routes.txt'),
    feedVersion: (await rows<GtfsFeedInfo>('feed_info.txt'))[0]?.feed_version ?? null,
  };
}

/** Trips per route_id on each day of the week: route_id to its Monday to Sunday counts. */
export function tripsByRouteDay(trips: FeedRows['trips'], servicesByDay: Record<DayName, readonly string[]>): Map<string, Record<DayName, number>> {
  const byRoute = new Map<string, Record<DayName, number>>();
  const counts = (routeId: string) => {
    let row = byRoute.get(routeId);
    if (!row) {
      row = Object.fromEntries(ALL_DAYS.map(day => [day, 0])) as Record<DayName, number>;
      byRoute.set(routeId, row);
    }
    return row;
  };
  for (const day of ALL_DAYS) {
    const running = new Set(servicesByDay[day]);
    if (!running.size) continue;
    for (const t of trips) if (running.has(t.service_id)) counts(t.route_id)[day]++;
  }
  return byRoute;
}

export interface DayDates { day: DayName; base: string | null; change: string | null }
export interface RouteTripDiff { routeId: string; label: string; day: DayName; base: number; change: number }
export interface AgencyWeek {
  slug: string;
  /** The date each version reads for a day, Monday to Sunday; null when that version reads no date for the day. */
  dates: DayDates[];
  /** Trips per route (and day) where the counts differ; a route missing on a side counts 0 there. */
  tripDiffs: RouteTripDiff[];
  /** Whether any date or trip count differs. */
  changed: boolean;
}

/** One feed through both versions' pickers at the run date's anchor: dates for all seven days, trips per route that differ. */
export function scanAgency(slug: string, rows: FeedRows, base: SidePick, change: SidePick, runDateYmd: string): AgencyWeek {
  const pick = (label: string, { side, anchorWeekWhenRoutesDrop }: SidePick) => {
    try {
      return side.pickRiderWeek({
        calendar: rows.calendar,
        calendarDates: rows.calendarDates,
        trips: rows.trips,
        routes: rows.routes,
        anchor: side.serviceAnchor(runDateYmd),
        fileDate: earliestFileDate(runDateYmd, side.feedVersionDate(rows.feedVersion)),
        anchorWeekWhenRoutesDrop,
      });
    } catch (err) {
      throw new Error(`the ${label} version could not read it (${err instanceof Error ? err.message : String(err)})`);
    }
  };
  const baseWeek = pick('base', base).week;
  const changeWeek = pick('change', change).week;
  const dates = ALL_DAYS.map(day => ({ day, base: baseWeek.dates[day], change: changeWeek.dates[day] }));
  const labelOf = new Map(rows.routes.map(r => [r.route_id, r.route_short_name || r.route_long_name || r.route_id]));
  const baseTrips = tripsByRouteDay(rows.trips, baseWeek.services);
  const changeTrips = tripsByRouteDay(rows.trips, changeWeek.services);
  const tripDiffs: RouteTripDiff[] = [];
  for (const routeId of [...new Set([...baseTrips.keys(), ...changeTrips.keys()])].sort()) {
    for (const day of ALL_DAYS) {
      const b = baseTrips.get(routeId)?.[day] ?? 0;
      const c = changeTrips.get(routeId)?.[day] ?? 0;
      if (b !== c) tripDiffs.push({ routeId, label: labelOf.get(routeId) ?? routeId, day, base: b, change: c });
    }
  }
  tripDiffs.sort((x, y) => x.label.localeCompare(y.label, undefined, { numeric: true }) || x.routeId.localeCompare(y.routeId) || ALL_DAYS.indexOf(x.day) - ALL_DAYS.indexOf(y.day));
  return { slug, dates, tripDiffs, changed: tripDiffs.length > 0 || dates.some(d => d.base !== d.change) };
}

export interface UnreadableFeed { slug: string; reason: string }
export interface RiderWeekScan { agencies: AgencyWeek[]; unreadable: UnreadableFeed[] }

/**
 * Every feed against both versions at the run date. A feed that cannot be read (bad zip, no
 * trips.txt, a picker throwing) is listed in unreadable with its reason and the scan goes on.
 * `flagOf` reads a side's agency config flag for a slug; without it, no agency opts in.
 */
export async function scanFeeds(
  entries: ReadonlyArray<{ slug: string; buf: Buffer }>,
  base: RiderWeekSide,
  change: RiderWeekSide,
  runDateYmd: string,
  flagOf: (which: 'base' | 'change', slug: string) => boolean = () => false,
): Promise<RiderWeekScan> {
  const agencies: AgencyWeek[] = [];
  const unreadable: UnreadableFeed[] = [];
  for (const { slug, buf } of [...entries].sort((x, y) => x.slug.localeCompare(y.slug))) {
    let rows: FeedRows;
    try {
      rows = await readFeedZip(buf);
    } catch (err) {
      unreadable.push({ slug, reason: `could not read the feed zip (${err instanceof Error ? err.message : String(err)})` });
      continue;
    }
    try {
      agencies.push(scanAgency(slug, rows,
        { side: base, anchorWeekWhenRoutesDrop: flagOf('base', slug) },
        { side: change, anchorWeekWhenRoutesDrop: flagOf('change', slug) },
        runDateYmd));
    } catch (err) {
      unreadable.push({ slug, reason: err instanceof Error ? err.message : String(err) });
    }
  }
  return { agencies, unreadable };
}

/** The scan as text: the dates each version reads for all seven days, per agency, then the trip differences and the feeds it could not read. */
export function renderReport(scan: RiderWeekScan, opts: { baseDir: string; changeDir: string; runDateYmd: string; baseAnchor: string; changeAnchor: string }): string {
  const changed = scan.agencies.filter(a => a.changed);
  const lines: string[] = [
    'Rider week scan: which week each version reads, per agency and day',
    `Base checkout: ${opts.baseDir}`,
    `Change checkout: ${opts.changeDir}`,
    `Run date: ${fmtDate(opts.runDateYmd)} (anchors: base ${fmtDate(opts.baseAnchor)}, change ${fmtDate(opts.changeAnchor)})`,
    `Feeds read: ${scan.agencies.length}; reading differs in ${changed.length}; could not be read: ${scan.unreadable.length}.`,
    '',
  ];
  for (const agency of scan.agencies) {
    lines.push(agency.slug);
    for (const { day, base, change } of agency.dates) {
      lines.push(`  ${day.padEnd(9)} ${fmtDate(base)}${base === change ? ` = ${fmtDate(change)}` : ` -> ${fmtDate(change)}`}`);
    }
    if (agency.tripDiffs.length) {
      lines.push('  Trips per route that differ:');
      for (const d of agency.tripDiffs) {
        const name = d.label !== d.routeId ? `${d.label} (${d.routeId})` : d.routeId;
        lines.push(`  ${name} ${d.day}: ${d.base} -> ${d.change}`);
      }
    } else {
      lines.push('  No trip differences.');
    }
    lines.push('');
  }
  if (scan.unreadable.length) {
    lines.push('Feeds that could not be read:');
    for (const { slug, reason } of scan.unreadable) lines.push(`  ${slug}: ${reason}`);
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

/** The agency's anchorWeekWhenRoutesDrop flag in one checkout's config; false when the agency has no config there. */
function configFlag(srcDir: string, slug: string): boolean {
  const path = join(srcDir, 'config', 'agencies', `${slug}.json`);
  if (!existsSync(path)) return false;
  return (JSON.parse(readFileSync(path, 'utf8')) as { anchorWeekWhenRoutesDrop?: boolean }).anchorWeekWhenRoutesDrop === true;
}

async function main(): Promise<void> {
  const arg = (name: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const baseDir = arg('base');
  const changeDir = arg('change');
  const feedsDir = arg('feeds');
  const runDate = arg('run-date');
  if (!baseDir || !changeDir || !feedsDir || !runDate) {
    throw new Error('Usage: npx tsx scripts/audit/compare-rider-weeks.ts --base=<checkout> --change=<checkout> --feeds=<dir> --run-date=<YYYY-MM-DD>');
  }
  const runDateYmd = normalizeRunDate(runDate);
  const base = await loadRiderWeekSide(resolve(baseDir));
  const change = await loadRiderWeekSide(resolve(changeDir));
  const dir = resolve(feedsDir);
  const entries: Array<{ slug: string; buf: Buffer }> = [];
  const unreadable: UnreadableFeed[] = [];
  const seen = new Set<string>();
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(dir, name);
    if (!/\.zip$/i.test(name) || statSync(path).isDirectory()) {
      unreadable.push({ slug: name.replace(/\.zip$/i, ''), reason: 'not a <slug>.zip feed file' });
      continue;
    }
    const slug = basename(name).replace(/\.zip$/i, '');
    if (seen.has(slug)) {
      unreadable.push({ slug, reason: `duplicate feed file (${name})` });
      continue;
    }
    seen.add(slug);
    entries.push({ slug, buf: readFileSync(path) });
  }
  const scan = await scanFeeds(entries, base, change, runDateYmd, (which, slug) => configFlag(resolve(which === 'base' ? baseDir : changeDir), slug));
  scan.unreadable.push(...unreadable);
  scan.unreadable.sort((x, y) => x.slug.localeCompare(y.slug));
  console.log(renderReport(scan, {
    baseDir: resolve(baseDir),
    changeDir: resolve(changeDir),
    runDateYmd,
    baseAnchor: base.serviceAnchor(runDateYmd),
    changeAnchor: change.serviceAnchor(runDateYmd),
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
