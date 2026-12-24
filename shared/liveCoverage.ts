/**
 * What Atlas Live has recorded for each agency, and so what its reliability figures can and can't say (CIV-1860, Ryan
 * 2026-11-18: "Then just have it mention the limits right now if applicable for each one"). Pure: the caller passes the
 * service dates found in the archive; the release step lists them, and the MCP's Live tools read the result.
 */
import { LIVE_ARCHIVE_POSITION_FEEDS, LIVE_ARCHIVE_TRIP_FEEDS } from './liveArchiveFeeds.ts';
import { RECORDER_SLUGS, liveAnalysisReadable } from './liveAccess.ts';
import { liveRecorderFeed } from './liveRecorderFeeds.ts';
import { LIVE_MIN_DAYS_TO_SHOW } from './rules/live.ts';
import { HEALTHY_DAY_SHARE, dayHealth } from './routeMetrics.ts';
import { dayTypeOfDate } from './rules/days.ts';
import { percentText } from './numberText.ts';
import { countOf, plural } from './overflowText.ts';
import { qualityHold, type LiveV3 } from './liveDashboard.ts';

export interface LiveCoverage {
  slug: string;
  /** What is recorded: vehicle positions and/or trip updates. */
  feeds: Array<'vehicle positions' | 'trip updates'>;
  /** Which routes the positions cover: every route, or the listed ones, by the recorder's filter. */
  routes: 'every route' | string[];
  /** Service dates with recordings still kept, oldest first; null when the archive could not be read. */
  firstDay: string | null;
  lastDay: string | null;
  /** Of those, the near-full days: each holds at least HEALTHY_DAY_SHARE of a typical day's snapshots (dayHealth), so a
   *  partial first day or today's day so far isn't counted. */
  daysRecorded: number | null;
  /** Whether a day's recordings exist within the last two days (otherwise recording is paused or stopped). */
  recordingNow: boolean | null;
  /** Recorded for Studio only (CIV-1716): its figures reach the hosted MCP through a private bucket, never the public site. */
  archiveOnly: boolean;
}

/** The routes a feed's filter keeps, where it names them; 'every route' for a catch-all. */
export function routesRecorded(filterSource: string): 'every route' | string[] {
  if (filterSource === '.+' || filterSource === '.*') return 'every route';
  const re = new RegExp(filterSource);
  const hits: string[] = [];
  for (let n = 1; n < 1000; n++) if (re.test(String(n))) hits.push(String(n));
  if (hits.length) return hits;
  // CIV-5493 (Atlas-Internal#1703): a filter naming routes by letter (SF Muni's ^(J|K|L|M|N|T)$) has no number in it; its
  // names are the alternatives themselves. Only a filter neither reading finds is taken as every route.
  const named = filterSource.match(/^\^\(([\w|]+)\)\$$/)?.[1].split('|').filter(Boolean) ?? [];
  return named.length ? named : 'every route';
}

/** The route filter of an agency's position feed; #1801: an agency only on the cloud recorder (YRT, DRT, Brampton) uses its recorder feed's. */
// CIV-5248: the cloud recorder's filter first, since it is what Live's analysis reads (it keeps every TTC route, while the v1
// archive keeps only the routes the map follows); the v1 archive's for an agency not on the recorder.
function positionFilterSource(slug: string): string | undefined {
  return (RECORDER_SLUGS.includes(slug) ? liveRecorderFeed(slug)?.routeFilterSource : undefined) ?? LIVE_ARCHIVE_POSITION_FEEDS.find(f => f.slug === slug)?.routeFilterSource;
}

/**
 * Atlas-Internal#1579: a route's name as Live's ranking gives it: the GTFS short name, else the route id (shortOf in
 * scripts/live/liveArchiveAnalysis.ts). From an MCP route entry, whose name is the short name, else the long name: a name
 * equal to the long name means the route has no short name (MBTA Mattapan: "Mattapan", not "Mattapan Line").
 */
export function liveRouteName(id: string, entry: { name: string; longName: string | null } | undefined): string {
  if (!entry?.name) return id;
  return entry.longName != null && entry.name === entry.longName ? id : entry.name;
}

/**
 * Atlas-Internal#1579: the routes an agency's position feed keeps, by the names Live's ranking uses, from the agency's own
 * route ids (MBTA: SL1 for 741, and Mattapan, which the number-only reading of the filter missed). 'every route' for a
 * catch-all filter; null when the agency has no position feed or no route ids are given (callers keep coverage.routes).
 */
export function recordedRouteNames(slug: string, idNames: ReadonlyMap<string, { name: string; longName: string | null }>): 'every route' | string[] | null {
  const filter = positionFilterSource(slug);
  if (!filter || !idNames.size) return null;
  if (filter === '.+' || filter === '.*') return 'every route';
  const re = new RegExp(filter);
  const names = [...new Set([...idNames].filter(([id]) => re.test(id)).map(([id, e]) => liveRouteName(id, e)))];
  return names.length ? names.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) : null;
}

/**
 * Whether Atlas Live records vehicle positions for a route at all (CIV-1928): the agency's position feed keeps only the
 * route ids its filter names, so any other route has no readings however busy it is. A route whose
 * ids are any of the recorded ones counts as recorded; an agency with no position feed records none.
 */
export function routeIsRecorded(slug: string, routeIds: readonly string[]): boolean {
  if (!liveAnalysisReadable(slug)) return false; // CIV-4071, CIV-4187; CIV-5878: or opened for this request's link
  const filter = positionFilterSource(slug);
  if (!filter) return false;
  const re = new RegExp(filter);
  return routeIds.some(id => re.test(id));
}

/** CIV-7150: whether the recorder keeps whatever the agency's feed sends, so its filter alone can't say a route is recorded. */
export const recordsWholeFeed = (slug: string): boolean => { const f = positionFilterSource(slug); return !!f && routesRecorded(f) === 'every route'; };

const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** A UTC date folder's day type, for comparing each day with typical days of its own kind. */

/**
 * One agency's coverage from the snapshots its archive holds per date (YYYY-MM-DD → count), or null when they could not
 * be listed. Days recorded counts only near-full days, by the same rule Live's analysis uses for a good day (dayHealth).
 */
export function liveCoverage(slug: string, snapshotsByDate: ReadonlyMap<string, number> | null, today: string): LiveCoverage {
  // #1801, CIV-6088: an agency on the cloud recorder takes its feeds and routes from its recorder feed (positionFilterSource),
  // so TTC reads every route, as its analysis does, not the v1 archive filter's old list.
  const recorder = RECORDER_SLUGS.includes(slug) ? liveRecorderFeed(slug) : null;
  const posFilter = positionFilterSource(slug);
  const pos = posFilter ? { routeFilterSource: posFilter, archiveOnly: LIVE_ARCHIVE_POSITION_FEEDS.find(f => f.slug === slug)?.archiveOnly } : undefined;
  const trip = LIVE_ARCHIVE_TRIP_FEEDS.find(f => f.slug === slug) ?? (recorder?.tripsUrl ? { archiveOnly: undefined } : undefined);
  const sorted = snapshotsByDate ? [...snapshotsByDate.keys()].sort() : null;
  const last = sorted?.at(-1) ?? null;
  return {
    slug,
    feeds: [...(pos ? ['vehicle positions' as const] : []), ...(trip ? ['trip updates' as const] : [])],
    routes: pos ? routesRecorded(pos.routeFilterSource) : 'every route',
    firstDay: sorted?.[0] ?? null,
    lastDay: last,
    daysRecorded: snapshotsByDate ? dayHealth(snapshotsByDate, dayTypeOfDate).filter(d => d.healthy).length : null,
    recordingNow: sorted ? last != null && last >= addDays(today, -2) : null,
    archiveOnly: Boolean(pos?.archiveOnly ?? trip?.archiveOnly),
  };
}

/**
 * Whether a route's Live analysis has enough to state figures: this week has at least LIVE_MIN_DAYS_TO_SHOW good
 * days and Live's own quality check holds nothing back. The same rule for every agency, so figures switch on (and off)
 * by themselves as recordings build up or lapse.
 */
export function liveFiguresReady(v3: LiveV3 | undefined | null, routeKey: string): boolean {
  return !!v3?.weekly && v3.weekly.thisWeek.healthyDates.length >= LIVE_MIN_DAYS_TO_SHOW && !qualityHold(v3, routeKey);
}

/** What a good day is, in words, from the shared values. */
export const GOOD_DAY_DEFINITION = `a good day is one with at least ${percentText(HEALTHY_DAY_SHARE)} of the recordings a typical day of the same kind has`;

/**
 * The earliest morning figures can appear while recording continues: the first day may be partial, so it counts the next
 * LIVE_MIN_DAYS_TO_SHOW full days, and the daily build runs the morning after the last of them. Null when not
 * recording or nothing is kept.
 */
export function earliestFiguresDay(c: LiveCoverage, today = new Date().toISOString().slice(0, 10)): string | null {
  if (!c.firstDay || c.recordingNow !== true) return null;
  const day = addDays(c.firstDay, LIVE_MIN_DAYS_TO_SHOW + 1);
  return day > today ? day : null;
}

/** The plain limits an answer states for an agency, from its coverage and how many routes have figures; `recordedNames` from recordedRouteNames. */
export function coverageLimits(c: LiveCoverage, routesWithFigures: number, today?: string, recordedNames?: 'every route' | string[] | null): string[] {
  const out: string[] = [];
  // Atlas-Internal#1579: the recorded routes by Live's names (recordedRouteNames) where the caller has them, else the stored list.
  const routes = recordedNames ?? c.routes;
  out.push(routes === 'every route' ? `Live records ${c.feeds.join(' and ')} for every route the agency’s live feed has.` : `Live records only ${plural(routes.length, 'route')} ${routes.join(', ')}.`);
  if (c.daysRecorded == null) out.push('How many days are recorded could not be checked.');
  else if (c.daysRecorded === 0) out.push('No recordings are kept now.');
  else out.push(`${countOf(c.daysRecorded, 'service day')} of recordings kept, ${c.firstDay} to ${c.lastDay}${c.recordingNow === false ? ' (not recording now)' : ''}.`);
  if (routesWithFigures === 0) {
    out.push(`No figures yet: a route needs at least ${LIVE_MIN_DAYS_TO_SHOW} good days in the latest week (${GOOD_DAY_DEFINITION}).`);
    const from = earliestFiguresDay(c, today);
    if (from) out.push(`If every day records well, the earliest figures are on ${from}.`);
  }
  return out;
}
