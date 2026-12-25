/**
 * The refresh unchanged check's view of the week the map reads (CIV-1011 stage 4, the manager
 * 2026-10-27): the service_ids each day of the picked week reads, plus the listing end. The pick
 * depends on the run date, so an unchanged zip is reprocessed when this moves (a new timetable starts,
 * a listing ends) and skipped otherwise, not reprocessed every week. Read from the zip's own calendar
 * files, the same inputs process-core gives pickRiderWeek before the agency's route filters.
 *
 * CIV-1066: it also carries a hash of trips.txt and stop_times.txt, so a feed whose times or trips
 * change under the same service_ids (and the same latest end date, with no feed_version: Miami-Dade's
 * replaced bus package) is processed, while a zip rebuilt byte-differently with the same files is
 * still skipped. Line endings are ignored.
 */
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { parseCsv } from './parseGtfs.js';
import { DAY_NAMES, MAP_WEEK, mapAnchor, pickRiderWeek, type RiderWeek, type ServiceWeek } from './serviceDays.js';
import { addDaysYmd, withoutWeekendEvents } from './serviceDates.js';
import { mondayOf } from './ordinaryService.js';
import { WEEKDAYS } from '../shared/rules/days.js';
import type { GtfsCalendar, GtfsCalendarDate } from '../types/gtfs.js';

export async function serviceWeekKey(buf: Buffer, anchor: string = mapAnchor(), opts: { region?: string | null; skipWeekendEvents?: boolean } = {}): Promise<string | null> {
  return (await serviceWeekRead(buf, anchor, opts))?.key ?? null;
}

/**
 * CIV-6050: the services each day of the read week runs, as the key holds them. A public holiday left out of the weekday reads
 * as the other weekdays where those are all alike, since nothing in the figures changes then: without this every agency's key
 * would move on every holiday week, and the weekly refresh would process all of them at once, past its time limit.
 */
export function weekServicesText(week: Pick<ServiceWeek, 'dates' | 'services'>): string {
  const read = WEEKDAYS.filter(day => week.dates[day] != null).map(day => week.services[day].join(','));
  const alike = read.length > 0 && read.every(text => text === read[0]) ? read[0] : null;
  return DAY_NAMES.map(day => `${day}:${week.dates[day] == null && alike != null && WEEKDAYS.includes(day) ? alike : week.services[day].join(',')}`).join('|');
}

interface WeekReadOptions { region?: string | null; skipWeekendEvents?: boolean }

/** A zip's calendar and trips, read once, and the map's week at any anchor. */
async function weekReader(buf: Buffer, opts: WeekReadOptions) {
  const zip = await JSZip.loadAsync(buf);
  const file = (name: string) => zip.file(name) ?? zip.file(Object.keys(zip.files).find(f => f.endsWith(`/${name}`)) ?? '');
  const rows = async <T>(name: string): Promise<T[]> => {
    const entry = file(name);
    return entry ? parseCsv<T>(await entry.async('text')) : [];
  };
  const trips = await rows<{ service_id: string; route_id: string }>('trips.txt');
  const feedDates = { calendar: await rows<GtfsCalendar>('calendar.txt'), calendarDates: await rows<GtfsCalendarDate>('calendar_dates.txt') };
  const read = {
    ...(MAP_WEEK === 'running' && opts.skipWeekendEvents ? withoutWeekendEvents(feedDates.calendar, feedDates.calendarDates, trips) : feedDates),
    trips,
    routes: await rows<{ route_id: string; route_short_name?: string; route_long_name?: string }>('routes.txt'),
    runningWeek: MAP_WEEK === 'running',
    region: opts.region,
  };
  return { file, weekAt: (anchor: string) => pickRiderWeek({ ...read, anchor }) };
}

/** The week key (above), with why the week is no ordinary one (RiderWeek.unusual), read in the same pass. Null when the zip can't be read. */
export async function serviceWeekRead(buf: Buffer, anchor: string = mapAnchor(), opts: WeekReadOptions = {}): Promise<{ key: string; unusual: RiderWeek['unusual'] } | null> {
  try {
    const { file, weekAt } = await weekReader(buf, opts);
    const week = weekAt(anchor);
    const text = `${weekServicesText(week.week)}|end:${week.listingEnd?.date ?? ''}`;
    const hash = createHash('sha1').update(text);
    for (const name of ['trips.txt', 'stop_times.txt']) {
      const entry = file(name);
      hash.update(`|${name}:`);
      if (entry) hash.update(withoutCarriageReturns(await entry.async('nodebuffer')));
    }
    return { key: hash.digest('hex').slice(0, 16), unusual: week.unusual };
  } catch {
    return null;
  }
}

/** The file's bytes with every carriage return removed, so CRLF and LF copies hash the same. */
function withoutCarriageReturns(buf: Buffer): Buffer {
  if (!buf.includes(13)) return buf;
  const out = Buffer.allocUnsafe(buf.length);
  let n = 0;
  for (const b of buf) if (b !== 13) out[n++] = b;
  return out.subarray(0, n);
}

/** How far back from a file's end its last ordinary week is looked for. */
const ORDINARY_WEEKS_BACK = 8;

/**
 * CIV-6242: the Monday of an ended file's last ordinary week: no public holiday, no break, trips on a weekday. The usual week's
 * vote can't find it: it looks one week back, so a break that fills the file's last two weeks reads as the usual service there
 * (StarMetro: 366 weekday trips, usually 644). Null when the file has none.
 */
export async function lastOrdinaryWeek(buf: Buffer, end: string, opts: WeekReadOptions = {}): Promise<string | null> {
  const { weekAt } = await weekReader(buf, opts);
  for (let i = 0, monday = mondayOf(end); i <= ORDINARY_WEEKS_BACK; i++, monday = addDaysYmd(monday, -7)) {
    const { week, unusual } = weekAt(monday);
    if (week.weekStart === monday && !unusual && WEEKDAYS.some(day => week.services[day].length > 0)) return monday;
  }
  return null;
}
