/**
 * Choosing which archived GTFS zip to reprocess an agency from, and the
 * fail-closed checks around that choice.
 *
 * Archive keys look like `<expiry>-<hash>.zip`, `<expiry>.zip`,
 * `unknown-<date>-<hash>.zip` or a legacy upstream name (`AUG17_3_1.zip`,
 * `en.zip`). Alphabetical order of those names is not recency, so it is never
 * used. Every function here is pure so the rules can be tested without R2.
 */
import JSZip from 'jszip';
import { parseCsv } from './parseGtfs.js';
import { calendarWithTrips, latestAdvertisedServiceDate, effectiveFeedStart, calendarBlanketYearEnd } from './feedFreshness.js';
import { isYmd } from '../shared/feedAvailability.js';
import { addYearsYmd, PLACEHOLDER_EXPIRY_YEARS } from './refreshMeta.js';
import { COUNTRY_LAUNCH_FLAG, isCountryLaunchBlocked, resolveAgencyCountry, type AgencyCountrySource } from './countryLaunchGate.js';
import { agencyShowsPublicly, type ShowsEntry } from '../shared/agencyShows.js';

export interface ArchiveObject {
  key: string;
  lastModified: Date | null;
  size?: number | null;
}

export type ArchiveSelection =
  | { ok: true; key: string; reason: string }
  | { ok: false; noArchive: boolean; reason: string };

/** Share of live stops, lines or departures a reprocess may lose before it is refused. */
export const MAX_DROP_FRACTION = 0.2;

/** The leading YYYYMMDD service date in an archive key, or null (`unknown-…` and legacy names have none). */
export function archiveKeyServiceDate(key: string): string | null {
  const stem = key.split('/').pop() ?? key;
  const match = /^(\d{8})(?:[-.]|$)/.exec(stem);
  return match ? match[1] : null;
}

/** An archive key's file name without `.zip`, the form `lastRawArchiveKey` records. */
function archiveStem(key: string): string {
  return (key.split('/').pop() ?? key).replace(/\.zip$/, '');
}

/**
 * The live expiry a rebuild's source zip must not fall before (feedDateRefusal), or null when the zip is
 * the exact file the last refresh processed (`lastRawArchiveKey`). That file cannot be older than itself:
 * its end date only differs when the expiry rule changed after it was recorded (CIV-3091: Kingston,
 * recorded 20271115 before #1768 dropped services with no trips, now 20270103; MNR 20270523 vs 20270522).
 * The ended-before-today check still applies to it.
 */
export function liveExpiryToCompare(sourceKey: string | null | undefined, agency: { lastFeedExpiry?: string | null; lastRawArchiveKey?: string | null }): string | null {
  if (sourceKey && agency.lastRawArchiveKey && archiveStem(sourceKey) === agency.lastRawArchiveKey) return null;
  return agency.lastFeedExpiry ?? null;
}

function refuse(reason: string): ArchiveSelection {
  return { ok: false, noArchive: false, reason: `cannot tell which archived zip is newest: ${reason}` };
}

/** The single most recently uploaded zip, or null when timestamps are missing or tied. */
function newestUpload(zips: ArchiveObject[]): ArchiveObject | null {
  if (zips.some(obj => !obj.lastModified)) return null;
  const byTime = [...zips].sort((a, b) => b.lastModified!.getTime() - a.lastModified!.getTime());
  const [top, second] = byTime;
  if (second && second.lastModified!.getTime() === top.lastModified!.getTime()) return null;
  return top;
}

/**
 * Pick the archived zip to reprocess an agency from.
 *
 * 1. The most recent upload (R2 LastModified) wins, unless another zip in the
 *    archive carries a later service date in its key. That happens when old
 *    feeds are backfilled or bulk-migrated after the current one was archived
 *    (norta, halifax, path), so upload time stops meaning recency. #1767: the
 *    most recent upload still wins when it is the zip the last refresh processed
 *    (`lastRawArchiveKey`): a later key date then belongs to an older file. A key's
 *    date is the feed's stated end, which can fall before its calendar's (TTC
 *    S1000544: feed_info 20261219, calendar 20261221), so the older file whose key
 *    carried the live record's expiry won and the rebuild brought back its stop names.
 * 2. In that case, or when upload times are missing or tied, take the zip whose
 *    service date is the expiry of the feed the live data was built from
 *    (`lastFeedExpiry`), whatever later date another zip carries: a zip with a
 *    placeholder service date years out (st-george's old feed, 20310130, #1355)
 *    never outranks the live feed. Hash variants sharing that date are ordered
 *    by upload time.
 * 3. Anything else is refused rather than guessed. Alphabetical order is never used.
 */
export function selectArchiveForAgency(
  objects: ArchiveObject[],
  agency: { lastFeedExpiry?: string | null; lastRawArchiveKey?: string | null },
  /** #1355: a live feed that has already ended is not matched; the second look finds the current zip (grt). */
  todayYmd?: string,
): ArchiveSelection {
  const zips = objects.filter(obj => obj.key.endsWith('.zip'));
  if (zips.length === 0) return { ok: false, noArchive: true, reason: 'no archived GTFS zip' };
  if (zips.length === 1) return { ok: true, key: zips[0].key, reason: 'only archived zip' };

  const dates = zips.map(obj => archiveKeyServiceDate(obj.key)).filter((date): date is string => date !== null);
  const maxDate = dates.length ? dates.sort().at(-1)! : null;

  const newest = newestUpload(zips);
  if (newest) {
    const newestDate = archiveKeyServiceDate(newest.key);
    if (newestDate === null || maxDate === null || newestDate >= maxDate) {
      return { ok: true, key: newest.key, reason: `newest upload (${newest.lastModified!.toISOString()})` };
    }
    if (agency.lastRawArchiveKey && archiveStem(newest.key) === agency.lastRawArchiveKey) {
      return { ok: true, key: newest.key, reason: `newest upload (${newest.lastModified!.toISOString()}), the zip the last refresh processed; the later ${maxDate} is an older file (#1767)` };
    }
  }

  const why = newest
    ? `newest upload ${newest.key} has an older service date than another archived zip (${maxDate})`
    : 'upload times are missing or tied';
  if (!maxDate) return refuse(`${why}, and no zip carries a service date`);
  const liveExpiry = agency.lastFeedExpiry ?? null;
  const liveCurrent = liveExpiry != null && (todayYmd == null || liveExpiry >= todayYmd);
  const candidates = liveCurrent ? zips.filter(obj => archiveKeyServiceDate(obj.key) === liveExpiry) : [];
  if (candidates.length === 0) {
    return refuse(`${why}, and no archived zip carries the live feed's ${liveExpiry ?? 'unknown'} expiry (latest service date ${maxDate})`);
  }
  const pick = candidates.length === 1 ? candidates[0] : newestUpload(candidates);
  if (!pick) return refuse(`${why}, and ${candidates.length} zips share the live feed's service date ${liveExpiry} with no upload order`);
  const later = liveExpiry === maxDate ? '' : `; the later ${maxDate} is not the live feed (#1355)`;
  return { ok: true, key: pick.key, reason: `service date ${liveExpiry}, matching the live feed (${why}${later})` };
}

/**
 * #1423: the archive stem (`<label>-<hash>`, no `.zip`) of the zip an agency's live data most likely came
 * from, for refresh's unchanged check on records without lastRawArchiveKey. Same pick as reprocess
 * (selectArchiveForAgency); null when the archive is empty or the pick is ambiguous.
 */
export function newestArchivedZipStem(objects: ArchiveObject[], agency: { lastFeedExpiry?: string | null }, todayYmd?: string): string | null {
  const selection = selectArchiveForAgency(objects, agency, todayYmd);
  if (!selection.ok) return null;
  return (selection.key.split('/').pop() ?? selection.key).replace(/\.zip$/, '');
}

/** An archived zip with the service dates read from inside it (`peekFeedDates`). */
export interface PeekedArchive {
  obj: ArchiveObject;
  dates: FeedDates;
}

/**
 * Second look after `selectArchiveForAgency` refuses (#859). Key dates and upload order can both
 * mislead: an expired feed re-uploaded after the current one (grt), or legacy `YYYYMMDD.zip` keys
 * whose date is not the service end (cascades-east). Here only the dates inside each zip count:
 * among the zips still in service today, the one running latest wins. Zips tied on that date must
 * be the same feed (same start, end and feed_version); then the newest upload is taken. No zip in
 * service, or a tie between different feeds, stays refused. #1355: a zip in service whose own end date
 * is the live feed's expiry is the live feed, and is taken before any zip running later by its own
 * dates (st-george's old feed carried a 2031 placeholder and won over the city feed ending 20271231).
 */
export function selectByFeedDates(peeked: PeekedArchive[], todayYmd: string, priorReason: string, liveFeedExpiry?: string | null): ArchiveSelection {
  const current = peeked.filter(p => !!p.dates.feedExpiry && p.dates.feedExpiry >= todayYmd);
  if (current.length === 0) return refuse(`${priorReason}, and no archived zip is in service by its own dates`);
  const live = liveFeedExpiry ? current.filter(p => p.dates.feedExpiry === liveFeedExpiry) : [];
  const latest = live.length ? liveFeedExpiry! : current.map(p => p.dates.feedExpiry!).sort().at(-1)!;
  const top = current.filter(p => p.dates.feedExpiry === latest);
  const feedId = (d: FeedDates) => `${d.feedStart}|${d.feedExpiry}|${d.feedVersion}`;
  if (new Set(top.map(p => feedId(p.dates))).size > 1) {
    return refuse(`${priorReason}, and ${top.length} different feeds run to ${latest}`);
  }
  const pick = top.length === 1 ? top[0].obj : newestUpload(top.map(p => p.obj)) ?? top[0].obj;
  const same = top.length > 1 ? `; ${top.length} archived copies of the same feed` : '';
  const how = live.length ? `in service to ${latest} by its own dates, the live feed's expiry (#1355)` : `in service to ${latest} by its own dates`;
  return { ok: true, key: pick.key, reason: `${how}${same} (${priorReason})` };
}


export interface FeedDates {
  feedStart: string | null;
  /** Latest service date across feed_info, calendar.txt and calendar_dates.txt; uncapped. */
  feedExpiry: string | null;
  feedVersion: string | null;
  /** feed_info.txt feed_start_date alone; with feedStart it gives feedPeriodStart (#1359). */
  feedInfoStart?: string | null;
  /** feed_info.txt feed_end_date alone, for recordedFeedExpiry (#875). */
  feedInfoEnd: string | null;
  /** Latest service date from calendar.txt and added calendar_dates alone, for recordedFeedExpiry (#1039). */
  calendarOnlyEnd?: string | null;
  /** CIV-3979: feed_info.txt feed_contact_email (or feed_contact_url), who a held feed's email goes to. */
  feedContact?: string | null;
  /** CIV-5548: the calendar runs to a blanket year end (calendarBlanketYearEnd), for isRollingFeedEnd. */
  blanketYearEnd?: boolean;
}


/**
 * #1253: the zip's own date, the newest modification date of its .txt files (YYYYMMDD; zip times carry no
 * time zone, so the stored wall-clock date is read as is). Dates before 2000 or after `todayYmd` are
 * ignored. Null when none is usable. The listing-end safeguard reads it when Atlas never recorded when it
 * first obtained the file: Miami's April file, skipped as unchanged until September, is dated 20260421.
 */
export async function zipFileDate(buf: Buffer, todayYmd: string): Promise<string | null> {
  try {
    const zip = await JSZip.loadAsync(buf);
    const dates = Object.values(zip.files)
      .filter(entry => !entry.dir && entry.name.toLowerCase().endsWith('.txt'))
      .map(entry => entry.date.toISOString().slice(0, 10).replace(/-/g, ''))
      .filter(date => date >= '20000101' && date <= todayYmd)
      .sort();
    return dates.at(-1) ?? null;
  } catch {
    return null;
  }
}

/** The calendar tables of a GTFS zip, with an agency's excluded routes' trips and services left out (#1140). */
export interface FeedTables {
  feedInfo: Record<string, string>;
  calendar: Array<Record<string, string>>;
  calendarDates: Array<Record<string, string>>;
  trips: Array<Record<string, string>>;
}

/** Read feed_info, calendar, calendar_dates and trips from a GTFS zip (CIV-5219: shared by peekFeedDates and schedulePeriod). */
export async function readFeedTables(buf: Buffer, excludeRouteShortNames?: readonly string[]): Promise<FeedTables> {
  const zip = await JSZip.loadAsync(buf);
  const findEntry = (name: string) => zip.file(name) ?? zip.file(
    Object.keys(zip.files).find(f => f.endsWith(`/${name}`) && !zip.files[f].dir) ?? '',
  );
  const readRows = async (name: string): Promise<Array<Record<string, string>>> => {
    const entry = findEntry(name);
    if (!entry) return [];
    return parseCsv<Record<string, string>>(await entry.async('text'));
  };
  const feedInfo = (await readRows('feed_info.txt'))[0] ?? {};
  let calendar = await readRows('calendar.txt');
  let calendarDates = await readRows('calendar_dates.txt');
  let trips = await readRows('trips.txt');
  if (excludeRouteShortNames?.length) {
    const excluded = new Set(excludeRouteShortNames);
    const excludedRouteIds = new Set((await readRows('routes.txt')).filter(r => excluded.has(r.route_short_name ?? '')).map(r => r.route_id));
    if (excludedRouteIds.size > 0) {
      const keptServices = new Set(trips.filter(t => !excludedRouteIds.has(t.route_id)).map(t => t.service_id));
      calendar = calendar.filter(row => keptServices.has(row.service_id));
      calendarDates = calendarDates.filter(row => keptServices.has(row.service_id));
      trips = trips.filter(t => !excludedRouteIds.has(t.route_id));
    }
  }
  return { feedInfo, calendar, calendarDates, trips };
}

/**
 * Read the first and latest advertised service dates and feed_version from a GTFS zip.
 *
 * With `excludeRouteShortNames` (the agency's config), the calendar dates count only services
 * that a kept route's trips use, as the processed output does (#1140, CIV-829): an excluded route
 * running past the rest kept Snowmass "current" to Dec 29 while its kept route ended Nov 25.
 * feed_info's end date is feed-wide and stays as published.
 */
export async function peekFeedDates(buf: Buffer, excludeRouteShortNames?: readonly string[]): Promise<FeedDates> {
  try {
    const tables = await readFeedTables(buf, excludeRouteShortNames);
    const { feedInfo, trips } = tables;
    let { calendar, calendarDates } = tables;
    // #1768: only services some trip runs on set the archive's dates, as processing records them.
    ({ calendar, calendarDates } = calendarWithTrips(calendar, calendarDates, trips.map(t => t.service_id)));
    const calendarOnlyEnd = latestAdvertisedServiceDate({
      calendarEnds: calendar.map(row => row.end_date),
      calendarDates,
    });
    return {
      feedStart: effectiveFeedStart({
        feedInfoStart: feedInfo.feed_start_date,
        calendarStarts: calendar.map(row => row.start_date),
        calendarDates,
      }),
      feedExpiry: latestAdvertisedServiceDate({
        feedInfoEnd: feedInfo.feed_end_date,
        calendarEnds: calendar.map(row => row.end_date),
        calendarDates,
      }),
      feedVersion: feedInfo.feed_version || null,
      feedInfoStart: isYmd(feedInfo.feed_start_date) ? feedInfo.feed_start_date : null,
      feedInfoEnd: feedInfo.feed_end_date || null,
      calendarOnlyEnd,
      ...(calendarBlanketYearEnd(calendar, calendarOnlyEnd) ? { blanketYearEnd: true } : {}),
      feedContact: feedInfo.feed_contact_email?.trim() || feedInfo.feed_contact_url?.trim() || null,
    };
  } catch {
    return { feedStart: null, feedExpiry: null, feedVersion: null, feedInfoEnd: null };
  }
}

/**
 * A one-off approval to rebuild an agency from its last official feed after that feed has ended
 * (`expiredFeedPin` in config/agencies/<slug>.json), so the map shows its last real timetable with
 * the expired notice instead of an older file (Rockford, #1036: Ryan 2026-10-27). It holds only for
 * the exact feed_version and expiry approved: once the agency publishes another feed, the pin no
 * longer matches and the normal rules apply.
 */
export interface ExpiredFeedPin {
  feedVersion: string;
  feedExpiry: string;
}

/** Whether a source zip is the exact feed an expiredFeedPin approves. */
export function matchesExpiredFeedPin(pin: ExpiredFeedPin | null | undefined, feed: { feedVersion: string | null; feedExpiry: string | null }): boolean {
  return !!pin && feed.feedVersion === pin.feedVersion && feed.feedExpiry === pin.feedExpiry;
}

/**
 * The pinned expiry when the feed an agency was last built from is the exact feed its
 * expiredFeedPin approves, else null. The publish gate reads the agency's recorded
 * lastFeedVersion/lastFeedExpiry; it is the same check the reprocess gate applies (CIV-3090).
 */
export function pinnedFeedExpiry(pin: ExpiredFeedPin | null | undefined, feed: { feedVersion: string | null; feedExpiry: string | null }): string | null {
  return pin && matchesExpiredFeedPin(pin, feed) ? pin.feedExpiry : null;
}

/**
 * A live expiry stamped before placeholder capping (e.g. 20991231) compared as today + 2 years,
 * the same cap recordedFeedExpiry puts on the source zip. Without this, a rebuild of the same
 * feed reads as older than live and is refused on every run (CIV-1245: Waukesha, Whitehorse,
 * St. George). A real end date within two years is compared as is.
 */
function capPlaceholderExpiry(liveFeedExpiry: string, todayYmd: string): string {
  const cap = addYearsYmd(todayYmd, PLACEHOLDER_EXPIRY_YEARS);
  return liveFeedExpiry > cap ? cap : liveFeedExpiry;
}

/**
 * Refuse a source zip whose service dates are unknown, already over, or older
 * than the feed the live data was built from. Returns a reason, or null if OK.
 * capTodayYmd is the date the zip's own expiry was capped with (recordedFeedExpiry), so a
 * placeholder live expiry is capped on the same day; it defaults to todayYmd.
 * A zip matching an expiredFeedPin may have ended; the other checks still apply.
 */
export function feedDateRefusal(feedExpiry: string | null, liveFeedExpiry: string | null | undefined, todayYmd: string, pinnedExpiry?: string | null, capTodayYmd: string = todayYmd): string | null {
  if (!feedExpiry) return 'source zip has no service dates, so it cannot be shown to be current';
  if (feedExpiry < todayYmd && feedExpiry !== pinnedExpiry) return `source zip service ended ${feedExpiry}, before today (${todayYmd})`;
  if (liveFeedExpiry && /^\d{8}$/.test(liveFeedExpiry) && feedExpiry < capPlaceholderExpiry(liveFeedExpiry, capTodayYmd)) {
    return `source zip service ends ${feedExpiry}, older than the live data's ${liveFeedExpiry}`;
  }
  return null;
}

export interface ArtifactCounts {
  stops: number;
  stopPoints: number;
  /** Distinct route ids on the route lines. Not a drop measure: a feed that pairs or splits ids changes it with no service lost (CIV-3961). */
  routes: number;
  /** Distinct lines a rider sees (lineKeyOf, CIV-3961). */
  lines?: number;
  /** Per day type, the distinct stops the route lines serve (their stopOrder) (CIV-3961). */
  stopsServed?: Record<string, number>;
  /** Per day type, the departures: the sum of the route lines' whole-day trip counts (CIV-3961). */
  departures?: Record<string, number>;
}

/**
 * CIV-3961: the line a route feature belongs to, as riders see it: its short name, or its id where it has none. Every
 * per-route gate check keys by this, so a feed that pairs or splits its route ids (STL's per-direction ids, #2094) is
 * still compared line by line.
 */
export function lineKeyOf(p: Record<string, unknown>): string {
  const shortName = typeof p.routeShortName === 'string' ? p.routeShortName.trim() : '';
  return shortName || String(p.routeId);
}

/**
 * The counts the drop guard compares: stops, lines, and each day type's stops served and departures, never raw route ids
 * (CIV-3961). Stop points (one per stop per route id) halve too when a feed pairs its ids, so they decide only where the
 * live data has no stops index to count.
 */
export const DROP_FIELDS = ['stops', 'lines'] as const;
export const DROP_DAY_FIELDS = ['stopsServed', 'departures'] as const;

/** Count stops.json entries, stop Point features, route ids, lines, and each day's stops served and departures. */
export function countArtifacts(geojson: string, stopsJson: string | null): ArtifactCounts {
  const features = (JSON.parse(geojson) as { features?: Array<{ geometry?: { type?: string } | null; properties?: Record<string, unknown> | null }> }).features ?? [];
  const routes = new Set<string>();
  const lines = new Set<string>();
  const departures: Record<string, number> = {};
  const served = new Map<string, Set<string>>();
  let stopPoints = 0;
  for (const feature of features) {
    const type = feature.geometry?.type;
    if (type === 'Point') stopPoints++;
    else if ((type === 'LineString' || type === 'MultiLineString') && feature.properties?.routeId != null) {
      const p = feature.properties;
      routes.add(String(p.routeId));
      lines.add(lineKeyOf(p));
      if (typeof p.day !== 'string') continue;
      if (typeof p.departuresInDay === 'number') departures[p.day] = (departures[p.day] ?? 0) + p.departuresInDay;
      if (Array.isArray(p.stopOrder)) {
        const set = served.get(p.day) ?? served.set(p.day, new Set()).get(p.day)!;
        for (const stop of p.stopOrder) set.add(String(stop));
      }
    }
  }
  const stops = stopsJson ? Object.keys(JSON.parse(stopsJson) as Record<string, unknown>).length : 0;
  const stopsServed = Object.fromEntries([...served].map(([day, set]) => [day, set.size]));
  return { stops, stopPoints, routes: routes.size, lines: lines.size, stopsServed, departures };
}

/**
 * Refuse output that loses more than MAX_DROP_FRACTION of the live stops, lines, or any day type's stops served or
 * departures (stop points only without a stops index). A live count of 0 (or one an older summary lacks) has nothing to
 * protect. Route ids are not compared: a feed that pairs its per-direction ids (STL, #2094) loses no service (CIV-3961);
 * routeIdDropNote reports that as a note.
 */
export function outputDropRefusal(live: ArtifactCounts, next: ArtifactCounts, maxDrop = MAX_DROP_FRACTION): string | null {
  const dropped = (before: number | undefined, after: number | undefined) => (before ?? 0) > 0 && after != null && after < before! * (1 - maxDrop);
  const fields: Array<'stops' | 'lines' | 'stopPoints'> = live.stops > 0 ? [...DROP_FIELDS] : [...DROP_FIELDS, 'stopPoints'];
  const drops = fields.filter(field => dropped(live[field], next[field])).map(field => `${field} ${live[field]} -> ${next[field]}`);
  for (const field of DROP_DAY_FIELDS) {
    const before = live[field], after = next[field];
    if (!before || !after) continue;
    for (const day of Object.keys(before).sort()) {
      if (dropped(before[day], after[day] ?? 0)) drops.push(`${day} ${field} ${before[day]} -> ${after[day] ?? 0}`);
    }
  }
  return drops.length ? `output would drop sharply against live data (${drops.join(', ')})` : null;
}

/** CIV-3961: route ids falling by more than MAX_DROP_FRACTION, as a note only (ids can pair with no service lost), or null. */
export function routeIdDropNote(live: ArtifactCounts, next: ArtifactCounts, maxDrop = MAX_DROP_FRACTION): string | null {
  return live.routes > 0 && next.routes < live.routes * (1 - maxDrop)
    ? `route ids ${live.routes} -> ${next.routes}, but lines, stops and departures hold (lines ${live.lines ?? '?'} -> ${next.lines ?? '?'})`
    : null;
}

/**
 * The drop guard shared by reprocess and refresh: refuse output that would
 * replace live data with a sharply smaller result unless --allow-drop was
 * passed after review. `allowMissingLive` decides what happens when there is
 * no live artifact to compare against: reprocess refuses (it only rebuilds
 * agencies that are already live), refresh allows it (first publish of a new
 * agency, or rebuilding a missing artifact).
 */
export function dropGuardRefusal(
  live: ArtifactCounts | null,
  next: ArtifactCounts,
  options: { allowDrop: boolean; allowMissingLive: boolean },
): string | null {
  if (options.allowDrop) return null;
  if (!live) {
    return options.allowMissingLive
      ? null
      : 'live artifacts could not be read, so the output cannot be checked for a drop (pass --allow-drop after review)';
  }
  const refusal = outputDropRefusal(live, next);
  return refusal ? `${refusal} (pass --allow-drop after review)` : null;
}

export interface ReprocessCandidate extends ShowsEntry {
  pmtilesPending?: boolean;
  lastFeedExpiry?: string | null;
  lastRefreshedAt?: string | null;
}

/**
 * Whether reprocess-derived-artifacts picks up an agency. Hidden agencies are
 * skipped by default; includeHidden (only allowed together with --only-slug)
 * lets a named hidden agency be corrected in R2 while it stays hidden. Staged
 * and pmtilesPending agencies are never picked up. A never-refreshed agency (no
 * expiry or refresh marker) is skipped too, unless includeUnrefreshed: CIV-4317,
 * a dry run's feed-switch step builds an agency the change adds (only with
 * --only-slug, never with --write; see includeUnrefreshedArgError).
 */
export function isReprocessTarget(agency: ReprocessCandidate, options: { includeHidden?: boolean; includeUnrefreshed?: boolean } = {}): boolean {
  return !agency.pmtilesPending
    && (agencyShowsPublicly(agency) || options.includeHidden === true)
    && !agency.staged
    && (!!agency.lastFeedExpiry || !!agency.lastRefreshedAt || options.includeUnrefreshed === true);
}

/**
 * CIV-4317: --include-unrefreshed is for dry runs of agencies named explicitly. A never-refreshed agency has no live
 * data for reprocess to correct, so writing it would skip process's first-publish path.
 */
export function includeUnrefreshedArgError(includeUnrefreshed: boolean, onlySlugs: string[], write: boolean): string | null {
  if (!includeUnrefreshed) return null;
  if (onlySlugs.length === 0) return '--include-unrefreshed requires --only-slug <slug> (it only applies to agencies named explicitly)';
  if (write) return '--include-unrefreshed is dry-run only: it never runs with --write';
  return null;
}

/**
 * CIV-4317: the release gate's missing-live rule for a reprocess. An agency a change adds has no live artifacts, so a dry
 * run with --include-unrefreshed (named agencies only, never --write) has nothing to check a drop against and builds it;
 * every other reprocess still refuses an agency whose live artifacts cannot be read.
 */
export function reprocessAllowsMissingLive(includeUnrefreshed: boolean, write: boolean): boolean {
  return includeUnrefreshed && !write;
}

/**
 * Reprocess --write skips an agency in a country with zero production-visible
 * agencies (the same rule as process/refresh, #668), unless
 * --i-am-launching-country was passed. Dry runs (no --write) are unaffected.
 */
export function reprocessCountryLaunchSkip(
  agency: AgencyCountrySource,
  registry: AgencyCountrySource[],
  options: { write: boolean; forceLaunch: boolean },
): string | null {
  if (!options.write || options.forceLaunch) return null;
  const country = resolveAgencyCountry(agency);
  return isCountryLaunchBlocked(country, registry)
    ? `unlaunched country: ${country} has no production-visible agencies (pass ${COUNTRY_LAUNCH_FLAG} after explicit maintainer approval)`
    : null;
}

/** --include-hidden must name its agencies, so a full run can never pull in every hidden slug. */
export function includeHiddenArgError(includeHidden: boolean, onlySlugs: string[]): string | null {
  return includeHidden && onlySlugs.length === 0
    ? '--include-hidden requires --only-slug <slug> (it only applies to agencies named explicitly)'
    : null;
}

export const SKIP_SLUG_FLAG = '--skip-slug';
export const SKIP_SLUG_REASON = `skipped by ${SKIP_SLUG_FLAG}; live data left as is`;

/** Every `--skip-slug <slug>` / `--skip-slug=<slug>` value (repeatable), with errors for a missing value. */
export function parseSkipSlugs(argv: string[]): { slugs: string[]; errors: string[] } {
  const slugs: string[] = [];
  const errors: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    let value: string | undefined;
    if (arg === SKIP_SLUG_FLAG) value = argv[++i];
    else if (arg.startsWith(`${SKIP_SLUG_FLAG}=`)) value = arg.slice(SKIP_SLUG_FLAG.length + 1);
    else continue;
    if (!value || value.startsWith('-')) {
      errors.push(`${SKIP_SLUG_FLAG} expects an agency slug, got "${value ?? ''}"`);
      if (value?.startsWith('-')) i--;
      continue;
    }
    if (!slugs.includes(value)) slugs.push(value);
  }
  return { slugs, errors };
}

/** A skipped slug must exist and must not also be named with --only-slug. */
export function skipSlugArgErrors(skipSlugs: string[], onlySlugs: string[], knownSlugs: Iterable<string>): string[] {
  const known = new Set(knownSlugs);
  return skipSlugs.flatMap(slug => [
    ...(known.has(slug) ? [] : [`${SKIP_SLUG_FLAG} ${slug}: unknown agency`]),
    ...(onlySlugs.includes(slug) ? [`${slug} is named by both --only-slug and ${SKIP_SLUG_FLAG}`] : []),
  ]);
}

/**
 * Split the selected agencies into reprocess targets and --skip-slug rows. A
 * skipped agency is never processed, so it has no local output and is not a
 * gate candidate: like a refused agency, it keeps its live artifacts, the
 * gate and the PMTiles build read its live data, and it cannot raise a flag.
 */
export function partitionSkippedSlugs<T extends { slug: string }>(
  selected: T[],
  skipSlugs: string[],
): { kept: T[]; skipped: Array<{ slug: string; status: 'skipped'; reason: string }> } {
  const skip = new Set(skipSlugs);
  return {
    kept: selected.filter(agency => !skip.has(agency.slug)),
    skipped: selected.filter(agency => skip.has(agency.slug)).map(agency => ({ slug: agency.slug, status: 'skipped' as const, reason: SKIP_SLUG_REASON })),
  };
}
