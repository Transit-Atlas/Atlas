/**
 * CIV-5463 part B: a Live recorder feed that has recorded nothing for 2 hours in service hours.
 *
 * "Recorded" means a snapshot WITH VEHICLES. The recorder writes a snapshot every slot while the feed answers, empty
 * ones included, so a key alone proves nothing (a feed returning zero vehicles, or going quiet at night, still leaves
 * keys). A snapshot has vehicles when its stored size is above an empty snapshot's (EMPTY_SNAPSHOT_MAX_BYTES, read
 * from the listing's Size field, no GET needed).
 *
 * A feed's service hours come from its own recent data: a local hour is in service when the feed recorded vehicles in
 * at least half its snapshots that hour (SERVICE_HOUR_MIN_SHARE) on most (2 of 3) of its last 3 local days. #1936: a
 * feed whose night hours carry vehicles in only a few snapshots (SFMTA's 3 AM: 3 to 5 of 40) is not in service then, so
 * a night with none in that hour is not an outage. That follows each feed's real pattern, which the config's
 * serviceDayEndHour (only when a service date ends) cannot. Only the hours before the feed's last vehicle say anything about
 * its pattern (CIV-7397): a dead feed's own silence is never read as "no service". An hour with none of those counts as service. A frozen feed that keeps returning the same vehicles still looks alive here.
 *
 * Overnight gaps never count: only the in-service part of a gap is measured, so a gap that straddles the start of
 * service is judged on the minutes after the start. Nor do minutes when the agency's timetable has no trip running
 * (CIV-7544, recorderTimetable.ts): a day with no buses isn't a silent feed.
 */
import { localDate, localHour } from '../../shared/liveAgencyConfig.ts';
import { daysAfter } from '../../shared/routeMetrics.ts';
import { keySec } from '../../shared/liveArchiveDay.ts';

/**
 * A gzip snapshot at or under this many bytes has no vehicles. Measured over 3 local days of the recorder's own feeds
 * (CIV-5463 size study): empty snapshots sit at 150-299 B (a few feeds' night snapshots also fill 300-349 B, which can
 * be a lone night vehicle or an empty one), the first confirmed one-vehicle snapshots start at 350 B, and no feed's
 * 11:00-13:00 snapshot is under 750 B. The cut sits at the top of the 300-349 bucket: wrongly calling a lone night
 * vehicle empty only drops a night hour from service, while calling an empty one a vehicle would make night service.
 */
export const EMPTY_SNAPSHOT_MAX_BYTES = 349;
export interface ListedSnapshot { key: string; size: number }
export const hasVehicles = (o: ListedSnapshot): boolean => o.size > EMPTY_SNAPSHOT_MAX_BYTES;

/** Silent this long inside service hours, in seconds. */
export const RECORDER_SILENT_SEC = 2 * 3600;
/** The last local days a feed's service hours are read from. */
export const SERVICE_HOURS_DAYS = 3;
/** A local hour is in service when the feed recorded in it on at least this many of those days. */
export const SERVICE_HOURS_MIN_DAYS = 2;
/** #1936: an hour-day counts toward service when at least this share of that hour's snapshots have vehicles. */
export const SERVICE_HOUR_MIN_SHARE = 0.5;
/** How far back a gap is measured (a feed silent longer is simply silent: 24 h of minutes is plenty to pass the bar). */
export const MEASURE_BACK_SEC = 24 * 3600;

/** The local hours (0-23) the feed was recording in, from listed snapshots (with vehicles only) covering its last SERVICE_HOURS_DAYS local days before `nowSec`'s local day; `minDays` of them must have it. */
export function serviceHoursFromKeys(listed: readonly ListedSnapshot[], timeZone: string, nowSec: number, minDays = SERVICE_HOURS_MIN_DAYS): boolean[] {
  const today = localDate(nowSec * 1000, timeZone);
  const days = new Set(Array.from({ length: SERVICE_HOURS_DAYS }, (_, i) => daysAfter(today, -(i + 1))));
  const counts = new Map<string, { all: number; withVehicles: number }>();
  for (const o of listed) {
    const sec = keySec(o.key);
    if (!Number.isFinite(sec)) continue;
    const day = localDate(sec * 1000, timeZone);
    if (!days.has(day)) continue;
    const k = `${localHour(sec * 1000, timeZone)}|${day}`;
    const c = counts.get(k) ?? counts.set(k, { all: 0, withVehicles: 0 }).get(k)!;
    c.all++;
    if (hasVehicles(o)) c.withVehicles++;
  }
  const last = listed.reduce((max, o) => (hasVehicles(o) && keySec(o.key) > max ? keySec(o.key) : max), -Infinity);
  const hourKey = (day: string, hour: number) => `${day}|${String(hour).padStart(2, '0')}`;
  const stoppedIn = Number.isFinite(last) ? hourKey(localDate(last * 1000, timeZone), localHour(last * 1000, timeZone)) : '';
  const seen = new Map<number, Set<string>>();
  for (const [k, c] of counts) {
    if (c.withVehicles < SERVICE_HOUR_MIN_SHARE * c.all) continue;
    const [hour, day] = k.split('|');
    (seen.get(Number(hour)) ?? seen.set(Number(hour), new Set()).get(Number(hour))!).add(day);
  }
  return Array.from({ length: 24 }, (_, h) => {
    const known = [...days].filter(day => hourKey(day, h) < stoppedIn).length;
    return (seen.get(h)?.size ?? 0) >= Math.min(minDays, known);
  });
}

/** Seconds of the gap from `newestSec` (null: nothing found) to `nowSec` that fall in service hours, to the minute; with `runs`, only those when a trip runs. */
export function inServiceGapSec(newestSec: number | null, nowSec: number, timeZone: string, serviceHours: readonly boolean[], runs: (sec: number) => boolean = () => true): number {
  const start = Math.max(newestSec ?? 0, nowSec - MEASURE_BACK_SEC);
  let total = 0;
  for (let t = Math.floor(start / 60) * 60; t < nowSec; t += 60) {
    const from = Math.max(t, start), to = Math.min(t + 60, nowSec);
    if (serviceHours[localHour((t + 30) * 1000, timeZone)] && runs(t + 30)) total += to - from;
  }
  return total;
}

export interface RecorderFeedState { slug: string; newestSec: number | null; timeZone: string; serviceHours: readonly boolean[]; /** Whether the timetable has a trip running then; left out until it's read. */ runs?: (sec: number) => boolean }

/** The slugs silent for RECORDER_SILENT_SEC or more inside service hours. */
export function silentFeeds(feeds: readonly RecorderFeedState[], nowSec: number): string[] {
  return feeds.filter(f => inServiceGapSec(f.newestSec, nowSec, f.timeZone, f.serviceHours, f.runs) >= RECORDER_SILENT_SEC).map(f => f.slug);
}

/** The log line (a count only, never a slug or agency name, #1811: the public repo's logs). */
export const silentReason = (count: number): string =>
  `${count} Live recorder feed${count === 1 ? ' has' : 's have'} recorded nothing for 2 hours in service hours`;

/** The log line for quiet feeds whose timetable has no trips then (CIV-7544): a count only, as silentReason. */
export const noServiceLine = (count: number): string =>
  `${count} Live recorder feed${count === 1 ? ' is' : 's are'} quiet with no service in the timetable, so not reported`;

/** Ryan's clock for the issue's times (Toronto time). */
const ISSUE_TIME_ZONE = 'America/Toronto';

/** When a feed last recorded a vehicle, in Toronto time ("Dec 16, 1:12 AM"), or that none was found in the days listed. */
export function lastRecordedText(newestSec: number | null): string {
  if (newestSec == null) return 'no vehicle in the last 2 days';
  const when = new Date(newestSec * 1000).toLocaleString('en-US', { timeZone: ISSUE_TIME_ZONE, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return `last recorded a vehicle ${when} Toronto time`;
}

/**
 * CIV-6238: the issue line, which names each silent feed and when it last recorded a vehicle. The issue lives in the private
 * Atlas-Internal repo; the public run log keeps silentReason's count only (#1811).
 */
export const silentIssueReason = (feeds: ReadonlyArray<{ slug: string; newestSec: number | null }>): string =>
  `${silentReason(feeds.length)}: ${feeds.map(f => `${f.slug} (${lastRecordedText(f.newestSec)})`).join(', ')}`;
