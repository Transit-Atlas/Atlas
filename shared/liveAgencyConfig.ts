/**
 * Per-agency settings for the local Live analysis (scripts/live/live-fetch-archive.ts, scripts/live/live-segment-delay.ts),
 * so the same run works for any archived agency (CIV-1683). Pure: the timezone is passed in from
 * config/agencies/<slug>.json by the caller (scripts/live/live-agency-config.ts loads it).
 *
 * Everything TTC-specific (streetcar carhouses, the Dufferin Gate loop, "Eastbound"-style direction labels) lives in
 * the TTC entry here, not in the scripts. Other agencies get none of it.
 */
import { DEFAULT_LIVE_ARCHIVE_BUCKET, LIVE_ARCHIVE_BUCKET_BY_SLUG } from './rules/live.js';
import { SERVICE_DAY_END_HOUR } from './serviceDay.js';

/** The default archive bucket: shared/rules/live.ts. */
export { DEFAULT_LIVE_ARCHIVE_BUCKET };

/**
 * GTFS service days run past midnight; a position before this local hour belongs to the previous service date. CIV-5478: Live's
 * day ends at 6 AM, the service day every "now" tool counts (shared/serviceDay.ts), so Late and Overnight stay on their own day.
 */
export const DEFAULT_SERVICE_DAY_END_HOUR = SERVICE_DAY_END_HOUR;

export type LatLon = [number, number];

export interface LiveAgencyExtras {
  /** Places vehicles enter and leave service (TTC streetcar carhouses): standing still nearby is not counted. */
  carhouses?: LatLon[];
  /** Other places where off-shape positions are loop or yard geometry, not diversions (TTC Dufferin Gate loop). */
  notDiversions?: LatLon[];
  /** How a direction is named: TTC headsigns start with the direction word ("East - 504A King ..."). */
  directionLabels?: 'headsignFirstWordBound' | 'mostCommonHeadsign';
  /** Local hour that ends a service date: only ever later than DEFAULT_SERVICE_DAY_END_HOUR (CIV-5478), never earlier. */
  serviceDayEndHour?: number;
  /** The agency's name in method notes ("the TTC feed has no delay values"). */
  shortName?: string;
  /**
   * #1801: trip ids the live feed makes up for runs with no scheduled trip, which no timetable can hold (the MBTA's
   * "ADDED-…" Green Line and Mattapan runs, "…-OL", "…-OL1" extras, "NONREV-…" non-revenue trips). They are left out of the timetable match.
   */
  unscheduledTripId?: RegExp;
}

/** Only agencies that need something non-default are listed. */
export const LIVE_AGENCY_EXTRAS: Readonly<Record<string, LiveAgencyExtras>> = {
  ttc: {
    carhouses: [
      [43.6400, -79.4477], // Roncesvalles
      [43.6655, -79.3205], // Russell
      [43.6620, -79.3300], // Leslie Barns
    ],
    notDiversions: [[43.6337, -79.4246]], // Dufferin Gate loop
    directionLabels: 'headsignFirstWordBound',
    shortName: 'TTC',
  },
  kingston: { shortName: 'Kingston Transit' },
  mbta: { unscheduledTripId: /^(?:ADDED|NONREV)-|-OL\d*$/ },
};

export interface LiveAgencyConfig {
  slug: string;
  timeZone: string;
  serviceDayEndHour: number;
  bucket: string;
  /** Archive key prefix for one UTC day: positions/<slug>/<day>/. */
  positionsPrefix: (day: string) => string;
  carhouses: LatLon[];
  notDiversions: LatLon[];
  directionLabels: 'headsignFirstWordBound' | 'mostCommonHeadsign';
  shortName: string;
  unscheduledTripId: RegExp | null;
  /** CIV-4235: a trip counts as run only when its vehicle passed a timed stop (config/agencies/<slug>.json liveDeliveredNeedsTimedStop; TTC only). */
  deliveredNeedsTimedStop: boolean;
  /**
   * #2279, #2280: the agency's excludeTripHeadsigns (config/agencies/<slug>.json), trimmed and lower-cased: trips with one of
   * these headsigns (Kingston's "Not In Service" deadheads) are left out of Live's timetable, as the map's processing leaves them out.
   */
  excludedHeadsigns: ReadonlySet<string>;
  /** CIV-5258: the Live timetable gives the map's stop IDs as stop_code (TTC's surface GTFS; config liveTimetableStopCodes). */
  timetableStopCodes: boolean;
  /**
   * CIV-6311: the first service date (YYYY-MM-DD) whose recordings count (config liveRecordedFrom), or null for all: what was
   * recorded before it came from a broken feed (GRT's frozen one), and is left out as if never recorded.
   */
  recordedFrom: string | null;
  /** CIV-6311: how many more timetables the agency publishes beside its main one (config supplementalFeedUrls). */
  secondTimetables: number;
}

/** The settings read from config/agencies/<slug>.json besides the timezone. */
export interface LiveAgencyJsonSettings { liveDeliveredNeedsTimedStop?: boolean; excludeTripHeadsigns?: readonly string[]; liveTimetableStopCodes?: boolean; liveRecordedFrom?: string; supplementalFeedUrls?: readonly string[] }

/** A date that isn't one would quietly keep or drop every day, so it fails loudly. */
function recordedFromOf(slug: string, date: string | undefined): string | null {
  if (date == null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new Error(`live agency ${slug}: liveRecordedFrom must be a date (YYYY-MM-DD), not ${JSON.stringify(date)}`);
  return date;
}

export function liveAgencyConfig(slug: string, timeZone: string | undefined, settings: LiveAgencyJsonSettings = {}): LiveAgencyConfig {
  if (!timeZone) throw new Error(`live agency ${slug}: no timezone (set "timezone" in config/agencies/${slug}.json)`);
  // Throws on an unknown zone, so a typo fails loudly instead of silently using UTC.
  new Intl.DateTimeFormat('en-CA', { timeZone });
  const x = LIVE_AGENCY_EXTRAS[slug] ?? {};
  const carhouses = x.carhouses ?? [];
  return {
    slug,
    timeZone,
    // CIV-5478: an agency's own end only moves the day's end later, never earlier.
    serviceDayEndHour: Math.max(x.serviceDayEndHour ?? DEFAULT_SERVICE_DAY_END_HOUR, DEFAULT_SERVICE_DAY_END_HOUR),
    bucket: LIVE_ARCHIVE_BUCKET_BY_SLUG[slug] ?? DEFAULT_LIVE_ARCHIVE_BUCKET,
    positionsPrefix: (day: string) => `positions/${slug}/${day}/`,
    carhouses,
    notDiversions: [...carhouses, ...(x.notDiversions ?? [])],
    directionLabels: x.directionLabels ?? 'mostCommonHeadsign',
    shortName: x.shortName ?? slug,
    unscheduledTripId: x.unscheduledTripId ?? null,
    deliveredNeedsTimedStop: settings.liveDeliveredNeedsTimedStop === true,
    excludedHeadsigns: new Set((settings.excludeTripHeadsigns ?? []).map(h => h.trim().toLowerCase())),
    timetableStopCodes: settings.liveTimetableStopCodes === true,
    recordedFrom: recordedFromOf(slug, settings.liveRecordedFrom),
    secondTimetables: settings.supplementalFeedUrls?.length ?? 0,
  };
}

const dateFmts = new Map<string | undefined, Intl.DateTimeFormat>();
const hourFmts = new Map<string | undefined, Intl.DateTimeFormat>();
function fmt(cache: Map<string | undefined, Intl.DateTimeFormat>, timeZone: string | undefined, opts: Intl.DateTimeFormatOptions, locale = 'en-CA'): Intl.DateTimeFormat {
  let f = cache.get(timeZone);
  if (!f) { f = new Intl.DateTimeFormat(locale, { timeZone, ...opts }); cache.set(timeZone, f); }
  return f;
}

/** Local calendar date (YYYY-MM-DD) at an instant (ms). */
export function localDate(ms: number, timeZone: string | undefined): string {
  return fmt(dateFmts, timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
}

/** Local hour (0-23) at an instant (ms). With no zone, the runtime's own clock. */
export function localHour(ms: number, timeZone: string | undefined): number {
  return Number(fmt(hourFmts, timeZone, { hour: 'numeric', hourCycle: 'h23' }).format(ms));
}

const minuteFmts = new Map<string | undefined, Intl.DateTimeFormat>();
/** Local minute of the hour (0-59) at an instant (ms). With no zone, the runtime's own clock. */
export function localMinute(ms: number, timeZone: string | undefined): number {
  return Number(fmt(minuteFmts, timeZone, { minute: 'numeric' }).format(ms));
}

const secondFmts = new Map<string | undefined, Intl.DateTimeFormat>();
/** Local second of the minute (0-59) at an instant (ms). With no zone, the runtime's own clock. */
export function localSecond(ms: number, timeZone: string | undefined): number {
  return Number(fmt(secondFmts, timeZone, { second: 'numeric' }).format(ms));
}

const offsetFmts = new Map<string | undefined, Intl.DateTimeFormat>();
/** CIV-6162: the zone's UTC offset at an instant (ms), as Intl names it ("GMT-05:00", "GMT" at zero). */
export function localOffsetName(ms: number, timeZone: string | undefined): string {
  return fmt(offsetFmts, timeZone, { timeZoneName: 'longOffset' }, 'en-US').formatToParts(ms).find(p => p.type === 'timeZoneName')?.value ?? '';
}

/** Local day of the week (0 Sunday to 6 Saturday, as Date.getDay() numbers it) at an instant (ms). With no zone, the runtime's own clock. */
export function localDow(ms: number, timeZone: string | undefined): number {
  return new Date(`${localDate(ms, timeZone)}T12:00:00Z`).getUTCDay();
}

/**
 * CIV-5478: the service date a local date and hour belong to. Before the day's end (6 AM, shared/serviceDay.ts) is the previous
 * date's service, so 4:30 AM Sunday is Saturday's Overnight.
 */
export function serviceDateAtLocal(date: string, hour: number, endHour: number = DEFAULT_SERVICE_DAY_END_HOUR): string {
  return hour < endHour ? new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10) : date;
}

/** Epoch seconds when `hour`:00 local time starts on `day`: the end of the previous service date. */
export function localServiceStart(day: string, timeZone: string, hour: number): number {
  // Offsets are between -14 h and +14 h in whole quarter hours: scan forward, and the first quarter-hour instant that
  // reads `hour` on `day` is when that hour starts.
  const base = Date.parse(`${day}T00:00:00Z`) + hour * 3600_000;
  for (let q = -14 * 4; q <= 14 * 4; q++) {
    const t = base + q * 900_000;
    if (localDate(t, timeZone) === day && localHour(t, timeZone) === hour) return t / 1000;
  }
  throw new Error(`no ${hour}:00 in ${timeZone} on ${day}`);
}
