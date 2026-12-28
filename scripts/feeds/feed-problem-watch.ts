#!/usr/bin/env npx tsx
/**
 * CIV-3267: the weekly watch for agency feed problems Atlas has reported (shared/data/reported-problems.json). Each
 * problem has a machine check; the job comments on the tracking issue (synced to Linear) the first week a problem reads
 * fixed, and once if it breaks again. Read-only towards agencies and Atlas data: it downloads public feeds and posts
 * only to its own GitHub issue. No R2 writes, no emails.
 *
 *   npx tsx scripts/feeds/feed-problem-watch.ts [--dry-run]
 *
 * GITHUB_TOKEN and GITHUB_REPOSITORY are needed to read and post comments (the workflow sets both). --dry-run prints
 * the checks and the comment it would post.
 */
import '../../shared/count-reads.mjs';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { peekFeedDates } from '../../pipeline/feedDates.js';
import { parseCsv } from '../../pipeline/parseGtfs.js';
import { feedServiceEnd, isPlaceholderFeedEnd } from '../../pipeline/refreshMeta.js';
import { lastServiceByRoute } from '../../pipeline/seasonalPause.js';
import { isEntryPoint } from '../../pipeline/historyPublishLib.js';
import { compareDirections, rtTrips, staticTripsFromZip } from '../live/rt-direction-check.js';
import { LIVE_ARCHIVE_POSITION_FEEDS, LIVE_ARCHIVE_TRIP_FEEDS } from '../../shared/liveArchiveFeeds.js';
import { flagSpeedOnRoutes, flagTripBackwardsTimes, type SpeedFlagInput } from '../../pipeline/tripFlags.js';
import { flagInputFromZip, stopsFromZip } from './trip-flags-local.js';
import { metresBetween } from '../../shared/geoDistance.js';
import { githubRepoFetch } from '../agents/lib/github.js';
import { calendarRowsAndChanges, dayNumber, runningServices, ymdOf } from '../../pipeline/service-days/days.js';
import type { GtfsCalendar, GtfsCalendarDate } from '../../types/gtfs.js';
import { readStopTimes } from '../../pipeline/stopTimesView.js';

export type Check =
  /**
   * Fixed when the feed's own end date is still to come (feedEndResult). weekdayTrips (CIV-6857): its coming weekdays need trips
   * too (Moose Jaw's new file has Saturday trips only).
   */
  | { type: 'feed-end-date'; slug: string; weekdayTrips?: boolean }
  | { type: 'url-zip'; slug?: string; url?: string }
  | { type: 'rt-direction'; slug: string; routes: string[] }
  /** CIV-3279: a route's trips that start before a time of day (a trip coded 12 hours early). Fixed when none do. */
  | { type: 'early-trips'; slug: string; route: string; before: string }
  /**
   * CIV-3569: a timetable error inside trips (the CIV-3532 hunt finds). Fixed when no trip on the listed routes (by
   * route_id; the whole feed when none are listed) shows it. A trip_id or route_id an agency renumbers also reads fixed,
   * so a person confirms against the feed before anything closes. maxKmh: for speed-too-fast, a plain cap with no
   * allowance for minute rounding (the reported leg can sit under the review flag's rounded threshold).
   */
  | { type: 'trip-flags'; slug: string; rule: TripProblem; routes?: string[]; maxKmh?: number }
  /**
   * CIV-3715: a stop drawn in the wrong place (a flipped sign on its longitude). Fixed when the stop sits within withinKm
   * of where it really is (near, [lat, lon]); a stop_id the agency drops reads as an error, not fixed.
   */
  | { type: 'stop-location'; slug: string; stopId: string; near: [number, number]; withinKm: number }
  /**
   * CIV-6325: timetables that should replace each other, running on the same dates. Each group of service_ids may have one
   * running on any date from today; fixed when none has two. Renumbered service_ids, or the last bad date passing, read fixed too.
   */
  | { type: 'one-timetable'; slug: string; groups: string[][] }
  /**
   * CIV-6309: a newer timetable, where the feed's own end date can't show it. startsFrom: fixed when a service with trips
   * starts on or after that day (Springfield, Missouri, whose old file runs past today). runsPast: fixed when every
   * listed route (by route_id) runs after that day (Athens, Ohio, where one other route already does). Dates are YYYYMMDD.
   */
  | { type: 'new-timetable'; slug: string; startsFrom?: string; runsPast?: string; routes?: string[] }
  /**
   * CIV-3715 (outreach.md): a reported problem no machine check can test. Listed every run as "manual" so it stays on the
   * watch list; it never posts. `note` says what a person looks at.
   */
  | { type: 'manual'; slug?: string; note: string };
/** Backwards times and impossible speeds as the CIV-3299 trip flags see them; a stop_sequence used twice in one trip; a stop at 0,0 a trip uses. */
export type TripProblem = 'times-backwards' | 'speed-too-fast' | 'duplicate-sequence' | 'stop-at-zero';
export interface Problem { id: string; title: string; linear: string[]; check: Check }
export type Status = 'fixed' | 'broken';
export interface Result { id: string; status: Status | 'error' | 'manual'; detail: string }

const MARKER = /<!-- feed-watch:([a-z0-9-]+):(fixed|broken) -->/g;
const FETCH_TIMEOUT_MS = 120_000;

/** Each problem's last status the watch posted, from its comments' markers (oldest first). */
export function lastPosted(commentBodies: readonly string[]): Map<string, Status> {
  const out = new Map<string, Status>();
  for (const body of commentBodies) for (const m of body.matchAll(MARKER)) out.set(m[1], m[2] as Status);
  return out;
}

/**
 * What to post this week: a problem reading fixed that wasn't posted fixed before, and a problem reading broken whose
 * last post said fixed (a regression). A check that errored (feed unreachable for another reason) posts nothing.
 */
export function notices(results: readonly Result[], posted: ReadonlyMap<string, Status>): Array<Result & { status: Status; change: 'fixed' | 'broke again' }> {
  const out: Array<Result & { status: Status; change: 'fixed' | 'broke again' }> = [];
  for (const r of results) {
    if (r.status === 'fixed' && posted.get(r.id) !== 'fixed') out.push({ ...r, status: 'fixed', change: 'fixed' });
    else if (r.status === 'broken' && posted.get(r.id) === 'fixed') out.push({ ...r, status: 'broken', change: 'broke again' });
  }
  return out;
}

export function commentBody(list: ReadonlyArray<Result & { status: Status; change: string }>, problems: readonly Problem[], today: string): string {
  const byId = new Map(problems.map(p => [p.id, p]));
  const lines = list.map(n => {
    const p = byId.get(n.id)!;
    return `- **${p.title}**: ${n.change} (${n.detail}). Linear: ${p.linear.join(', ')}. <!-- feed-watch:${n.id}:${n.status} -->`;
  });
  return `Weekly feed problem watch, ${today}:\n\n${lines.join('\n')}\n\nA person should confirm before the agency's email item closes or Atlas changes anything.`;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');

async function download(url: string): Promise<{ ok: boolean; status: number; buf: Buffer | null }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { 'User-Agent': 'Atlas feed watch' } });
  return { ok: res.ok, status: res.status, buf: res.ok ? Buffer.from(await res.arrayBuffer()) : null };
}

const feedUrlOf = (slug: string) => (JSON.parse(readFileSync(resolve('config/agencies', `${slug}.json`), 'utf8')) as { feedUrl?: string }).feedUrl;

/** Trips on the route (by short name) whose first stop time is before `before` (HH:MM:SS), as "trip_id first-time". */
export async function earlyTrips(buf: Buffer, route: string, before: string): Promise<string[]> {
  const zip = await JSZip.loadAsync(buf);
  // CIV-5850: through the shared CSV parser, so quoted commas and doubled quotes stay in their field.
  const rows = async (name: string): Promise<Array<Record<string, string>>> =>
    parseCsv<Record<string, string>>((await zip.file(name)?.async('string')) ?? '');
  const routeIds = new Set((await rows('routes.txt')).filter(r => r.route_short_name === route).map(r => r.route_id));
  const tripIds = new Set((await rows('trips.txt')).filter(t => routeIds.has(t.route_id)).map(t => t.trip_id));
  const first = new Map<string, { seq: number; time: string }>();
  for (const st of await rows('stop_times.txt')) {
    if (!tripIds.has(st.trip_id)) continue;
    const time = st.departure_time || st.arrival_time;
    const seq = Number(st.stop_sequence);
    if (!time) continue;
    const cur = first.get(st.trip_id);
    if (!cur || seq < cur.seq) first.set(st.trip_id, { seq, time });
  }
  const pad = (t: string) => t.padStart(8, '0');
  return [...first].filter(([, f]) => pad(f.time) < pad(before)).map(([id, f]) => `${id} ${f.time}`);
}

/** The dates (YYYYMMDD) from `today` on which more than one service_id of a group runs. */
export async function sharedDates(buf: Buffer, group: readonly string[], today: string): Promise<string[]> {
  const zip = await JSZip.loadAsync(buf);
  const rows = async <T extends object>(name: string): Promise<T[]> => parseCsv<T>((await zip.file(name)?.async('string')) ?? '');
  const own = (r: { service_id: string }) => group.includes(r.service_id);
  const calendar = (await rows<GtfsCalendar>('calendar.txt')).filter(own);
  const dates = (await rows<GtfsCalendarDate>('calendar_dates.txt')).filter(own);
  const { rows: ranges, changesByDay } = calendarRowsAndChanges(calendar, dates);
  const last = Math.max(...ranges.map(r => r.end), ...changesByDay.keys());
  const found: string[] = [];
  for (let n = dayNumber(today); n <= Math.min(last, dayNumber(today) + 366); n++) if (runningServices(ranges, changesByDay, n).length > 1) found.push(ymdOf(n));
  return found;
}

/**
 * CIV-6857 (Atlas-Internal#2061): whether the agency has renewed its feed, by the end date Atlas records for it (feedServiceEnd).
 * Where that is only Atlas's today + 2 years stand-in (a calendar running for years, isPlaceholderFeedEnd), the agency has given
 * no new end date: Simi Valley's 2022 file, whose own end is still June 1, 2023, read "now runs to 20281221".
 */
export function feedEndResult(dates: { feedInfoEnd: string | null; feedExpiry: string | null; calendarOnlyEnd?: string | null }, today: string): { status: Status; detail: string } {
  if (isPlaceholderFeedEnd(dates.feedInfoEnd, dates.feedExpiry, today, dates.calendarOnlyEnd)) {
    return { status: 'broken', detail: dates.feedInfoEnd ? `the feed's own end date is still ${dates.feedInfoEnd}` : 'the feed gives no real end date' };
  }
  const end = feedServiceEnd(dates, today);
  return end && end >= today ? { status: 'fixed', detail: `the feed now runs to ${end}` } : { status: 'broken', detail: `the feed still ends ${end ?? 'with no dates'}` };
}

/** CIV-6857: whether trips run on at least half the weekdays of the next four weeks (half, so a holiday on another day's service neither makes nor breaks it). */
export function hasWeekdayTrips(gtfs: Pick<Awaited<ReturnType<typeof flagInputFromZip>>, 'trips' | 'calendar' | 'calendarDates'>, today: string): boolean {
  const withTrips = new Set(gtfs.trips.map(t => t.service_id));
  const { rows, changesByDay } = calendarRowsAndChanges(gtfs.calendar.filter(c => withTrips.has(c.service_id)), gtfs.calendarDates.filter(c => withTrips.has(c.service_id)));
  const from = dayNumber(today);
  const weekdays = Array.from({ length: 28 }, (_, i) => from + i).filter(n => { const d = ymdOf(n); return ![0, 6].includes(new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T00:00:00Z`).getUTCDay()); });
  return weekdays.filter(n => runningServices(rows, changesByDay, n).length > 0).length * 2 >= weekdays.length;
}

/** What keeps a file from being the newer timetable the check waits for, or null when it is one. */
export function oldTimetable(gtfs: Pick<Awaited<ReturnType<typeof flagInputFromZip>>, 'trips' | 'calendar' | 'calendarDates'>, c: { startsFrom?: string; runsPast?: string; routes?: readonly string[] }): string | null {
  if (c.startsFrom) {
    const starts = new Map(gtfs.calendar.map(s => [s.service_id, s.start_date]));
    const added = gtfs.calendarDates.filter(d => d.exception_type === '1').sort((a, b) => a.date.localeCompare(b.date));
    for (const d of added) if (!starts.has(d.service_id)) starts.set(d.service_id, d.date);
    const latest = gtfs.trips.map(t => starts.get(t.service_id) ?? '').reduce((a, b) => (b > a ? b : a), '');
    if (latest < c.startsFrom) return `the file downloads, but its newest timetable starts ${latest || 'on no day'}`;
  }
  if (c.runsPast) {
    const last = lastServiceByRoute(gtfs);
    const ended = (c.routes ?? Object.keys(last)).filter(id => (last[id] ?? '') <= c.runsPast!);
    if (ended.length || !Object.keys(last).length) return `${ended.length} routes have no trips after ${c.runsPast}${ended.length ? `: ${ended.join(', ')}` : ''}`;
  }
  return null;
}

/** The trips on the given routes (all routes when none are given) that show the problem, as one line each. */
export function tripProblems(gtfs: SpeedFlagInput, rule: TripProblem, routes?: readonly string[], maxKmh?: number): string[] {
  const want = routes?.length ? new Set(routes) : null;
  const trips = want ? gtfs.trips.filter(t => want.has(t.route_id)) : gtfs.trips;
  const tripIds = new Set(trips.map(t => t.trip_id));
  const input = { ...gtfs, trips, stopTimes: gtfs.stopTimes.filter(st => tripIds.has(st.trip_id)) };
  if (rule === 'times-backwards') return flagTripBackwardsTimes(input).map(f => f.evidence);
  if (rule === 'speed-too-fast') return flagSpeedOnRoutes(gtfs, routes, maxKmh).map(f => f.evidence);
  const out = new Set<string>();
  if (rule === 'duplicate-sequence') {
    const seen = new Set<string>();
    for (const st of readStopTimes(input)) {
      const key = `${st.trip_id}\u0000${Number(st.stop_sequence)}`;
      if (seen.has(key)) out.add(`trip ${st.trip_id} lists stop_sequence ${st.stop_sequence} twice`);
      seen.add(key);
    }
    return [...out];
  }
  const zero = new Set(gtfs.stops.filter(s => Number(s.stop_lat) === 0 && Number(s.stop_lon) === 0).map(s => s.stop_id));
  for (const st of readStopTimes(input)) if (zero.has(st.stop_id)) out.add(`stop ${st.stop_id} at 0,0 is on trip ${st.trip_id}`);
  return [...out];
}

async function isGtfsZip(buf: Buffer): Promise<boolean> {
  try { const zip = await JSZip.loadAsync(buf); return Object.keys(zip.files).some(f => f.endsWith('trips.txt')); } catch { return false; }
}

/** CIV-3715: how far a stop sits from where it should (km), or null when the feed has no such stop. */
export function stopOffByKm(stops: ReadonlyArray<{ stop_id: string; stop_lat: string | number; stop_lon: string | number }>, stopId: string, near: readonly [number, number]): number | null {
  const s = stops.find(x => String(x.stop_id) === stopId);
  if (!s) return null;
  return metresBetween({ lat: Number(s.stop_lat), lon: Number(s.stop_lon) }, { lat: near[0], lon: near[1] }) / 1000;
}

/** An agency's static feed zip from its config URL, or null when there's no URL or it can't be downloaded (CIV-5216). */
async function feedZip(slug: string): Promise<Buffer | null> {
  const url = feedUrlOf(slug);
  return url ? (await download(url)).buf : null;
}

export async function runCheck(p: Problem, today: string): Promise<Result> {
  const c = p.check;
  if (c.type === 'manual') return { id: p.id, status: 'manual', detail: c.note };
  try {
    if (c.type === 'stop-location') {
      const buf = await feedZip(c.slug);
      if (!buf) return { id: p.id, status: 'error', detail: 'feed unreachable' };
      const km = stopOffByKm(await stopsFromZip(buf), c.stopId, c.near);
      if (km == null) return { id: p.id, status: 'error', detail: `stop ${c.stopId} is no longer in the feed` };
      return km <= c.withinKm
        ? { id: p.id, status: 'fixed', detail: `stop ${c.stopId} is now within ${c.withinKm} km of where it should be` }
        : { id: p.id, status: 'broken', detail: `stop ${c.stopId} is still ${Math.round(km)} km from where it should be` };
    }
    if (c.type === 'feed-end-date' || c.type === 'new-timetable') {
      const url = feedUrlOf(c.slug);
      if (!url) return { id: p.id, status: 'error', detail: 'no feedUrl in the agency config' };
      const d = await download(url);
      if (!d.buf) return { id: p.id, status: 'broken', detail: `feed URL returned HTTP ${d.status}` };
      if (c.type === 'new-timetable') {
        const old = oldTimetable(await flagInputFromZip(d.buf), c);
        return old ? { id: p.id, status: 'broken', detail: old } : { id: p.id, status: 'fixed', detail: 'the feed now has the newer timetable' };
      }
      const ended = feedEndResult(await peekFeedDates(d.buf), today);
      if (ended.status === 'fixed' && c.weekdayTrips && !hasWeekdayTrips(await flagInputFromZip(d.buf), today)) {
        return { id: p.id, status: 'broken', detail: `${ended.detail}, but most coming weekdays have no trips` };
      }
      return { id: p.id, ...ended };
    }
    if (c.type === 'url-zip') {
      const url = c.url ?? (c.slug ? feedUrlOf(c.slug) : undefined);
      if (!url) return { id: p.id, status: 'error', detail: 'no URL' };
      const d = await download(url);
      if (!d.buf) return { id: p.id, status: 'broken', detail: `HTTP ${d.status}` };
      return (await isGtfsZip(d.buf))
        ? { id: p.id, status: 'fixed', detail: 'the URL now returns a GTFS zip' }
        : { id: p.id, status: 'broken', detail: 'the URL answers but not with a GTFS zip' };
    }
    if (c.type === 'early-trips') {
      const buf = await feedZip(c.slug);
      if (!buf) return { id: p.id, status: 'error', detail: 'feed unreachable' };
      const early = await earlyTrips(buf, c.route, c.before);
      return early.length === 0
        ? { id: p.id, status: 'fixed', detail: `no route ${c.route} trip starts before ${c.before.slice(0, 5)}` }
        : { id: p.id, status: 'broken', detail: `route ${c.route} still has ${early.join(', ')}` };
    }
    if (c.type === 'one-timetable') {
      const buf = await feedZip(c.slug);
      if (!buf) return { id: p.id, status: 'error', detail: 'feed unreachable' };
      const bad: string[] = [];
      for (const group of c.groups) {
        const dates = await sharedDates(buf, group, today.replaceAll('-', ''));
        if (dates.length) bad.push(`${group.join(', ')} together on ${dates.slice(0, 6).join(', ')}${dates.length > 6 ? ` and ${dates.length - 6} more` : ''}`);
      }
      return bad.length === 0
        ? { id: p.id, status: 'fixed', detail: 'no coming date runs two of these timetables' }
        : { id: p.id, status: 'broken', detail: bad.join('; ') };
    }
    if (c.type === 'trip-flags') {
      const buf = await feedZip(c.slug);
      if (!buf) return { id: p.id, status: 'error', detail: 'feed unreachable' };
      const found = tripProblems(await flagInputFromZip(buf), c.rule, c.routes, c.maxKmh);
      const where = c.routes?.length ? `route${c.routes.length > 1 ? 's' : ''} ${c.routes.join(', ')}` : 'the feed';
      return found.length === 0
        ? { id: p.id, status: 'fixed', detail: `no ${c.rule} on ${where}` }
        : { id: p.id, status: 'broken', detail: `${found.length} on ${where}, e.g. ${found[0]}`.slice(0, 300) };
    }
    const buf = await feedZip(c.slug);
    if (!buf) return { id: p.id, status: 'error', detail: 'static feed unreachable' };
    const staticTrips = await staticTripsFromZip(buf);
    const feeds = [
      ...LIVE_ARCHIVE_POSITION_FEEDS.filter(f => f.slug === c.slug && !f.apiKeyHeader).map(f => ({ url: f.url, kind: 'positions' as const })),
      ...LIVE_ARCHIVE_TRIP_FEEDS.filter(f => f.slug === c.slug && !f.apiKeyHeader).map(f => ({ url: f.url, kind: 'trips' as const })),
    ];
    const want = new Set(c.routes);
    let compared = 0, mismatched = 0;
    for (const f of feeds) for (const row of compareDirections(staticTrips, await rtTrips(f.url, f.kind))) {
      if (!want.has(row.routeId)) continue;
      compared += row.compared; mismatched += row.mismatched;
    }
    if (!compared) return { id: p.id, status: 'error', detail: 'no trips on those routes to compare right now' };
    return mismatched === 0
      ? { id: p.id, status: 'fixed', detail: `${compared} trips compared, none mismatched` }
      : { id: p.id, status: 'broken', detail: `${mismatched} of ${compared} trips still mismatched` };
  } catch (err) {
    return { id: p.id, status: 'error', detail: err instanceof Error ? err.message.slice(0, 120) : 'failed' };
  }
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const list = JSON.parse(readFileSync(resolve('shared/data/reported-problems.json'), 'utf8')) as { trackingIssue: number; problems: Problem[] };
  const today = ymd(new Date());
  const results: Result[] = [];
  for (const p of list.problems) {
    const r = await runCheck(p, today);
    results.push(r);
    console.log(`${r.status.padEnd(6)} ${p.id}: ${r.detail}`);
  }
  const bodies: string[] = [];
  if (!dryRun || process.env.GITHUB_TOKEN) {
    for (let page = 1; ; page++) {
      const batch = await (await githubRepoFetch(`/issues/${list.trackingIssue}/comments?per_page=100&page=${page}`, undefined, { shortError: true })).json() as Array<{ body?: string }>;
      bodies.push(...batch.map(c => c.body ?? ''));
      if (batch.length < 100) break;
    }
  }
  const todo = notices(results, lastPosted(bodies));
  if (!todo.length) { console.log('Nothing new to post.'); return; }
  const body = commentBody(todo, list.problems, `${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6)}`);
  if (dryRun) { console.log(`\nWould post on #${list.trackingIssue}:\n${body}`); return; }
  await githubRepoFetch(`/issues/${list.trackingIssue}/comments`, { method: 'POST', body: JSON.stringify({ body }) }, { shortError: true });
  console.log(`Posted ${todo.length} change(s) on #${list.trackingIssue}.`);
}

if (isEntryPoint(import.meta.url)) main().catch(err => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
