/**
 * "Now" for the schedule tools (#1627): the agency's local time, the day type and the Atlas period that time falls in, so
 * an assistant asked about "right now" passes "now" instead of guessing the period. Pure (no files, no network): the
 * hosted Worker uses it too. ATLAS_MCP_NOW_AT (unix seconds) fixes the clock for tests and checks.
 */
import { PERIOD_KEYS, type PeriodKey, periodWithHours } from '../shared/config';
import { clockTime } from '../shared/timeText';
import { dayTypeOfDow, type DayType } from '../shared/rules/days';
import { periodKeyForHour } from '../shared/rules/periods';
import { LIVE_AGENCY_TIMEZONES } from '../shared/livePollingConfig';

export interface NowInfo {
  day: DayType;
  period: PeriodKey;
  /** Minutes after the service day's midnight, as the schedule writes them (1:30 AM after a weekday is 25:30). */
  minutes: number;
  timeZone: string;
  /** What was used, in words: "Weekday, Midday (9 AM–3 PM): it's 1:40 PM Tue in America/Toronto". */
  used: string;
  /** The period after this one, for "no scheduled service now". */
  next: { day: DayType; period: PeriodKey; label: string };
  holidays: string;
  /**
   * CIV-5925 (Atlas-Internal#1789): before 6 AM, the calendar day whose own service has already begun (Monday at 5:47 AM:
   * the Weekday file's 504 runs from 4:03 AM), while "now" is still the previous day's Overnight by the service-day rule.
   */
  newDay?: DayType;
}

const env = () => (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
/** The clock in milliseconds: ATLAS_MCP_NOW_AT (unix seconds) when set, else the real time. */
export const nowMs = () => (env().ATLAS_MCP_NOW_AT ? Number(env().ATLAS_MCP_NOW_AT) * 1000 : Date.now());
/**
 * Atlas-Internal#1603: today's date (YYYY-MM-DD) for schedule end-date wording ("ends tomorrow", the 7-day warning,
 * ended schedules): ATLAS_MCP_TODAY when set (the MCP gate sets its snapshot's rolledAt, so pins don't drift by day),
 * else the clock above. With a time zone it is that zone's date, as the site reads each agency's own local date
 * (shared/feedAvailability agencyTodayYmd); with none it stays the UTC date, for answers naming no one agency.
 */
export const todayIso = (timeZone?: string | null, ms = nowMs()): string => {
  const fixed = env().ATLAS_MCP_TODAY;
  if (fixed) return fixed;
  if (!timeZone) return new Date(ms).toISOString().slice(0, 10);
  // Built from parts, not a locale's short-date order: the same YYYY-MM-DD on every runtime.
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(ms).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};

/** An agency's own today, from its catalog time zone, else the Live table's (the same fallback agencyNow reads). */
export const agencyTodayIso = (slug?: string | null, timeZone?: string | null, ms?: number): string =>
  todayIso(timeZone || (slug ? LIVE_AGENCY_TIMEZONES[slug] : null), ms);

/** True when a period or time argument asks for "now". */
export const isNow = (v: unknown) => typeof v === 'string' && /^\s*(now|right now|currently)\s*$/i.test(v);

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export { serviceDayOf } from '../shared/serviceDay';
import { serviceDayOf } from '../shared/serviceDay';

/**
 * The agency's "now". The time zone is the agency's own (config/agencies/<slug>.json, from its feed), else Live's table;
 * none at all throws, so an answer never uses the wrong clock. Before 6 AM counts as the previous day's service (the late
 * and overnight periods run to 6 AM, as the schedule writes 25:00 and later), so 1 AM Saturday is Friday's Weekday late period.
 */
export function agencyNow(a: { slug: string; name: string }, timeZone: string | null | undefined, ms = nowMs()): NowInfo {
  const tz = timeZone || LIVE_AGENCY_TIMEZONES[a.slug];
  if (!tz) throw new Error(`Atlas has no time zone for ${a.name}, so it can't tell what "now" is there. Ask for a part of the day instead.`);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, weekday: 'short', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(ms)).map(p => [p.type, p.value]));
  const hour = Number(parts.hour) % 24, minute = Number(parts.minute), dow = DOW.indexOf(parts.weekday);
  const { day, afterMidnight: early } = serviceDayOf(dow, hour);
  const period = periodKeyForHour(hour)!;
  const clock = clockTime(hour * 60 + minute);
  const i = PERIOD_KEYS.indexOf(period);
  const next = i < PERIOD_KEYS.length - 1
    ? { day, period: PERIOD_KEYS[i + 1] }
    : { day: dayTypeOfDow(early ? dow : (dow + 1) % 7), period: PERIOD_KEYS[0] };
  return {
    day, period, minutes: (early ? hour + 24 : hour) * 60 + minute, timeZone: tz,
    used: `${day}, ${periodWithHours(period)}: it's ${clock} ${parts.weekday} in ${tz}${early ? `, still the previous day's service` : ''}`,
    next: { ...next, label: `${next.day}, ${periodWithHours(next.period)}` },
    holidays: "Atlas reads the day of the week only, not holidays: on a public holiday the agency may run a Sunday or holiday schedule instead.",
    ...(early ? { newDay: dayTypeOfDow(dow) } : {}),
  };
}

/**
 * CIV-5378 (Atlas-Internal#1651): an agency's time zone with its UTC offset at the server's "now" ("America/Vancouver,
 * UTC-7 now"), read from the zone database, so an assistant never names a zone or offset from memory (BC has been on UTC-7
 * all year since 2026-11-01). Empty when Atlas has no zone for the agency.
 */
export function timeZoneText(timeZone: string | null | undefined, ms = nowMs()): string {
  if (!timeZone) return '';
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(new Date(ms)).find(p => p.type === 'timeZoneName')?.value ?? '';
  const m = /^GMT(?:([+-])(\d{2}):(\d{2}))?$/.exec(name);
  if (!m) return timeZone;
  const offset = m[1] ? `UTC${m[1]}${Number(m[2])}${m[3] !== '00' ? `:${m[3]}` : ''}` : 'UTC+0';
  return `${timeZone}, ${offset} now`;
}
