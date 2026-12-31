/**
 * CIV-3866: the daily watch on Studio Live, run at the end of studio-live-refresh.yml's publish run so a stuck build or a
 * thin recording day shows up within a day instead of sitting unnoticed for a week (the one-week bar, CIV-3490).
 *
 * - **Stale builds.** An agency still being recorded whose pointer entry was built STUDIO_LIVE_STALE_DAYS or more days ago.
 * - **Thin recorder days.** A recorder agency whose minutes covered on its last full service day are under Live's good-day
 *   share of its usual day (dayHealth: HEALTHY_DAY_SHARE of the median of the other days of its type), or that recorded
 *   nothing that day. CIV-5064: the day is the service day Live's analysis rates (local time, to the agency's service-day
 *   end, serviceDateOf), not a UTC day, so one evening gap is one alert on the day the analysis marks.
 *
 * - **Trip-match collapse (CIV-5463).** A recorder feed whose last day's trip-match share (the share of its live trip ids found in
 *   the timetable, from live-gtfs-for-window's --report) is under half the median of the 7 days before it. Each feed also gets a
 *   daily health row ({ date, minutes, matchShare }) kept in the private bucket (healthKey).
 *
 * The run's log is public, so the report is counts only (#1811): no agency, route or figure. The names go to the job's
 * private log and (CIV-5064) to watchNamesKey in the private Live bucket, which the report names.
 */
import { dayHealth, daysAfter } from '../shared/routeMetrics';
import { dayTypeOfDate } from '../shared/rules/days';
import { localDate, localHour, serviceDateAtLocal } from '../shared/liveAgencyConfig';
import { keySec } from '../shared/liveArchiveDay';
import type { StudioLivePointer } from './studioLiveRun';

/** A build this many days old (or older) is stale: the daily run should have replaced it. */
export const STUDIO_LIVE_STALE_DAYS = 2;
/** Service days of recorder history before the last full one that it is judged against. */
export const STUDIO_LIVE_WATCH_HISTORY_DAYS = 14;

const DAY_MS = 86_400_000;

/** CIV-5064: the private Live bucket key listing a watch day's agencies by name; the public report gives only this key. */
export const watchNamesKey = (utcDay: string) => `studio-live/watch/${utcDay}.json`;

/** CIV-5463: the private Live bucket key of one feed's daily health rows; names never reach the public log. */
export const healthKey = (slug: string) => `studio-live/health/${slug}.json`;
/** A feed's trip-match share must fall under this fraction of its 7-day median to count as collapsed. */
export const MATCH_COLLAPSE_FRACTION = 0.5;
/** Days before the last one whose median the last day is held against, and the fewest of them that must have a share. */
export const MATCH_BASELINE_DAYS = 7;
export const MATCH_BASELINE_MIN_DAYS = 4;

/** One feed's health on one service day: minutes recorded and the share of its live trip ids found in the timetable (null: unknown). */
export interface HealthRow { date: string; minutes: number; matchShare: number | null }

/** Agencies (of those given) whose pointer entry was built STUDIO_LIVE_STALE_DAYS or more days before `now`. */
export function staleAgencies(pointer: StudioLivePointer | null, slugs: readonly string[], now: Date): string[] {
  return slugs.filter(slug => {
    const builtAt = pointer?.agencies[slug]?.builtAt;
    return builtAt != null && now.getTime() - Date.parse(builtAt) >= STUDIO_LIVE_STALE_DAYS * DAY_MS;
  });
}

/**
 * Agencies whose recording on their last full service day (lastDay) was thin, from minutes covered per service day
 * (serviceDayMinutes). An agency with no earlier days is new and isn't judged; one with earlier days but none that day is thin.
 */
export function thinRecorderDays(minutesBySlug: ReadonlyMap<string, ReadonlyMap<string, number>>, lastDay: (slug: string) => string): string[] {
  const thin: string[] = [];
  for (const [slug, byDate] of minutesBySlug) {
    const last = lastDay(slug);
    const days = new Map([...byDate].filter(([d]) => d <= last));
    if (![...days.keys()].some(d => d < last)) continue;
    if (!days.has(last)) days.set(last, 0);
    if (!dayHealth(days, dayTypeOfDate).find(h => h.date === last)?.healthy) thin.push(slug);
  }
  return thin;
}

/** The service date of an instant: the local date, a time before the service-day end counting for the day before (serviceDateOf). */
const serviceDate = (ms: number, timeZone: string, endHour: number) =>
  serviceDateAtLocal(localDate(ms, timeZone), localHour(ms, timeZone), endHour);

/** CIV-5064: an agency's last full service day at `now` (the one before the service day under way). */
export function lastServiceDay(now: Date, timeZone: string, endHour: number): string {
  return daysAfter(serviceDate(now.getTime(), timeZone, endHour), -1);
}

/** The history days and lastDay, oldest first. */
const watchDays = (lastDay: string): string[] =>
  Array.from({ length: STUDIO_LIVE_WATCH_HISTORY_DAYS + 1 }, (_, i) => daysAfter(lastDay, i - STUDIO_LIVE_WATCH_HISTORY_DAYS));

/**
 * The UTC date folders a service day can touch: it runs past midnight into the next UTC date (west of UTC, until midday),
 * and east of UTC starts on the UTC date before.
 */
const foldersOf = (serviceDay: string): string[] => [-1, 0, 1].map(n => daysAfter(serviceDay, n));

/** The UTC date folders to read for the history days and lastDay, leaving out those only `saved` days need. */
export function watchFolders(lastDay: string, saved: ReadonlyMap<string, number> = new Map()): string[] {
  return [...new Set(watchDays(lastDay).filter(d => !saved.has(d)).flatMap(foldersOf))].sort();
}

/** CIV-7607: the history days that can only be worked out again by listing a folder, which is billed like a write. */
export const listedDays = (lastDay: string, needsListing: (utcDay: string) => boolean): string[] =>
  watchDays(lastDay).filter(d => d !== lastDay && foldersOf(d).some(needsListing));

/** The most minutes a service day can hold: 25 hours, when the clocks go back. */
const MAX_DAY_MINUTES = 25 * 60;

/**
 * CIV-7607: the minutes an earlier run saved (healthKey) for `days`. Those recordings are finished, so their minutes don't
 * change. A day with no sound row is left out, and is listed as before; so is every day of a file that isn't this feed's.
 */
export function savedMinutes(file: unknown, slug: string, days: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  const f = file as { slug?: unknown; rows?: unknown } | null;
  if (f?.slug !== slug || !Array.isArray(f.rows)) return out;
  for (const r of f.rows as ({ date?: unknown; minutes?: unknown } | null)[]) {
    if (typeof r?.date === 'string' && days.includes(r.date) && Number.isInteger(r.minutes) && (r.minutes as number) >= 0 && (r.minutes as number) <= MAX_DAY_MINUTES) out.set(r.date, r.minutes as number);
  }
  return out;
}

/** Minutes worked out from the recordings, with each saved day's own figure in place of what its part-read folders gave (0: no recording, so no day). */
export function withSavedMinutes(minutes: ReadonlyMap<string, number>, saved: ReadonlyMap<string, number>): Map<string, number> {
  return new Map([...minutes, ...saved].filter(([d]) => (saved.get(d) ?? 1) > 0));
}

/**
 * Minutes covered (distinct clock minutes holding a snapshot, as snapshotsPerDay counts them) per service day, for the
 * history days and lastDay only: the folders' first and last service days are partial.
 */
export function serviceDayMinutes(keys: readonly string[], timeZone: string, endHour: number, lastDay: string): Map<string, number> {
  const first = daysAfter(lastDay, -STUDIO_LIVE_WATCH_HISTORY_DAYS);
  const minutes = new Set<number>();
  for (const k of keys) { const sec = keySec(k); if (Number.isFinite(sec)) minutes.add(Math.floor(sec / 60)); }
  const out = new Map<string, number>();
  for (const m of minutes) {
    const d = serviceDate(m * 60_000, timeZone, endHour);
    if (d >= first && d <= lastDay) out.set(d, (out.get(d) ?? 0) + 1);
  }
  return out;
}

/** The per-day match shares of a live-gtfs-for-window --report file (its `days`: date and share, share null without a timetable or positions). */
export function matchSharesOf(report: unknown): Map<string, number> {
  const out = new Map<string, number>();
  const days = (report as { days?: unknown } | null)?.days;
  if (!Array.isArray(days)) return out;
  for (const d of days as { date?: unknown; share?: unknown }[]) {
    if (typeof d?.date === 'string' && typeof d.share === 'number' && Number.isFinite(d.share)) out.set(d.date, d.share);
  }
  return out;
}

/**
 * CIV-5463: one feed's health row for each of the last STUDIO_LIVE_WATCH_HISTORY_DAYS service days up to lastDay, oldest first:
 * the minutes recorded (0 for none) and the match share (null where the report has none). Median feed lag and vehicles
 * aren't here: the build holds only the snapshot keys and the match report, not the snapshots.
 */
export function healthRows(minutes: ReadonlyMap<string, number>, shares: ReadonlyMap<string, number>, lastDay: string): HealthRow[] {
  return Array.from({ length: STUDIO_LIVE_WATCH_HISTORY_DAYS }, (_, i) => {
    const date = daysAfter(lastDay, i - STUDIO_LIVE_WATCH_HISTORY_DAYS + 1);
    return { date, minutes: minutes.get(date) ?? 0, matchShare: shares.get(date) ?? null };
  });
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * CIV-5463: the feeds whose last day's match share is under MATCH_COLLAPSE_FRACTION of the median of the MATCH_BASELINE_DAYS
 * days before it; judged only when the last day has a share and at least MATCH_BASELINE_MIN_DAYS of those days do.
 */
export function matchRateCollapsed(rowsBySlug: ReadonlyMap<string, readonly HealthRow[]>, lastDay: (slug: string) => string): string[] {
  const out: string[] = [];
  for (const [slug, rows] of rowsBySlug) {
    const last = lastDay(slug);
    const share = rows.find(r => r.date === last)?.matchShare;
    if (share == null) continue;
    const first = daysAfter(last, -MATCH_BASELINE_DAYS);
    const base = rows.filter(r => r.date >= first && r.date < last && r.matchShare != null).map(r => r.matchShare as number);
    if (base.length >= MATCH_BASELINE_MIN_DAYS && share < MATCH_COLLAPSE_FRACTION * median(base)) out.push(slug);
  }
  return out;
}

/** CIV-6490: the agencies behind a watch's counts, for the issue body only (private Atlas-Internal), never the public log. */
export interface WatchNames {
  stale: Array<{ slug: string; builtAt?: string }>;
  neverBuilt: string[];
  thin: Array<{ slug: string; serviceDay?: string; minutes: number }>;
  collapsed: Array<{ slug: string; serviceDay?: string }>;
  listFailed: string[];
}

/** One line per agency behind the counts (CIV-6490), so an alert needs no trace (#1554 needed one). */
export function watchNameLines(n: WatchNames): string[] {
  return [
    ...n.stale.map(a => `- ${a.slug}: build ${STUDIO_LIVE_STALE_DAYS}+ days old${a.builtAt ? ` (built ${a.builtAt.slice(0, 10)})` : ''}`),
    ...n.neverBuilt.map(slug => `- ${slug}: failed to build, and never built before`),
    ...n.thin.map(a => `- ${a.slug}: thin recorder day${a.serviceDay ? ` ${a.serviceDay}` : ''} (${a.minutes} minutes recorded)`),
    ...n.listFailed.map(slug => `- ${slug}: recordings not readable`),
    ...n.collapsed.map(a => `- ${a.slug}: trip-match rate fell under half its ${MATCH_BASELINE_DAYS}-day level${a.serviceDay ? ` on ${a.serviceDay}` : ''}`),
  ];
}

/**
 * The issue body and whether anything is wrong. The issue is in the private Atlas-Internal repo, so (CIV-6490, as the
 * recorder alert does since CIV-6238) it names the agencies when `names` is given; the public run log stays counts only (#1811).
 */
export function watchReport(r: { stale: number; /** CIV-6311: failed today with no earlier build, so there is no old build to go stale. */ neverBuilt?: number; recording: number; thin: number; collapsed?: number; recorders: number; day: string; runUrl?: string; namesKey?: string; names?: WatchNames }): { problem: boolean; body: string } {
  const collapsed = r.collapsed ?? 0;
  const neverBuilt = r.neverBuilt ?? 0;
  const problem = r.stale > 0 || neverBuilt > 0 || r.thin > 0 || collapsed > 0;
  const names = r.names ? watchNameLines(r.names) : [];
  const body = [
    `Studio Live daily watch (CIV-3866), recording on the service day ${r.day} (each agency's local day, to its service-day end).`,
    '',
    `- Builds ${STUDIO_LIVE_STALE_DAYS}+ days old: ${r.stale} of ${r.recording} agencies being recorded.`,
    `- Failed to build, and never built before: ${neverBuilt}.`,
    `- Recorders thin that day (under the good-day share of a usual day, nothing recorded, or not readable): ${r.thin} of ${r.recorders}.`,
    `- Feeds whose trip-match rate fell under half their ${MATCH_BASELINE_DAYS}-day level: ${collapsed} of ${r.recorders}.`,
    '',
    problem
      ? `${names.length ? `${names.join('\n')}\n\n` : ''}${r.namesKey ? `${names.length ? 'Details' : 'The agencies'} are in ${r.namesKey} in the private Live bucket (the read-only key reads it).` : 'The agencies are named in the run\'s private log; the builtAt dates in the private pointer (studio-live/current.json) name the stale ones.'} A stale build means the agency failed the good-days check or its analysis failed; a thin day means the recorder or the agency's feed was down; a collapsed trip-match rate means the live feed's trip ids stopped matching the timetable.`
      : 'All clear.',
    ...(r.runUrl ? ['', `Run: ${r.runUrl}`] : []),
  ].join('\n');
  return { problem, body };
}
