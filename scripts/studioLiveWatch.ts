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
 * The run's log is public, so the report is counts only (#1811): no agency, route or figure. The names go to the job's
 * private log and (CIV-5064) to watchNamesKey in the private Live bucket, which the report names.
 */
import { dayHealth } from '../shared/routeMetrics';
import { dayTypeOfDate } from '../shared/liveCoverage';
import { localDate, localHour } from '../shared/liveAgencyConfig';
import { keySec } from '../shared/liveArchiveDay';
import type { StudioLivePointer } from './studioLiveRun';

/** A build this many days old (or older) is stale: the daily run should have replaced it. */
export const STUDIO_LIVE_STALE_DAYS = 2;
/** Service days of recorder history before the last full one that it is judged against. */
export const STUDIO_LIVE_WATCH_HISTORY_DAYS = 14;

const DAY_MS = 86_400_000;
const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** CIV-5064: the private Live bucket key listing a watch day's agencies by name; the public report gives only this key. */
export const watchNamesKey = (utcDay: string) => `studio-live/watch/${utcDay}.json`;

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
  localHour(ms, timeZone) < endHour ? addDays(localDate(ms, timeZone), -1) : localDate(ms, timeZone);

/** CIV-5064: an agency's last full service day at `now` (the one before the service day under way). */
export function lastServiceDay(now: Date, timeZone: string, endHour: number): string {
  return addDays(serviceDate(now.getTime(), timeZone, endHour), -1);
}

/**
 * The UTC date folders to list for the history days and lastDay: a service day runs past midnight into the next UTC
 * date (west of UTC, until midday), and east of UTC starts on the UTC date before.
 */
export function watchFolders(lastDay: string): string[] {
  return Array.from({ length: STUDIO_LIVE_WATCH_HISTORY_DAYS + 3 }, (_, i) => addDays(lastDay, i - STUDIO_LIVE_WATCH_HISTORY_DAYS - 1));
}

/**
 * Minutes covered (distinct clock minutes holding a snapshot, as snapshotsPerDay counts them) per service day, for the
 * history days and lastDay only: the folders' first and last service days are partial.
 */
export function serviceDayMinutes(keys: readonly string[], timeZone: string, endHour: number, lastDay: string): Map<string, number> {
  const first = addDays(lastDay, -STUDIO_LIVE_WATCH_HISTORY_DAYS);
  const minutes = new Set<number>();
  for (const k of keys) { const sec = keySec(k); if (Number.isFinite(sec)) minutes.add(Math.floor(sec / 60)); }
  const out = new Map<string, number>();
  for (const m of minutes) {
    const d = serviceDate(m * 60_000, timeZone, endHour);
    if (d >= first && d <= lastDay) out.set(d, (out.get(d) ?? 0) + 1);
  }
  return out;
}

/** The public issue body (counts only, #1811) and whether anything is wrong. */
export function watchReport(r: { stale: number; recording: number; thin: number; recorders: number; day: string; runUrl?: string; namesKey?: string }): { problem: boolean; body: string } {
  const problem = r.stale > 0 || r.thin > 0;
  const body = [
    `Studio Live daily watch (CIV-3866), recording on the service day ${r.day} (each agency's local day, to its service-day end).`,
    '',
    `- Builds ${STUDIO_LIVE_STALE_DAYS}+ days old: ${r.stale} of ${r.recording} agencies being recorded.`,
    `- Recorders thin that day (under the good-day share of a usual day, nothing recorded, or not readable): ${r.thin} of ${r.recorders}.`,
    '',
    problem
      ? `Counts only (#1811). ${r.namesKey ? `The agencies are named in ${r.namesKey} in the private Live bucket (the read-only key reads it).` : 'The agencies are named in the run\'s private log; the builtAt dates in the private pointer (studio-live/current.json) name the stale ones.'} A stale build means the agency failed the good-days check or its analysis failed; a thin day means the recorder or the agency's feed was down.`
      : 'All clear.',
    ...(r.runUrl ? ['', `Run: ${r.runUrl}`] : []),
  ].join('\n');
  return { problem, body };
}
