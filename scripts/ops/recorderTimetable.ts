/**
 * CIV-7544: when a recorder feed's own timetable has trips running, so a day with no buses (Kingston, December 25) isn't
 * reported as a silent feed. Read only for a feed that already looks silent. Reads the agency's archived timetables from R2
 * (read-only); anything it can't read, or can't trust, throws, and the caller keeps the alert.
 */
import { mkdtempSync, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { supplementalArchiveStem } from '../../pipeline/agencyFeeds.ts';
import { STREAM_PARSE_MIN_BYTES } from '../../pipeline/parseGtfs.ts';
import { localDate, localServiceStart, type LiveAgencyConfig } from '../../shared/liveAgencyConfig.ts';
import { gtfsTimeToSec } from '../../shared/liveVehicleDelay.ts';
import { daysAfter } from '../../shared/routeMetrics.ts';
import { readCsv } from '../live/live-agency-summary.ts';
import { feedForDate, readFeedCoverage, servicesOn } from '../live/live-gtfs-feeds.ts';
import { unzipTxt } from '../live/live-gtfs-for-date.ts';
import { agencyFeedsForWindow, type ArchivedZip } from '../live/live-gtfs-for-window.ts';

/** A stretch of time, in epoch seconds, when at least one trip runs (or, for a date no timetable covers, may run). */
export type Span = readonly [from: number, to: number];

/** Trips run this far each side of a span without it meaning the timetable is wrong: a late bus, or one on its way out. */
const NEAR_SEC = 3600;
/** How many of the agency's newest archived timetables are read to find the ones for the dates. */
const MAX_ZIPS = 4;
const DAY_SEC = 24 * 3600;

const read = (dir: string, name: string) => (existsSync(join(dir, name)) ? readCsv(readFileSync(join(dir, name), 'utf8')) : []);

/** One unpacked timetable's spans on the dates given, from the trips on the routes the recorder keeps. */
export function timetableSpans(dir: string, dates: readonly string[], timeZone: string, routeFilterSource: string): Span[] {
  // A trip run every so many minutes has only its first run in stop_times.txt.
  if (read(dir, 'frequencies.txt').length) throw new Error('the timetable gives trips by frequency');
  if (statSync(join(dir, 'stop_times.txt')).size > STREAM_PARSE_MIN_BYTES) throw new Error('the timetable is too big to read here');
  const routes = new RegExp(routeFilterSource);
  const trips = read(dir, 'trips.txt').filter(t => routes.test(t.route_id ?? ''));
  if (!trips.length) throw new Error('the timetable has none of the recorded routes');
  const calendar = read(dir, 'calendar.txt'), calendarDates = read(dir, 'calendar_dates.txt');
  const services = dates.map(date => ({ date, on: servicesOn(calendar, calendarDates, date) }));
  const wanted = new Set(trips.filter(t => services.some(s => s.on.has(t.service_id))).map(t => t.trip_id));
  const times = new Map<string, [number, number]>();
  for (const row of wanted.size ? read(dir, 'stop_times.txt') : []) {
    if (!wanted.has(row.trip_id)) continue;
    for (const text of [row.arrival_time, row.departure_time]) {
      const sec = text ? gtfsTimeToSec(text) : NaN;
      if (!Number.isFinite(sec)) continue;
      const seen = times.get(row.trip_id);
      times.set(row.trip_id, seen ? [Math.min(seen[0], sec), Math.max(seen[1], sec)] : [sec, sec]);
    }
  }
  if ([...wanted].some(id => !times.has(id))) throw new Error('the timetable has a trip with no times');
  return services.flatMap(({ date, on }) => {
    const midnight = localServiceStart(date, timeZone, 0);
    return trips.filter(t => on.has(t.service_id)).map((t): Span => { const [a, b] = times.get(t.trip_id)!; return [midnight + a, midnight + b]; });
  });
}

/** The archive as this file reads it, so a test can hand it timetables from a folder. */
export interface TimetableArchive { list(prefix: string): Promise<readonly ArchivedZip[]>; get(key: string): Promise<Buffer | null> }

/**
 * When the timetable has trips running from `fromSec` to `nowSec`. The agency's main timetable and each second one (GRT's
 * light rail) are read; a date that one of them doesn't cover counts as running all day, so it can never quiet an alert.
 */
export async function scheduledSpans(config: LiveAgencyConfig, routeFilterSource: string, fromSec: number, nowSec: number, archive: TimetableArchive): Promise<Span[]> {
  const dates: string[] = [];
  // The day before too: its last trips run past midnight.
  for (let d = daysAfter(localDate(fromSec * 1000, config.timeZone), -1); d <= localDate(nowSec * 1000, config.timeZone); d = daysAfter(d, 1)) dates.push(d);
  const stems = [config.slug, ...Array.from({ length: config.secondTimetables }, (_, i) => supplementalArchiveStem(config.slug, i))];
  const spans: Span[] = [];
  const root = mkdtempSync(join(tmpdir(), 'recorder-timetable-'));
  try {
    for (const stem of stems) {
      let n = 0;
      const load = async (key: string) => {
        const body = await archive.get(key);
        if (!body) throw new Error('an archived timetable is gone');
        const dir = join(root, `${stem}-${n++}`);
        await unzipTxt(body, dir);
        return readFeedCoverage(dir, p => readCsv(readFileSync(p, 'utf8')));
      };
      const { feeds } = await agencyFeedsForWindow(await archive.list(`gtfs/archive/${stem}/`), dates, load, feed => rmSync(feed.dir, { recursive: true, force: true }), MAX_ZIPS);
      for (const feed of feeds) {
        const own = dates.filter(d => feedForDate(feeds, d) === feed);
        if (own.length) spans.push(...timetableSpans(feed.dir, own, config.timeZone, routeFilterSource));
      }
      for (const d of dates) if (!feedForDate(feeds, d)) { const start = localServiceStart(d, config.timeZone, 0); spans.push([start, start + DAY_SEC]); }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  return spans;
}

/** Whether any trip runs at `sec`, give or take `slack` seconds. */
export const runsAt = (spans: readonly Span[], sec: number, slack = 0): boolean => spans.some(([from, to]) => sec >= from - slack && sec <= to + slack);

/** The timetable fits the feed: it had trips running about when the feed last recorded a vehicle (null: nothing to compare, so not known to fit). */
export const fitsLastVehicle = (spans: readonly Span[], newestSec: number | null): boolean => newestSec != null && runsAt(spans, newestSec, NEAR_SEC);
