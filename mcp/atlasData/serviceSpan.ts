/**
 * CIV-5614: a route's service span (first and last trips, breaks) and the clock words it is said in, apart from figures.ts so
 * cardLines.ts can read them without an import cycle (figures.ts reads cardLines.ts for the card's lines).
 */
import { clockTime, hourRange } from '../../shared/timeText';
import { routeRuns } from '../../shared/routeRuns';
import type { PeriodKey } from '../../shared/config';
import { MINUTES_PER_DAY, PERIOD_MINUTES, SPARKLINE_START_HOUR, isHourInPeriod } from '../../shared/rules/periods';
import { nightGradeOf, runsThroughNight } from './night';
import type { RouteRows } from './routes';
import { cardRows } from './cardRows';
import type { ShorterTrip } from '../../shared/mcpStore';

/** The first and last departures of the day, and any break inside it, as clock times. */
/** A clock time in the service day, said as a rider hears it: a trip at 28:23 leaves at 4:23 AM after midnight (CIV-1840: the 329's last trip read as before its first). */
/** The words a time past the service day's midnight carries ("1:16 AM (after midnight)"). */
export const AFTER_MIDNIGHT = ' (after midnight)';
/** One service-day hour as a range, marked as serviceClock marks a time past midnight ("2–3 AM (after midnight)"), so the night's hours aren't read as the day's own early hours (#1629). */
export const serviceHourRange = (h: number) => `${hourRange(h, h + 1)}${h >= 24 ? AFTER_MIDNIGHT : ''}`;
export const serviceClock = (minutes: number) => `${clockTime(minutes)}${minutes >= MINUTES_PER_DAY ? AFTER_MIDNIGHT : ''}`;

const DURING_HOUR = 'during the ';
/** Atlas-Internal#1581: a service span's first trip in minutes where it is an exact time (withTimetableFirst's), else null ("during the 5 AM hour"). */
export const exactFirstMinutes = (span: { first?: string | null } | null | undefined): number | null =>
  span?.first == null || span.first.startsWith(DURING_HOUR) ? null : serviceClockMinutes(span.first);
const duringHour = (h: number) => `${DURING_HOUR}${clockTime(h * 60)} hour${h >= 24 ? ' after midnight' : ''}`;

/** The minutes a serviceClock text names ("4:30 AM", "12:17 AM (after midnight)"), or null for other text. */
export function serviceClockMinutes(text: string): number | null {
  const m = /^(\d{1,2})(?::(\d{2}))? (AM|PM)( \(after midnight\))?$/.exec(text);
  if (!m) return null;
  const h = (Number(m[1]) % 12) + (m[3] === 'PM' ? 12 : 0);
  return h * 60 + Number(m[2] ?? 0) + (m[4] ? MINUTES_PER_DAY : 0);
}

/** CIV-5339: the minutes a span's "during the 5 AM hour" text (or "... hour after midnight") starts at, or null for a time it can't read. */
const duringHourMinutes = (text: string): number | null => {
  const hour = serviceClockMinutes(text.slice(DURING_HOUR.length).replace(/ hour( after midnight)?$/, ''));
  return hour == null ? null : hour + (text.endsWith(' after midnight') ? MINUTES_PER_DAY : 0);
};

/**
 * CIV-3571 (#2044): a route's span with its first trip's real time from the published timetable. Atlas's route figures
 * read a 5 AM to 5 AM day, so a trip before 5 AM is outside them: the first read "during the 5 AM hour" (Pittsburgh
 * Regional Transit 1 leaves at 4:30 AM), or the day's later trips only (CIV-3629, #2050: Mason Transit 21's 3:25 AM
 * trip, read as "first 4 PM"). `first` is the timetable's first departure (firstDepartureOf); it replaces an hour-only
 * first, or an exact one when it is earlier and before the 5 AM day start. Null leaves the span as it is.
 */
export function withTimetableFirst<S extends { first: string | null }>(span: S | null, first: number | null, mayBeNightTail = false, dayFirst: number | null = null): S | null {
  if (!span || first == null) return span;
  // CIV-3935 (#2145): where the first start is the night before's tail (CTA Brown's 0:00, read as "12 AM"), the day's own
  // first start after it (dayFirstStartOf) stands in, when it comes no later than the hour the route figures start in.
  if (mayBeNightTail && dayFirst != null && span.first?.startsWith(DURING_HOUR)) {
    const hourStart = duringHourMinutes(span.first);
    if (hourStart != null && dayFirst < hourStart + 60) return { ...span, first: serviceClock(dayFirst) };
  }
  const given = exactFirstMinutes(span);
  // An exact first is replaced only by a trip before Atlas's day start, the part of the day the route figures can't see,
  // and not by the night before's after-midnight trips written as 0:xx (firstStartMayBeNightTail).
  if (span.first != null && !span.first.startsWith(DURING_HOUR) && (given == null || first >= given || first >= SPARKLINE_START_HOUR * 60 || mayBeNightTail)) return span;
  return { ...span, first: serviceClock(first) };
}

/** What a span says of short buses: those before its first full-route bus, or that its first is one itself (CIV-6970). */
interface ShortFirstFields { shorterTripsFirst?: ShorterTrip[]; firstIsShort?: string; lastIsShort?: string }

/** CIV-6783: the shorter buses before a first full-route bus, as every tool names them. */
export const shorterTrips = (list: ReadonlyArray<{ start: number; stops: number }> | undefined): { shorterTripsFirst?: ShorterTrip[] } =>
  list?.length ? { shorterTripsFirst: list.map(t => ({ leaves: serviceClock(t.start), stops: t.stops })) } : {};
/** CIV-6783: a span's shorter buses for a tool that lists first and last on the row itself. */
export const shorterTripsOf = (span: ShortFirstFields | null | undefined): ShortFirstFields => ({
  ...(span?.shorterTripsFirst ? { shorterTripsFirst: span.shorterTripsFirst } : {}), ...(span?.firstIsShort ? { firstIsShort: span.firstIsShort } : {}), ...(span?.lastIsShort ? { lastIsShort: span.lastIsShort } : {}),
});
/** These starts without those from 2 AM on that come before the first, or the first shorter trip, a span gives: it left them out as the night before's (CIV-7752). */
export function startsOfDay(starts: readonly number[], span: ({ first: string | null } & ShortFirstFields) | null | undefined): number[] {
  const first = exactFirstMinutes(span), from = first == null ? -Infinity : Math.min(first, ...(span?.shorterTripsFirst ?? []).flatMap(t => serviceClockMinutes(t.leaves) ?? []));
  return starts.filter(t => t < PERIOD_MINUTES.overnight.start - MINUTES_PER_DAY || Math.floor(t) >= from);
}
/** A line's span beside its directions': the shorter trips are listed there, and a short first a direction already says isn't said twice. `directions` are the ones the answer gives, or it is never said (TransLink 008). */
export const withoutListedTrips = <S extends { first: string | null } & ShortFirstFields>(span: S, directions: ReadonlyArray<{ firstIsShort?: string }>): Omit<S, 'shorterTripsFirst'> => {
  const { shorterTripsFirst: _shorter, firstIsShort, ...rest } = span;
  return { ...rest, ...(firstIsShort && !directions.some(d => d.firstIsShort === firstIsShort) ? { firstIsShort } : {}) } as Omit<S, 'shorterTripsFirst'>;
};

/** CIV-6956: a span that starts at a later first bus: a break that began before it is no longer one. */
export const spanFrom = <S extends { first: string | null; breaks?: string[] }>(span: S, first: number): S =>
  ({ ...span, first: serviceClock(first), ...(span.breaks ? { breaks: span.breaks.filter(b => (serviceClockMinutes(b.split('–')[0]) ?? first) >= first) } : {}) });

/** CIV-6783: a span said by the hour with its first full-route bus (fullRouteFirstsOf) in place of the hour; null where it has none, or the span has another exact first (CIV-6937: one that is that bus stays, so an earlier short trip never replaces it). */
export function withFullRouteFirst<S extends { first: string | null }>(span: S | null, fullFirst: number | null | undefined): S | null {
  return span?.first != null && fullFirst != null && (span.first.startsWith(DURING_HOUR) || span.first === serviceClock(fullFirst)) ? { ...span, first: serviceClock(fullFirst) } : null;
}

/**
 * Atlas-Internal#1653 (CIV-5380): a line's first trip from its directions' own firsts (directionSpansFor), where one is earlier:
 * GO Barrie on a Saturday read "first 3:17 PM", a time at a stop along the line, beside its southbound's 2:05 PM from Allandale
 * Waterfront. An hour-only first ("during the 3 PM hour") is replaced by a direction's exact first before that hour ends.
 * CIV-6783: a line read at its first full-route bus (`fullLine`) keeps it: an earlier direction first is then a short trip (TTC 154, Sunday).
 */
export function withDirectionFirsts<S extends { first: string | null }>(span: S | null, directions: ReadonlyArray<{ first: string | null }>, fullLine?: number | null): S | null {
  if (span && fullLine != null && span.first === serviceClock(fullLine)) return span;
  const exact = directions.map(d => exactFirstMinutes(d)).filter((t): t is number => t != null);
  if (!span || !exact.length) return span;
  const earliest = Math.min(...exact);
  const during = span.first?.startsWith(DURING_HOUR) ?? false;
  const hour = during ? serviceClockMinutes(span.first!.slice(DURING_HOUR.length).replace(/ hour( after midnight)?$/, '')) : null;
  const given = during ? (hour == null ? null : hour + (span.first!.endsWith(' after midnight') ? MINUTES_PER_DAY : 0) + 60) : span.first == null ? null : serviceClockMinutes(span.first);
  if (span.first != null && (given == null || earliest >= given)) return span;
  return { ...span, first: serviceClock(earliest) };
}

/**
 * CIV-5164 (Atlas-Internal#1595): a span's last trip from the published timetable, the last start of the day, where it is later
 * than the one the route figures read (King County E Line weekday southbound: its rows stop counting at 8 PM, while its trips run
 * until 3:52 AM, the last one passing 100th St at 4:09 AM). A last said by the hour is replaced by a start in or after that hour.
 * Night-before starts written as 0:xx are earlier than any last, so they never stand in.
 */
export function withTimetableLast<S extends { last: string | null }>(span: S | null, last: number | null): S | null {
  if (!span || span.last == null || last == null) return span;
  const during = span.last.startsWith(DURING_HOUR);
  const given = during ? duringHourMinutes(span.last) : serviceClockMinutes(span.last);
  if (given == null || (during ? last < given : last <= given)) return span;
  return { ...span, last: serviceClock(last) };
}

export function serviceSpan(r: RouteRows) {
  const runs = routeRuns(r.rows as never, undefined);
  if (!runs) return null;
  // #1867: a route that runs through the night (the Night Service verdict) has no first or last trip of the day. Its first
  // and last counted hours are only the edges of Atlas's day window (RTC's Red Line, every 30 min from 2 AM, read "first
  // during the 5 AM hour"), so neither is given: allNightService says it runs all night instead.
  const allNight = runsThroughNight(nightGradeOf(r.rows));
  return {
    first: allNight ? null : runs.first != null ? serviceClock(runs.first) : runs.hours.length ? duringHour(runs.hours[0]) : null,
    last: allNight ? null : runs.last != null ? serviceClock(runs.last) : runs.hours.length ? duringHour(runs.hours[runs.hours.length - 1]) : null,
    breaks: lineBreaks(r.rows, runs.gaps ?? []).map(([a, b]) => `${serviceClock(a)}–${serviceClock(b)}`),
  };
}

/**
 * CIV-4985 (Atlas-Internal #1540): a whole-line break is given only where every direction has a break of its own at that
 * time. The West Coast Express runs west in the morning and east in the afternoon: no trip of either runs 8:40 AM-3:50 PM,
 * but neither direction breaks, so the line has no break; each direction's own breaks are in its directionSpans line.
 */
function lineBreaks(rows: RouteRows['rows'], gaps: ReadonlyArray<[number, number]>): Array<[number, number]> {
  if (!gaps.length) return [];
  const feats = cardRows(rows);
  const dirs = [...new Set(feats.map(p => Number(p.directionId ?? 0)))];
  if (dirs.length < 2) return [...gaps];
  const own = dirs.map(d => routeRuns(feats.filter(p => Number(p.directionId ?? 0) === d) as never, undefined)?.gaps ?? []);
  return gaps.filter(([a, b]) => own.every(dirGaps => dirGaps.some(([c, d]) => c < b && d > a)));
}

/**
 * The timetable's starts in a part of the day at their clock time, for the ones boardingIn leaves out: the next morning's in Overnight,
 * and a night route's written past 6 AM of the next day (TTC 301's 6:08 AM, as 30:08). Null without the timetable's starts.
 */
export const nextMorningStarts = (tripStarts: readonly number[] | null, period: PeriodKey): number[] | null =>
  !tripStarts?.length ? null : tripStarts.map(t => t % MINUTES_PER_DAY).filter(t => isHourInPeriod(Math.floor(t / 60), period));
