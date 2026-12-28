/**
 * CIV-7740: a line's first and last trips are ones people can board. The rows it is read from can name a time a bus only gets in (TTC 507
 * on weekends: 10:20 PM, though the last streetcar leaves at 10:05) or a trip that takes no riders (Windsor 1C on Saturday: 8:36 PM, not 7:24).
 */
import { MCP_ANSWER_NOTES } from '../answerNotes';
import { MINUTES_PER_DAY } from '../../shared/rules/periods';
import { dayFirstAfterNightTail } from '../../shared/timetable';
import type { ShorterTrip } from '../../shared/mcpStore';
import type { BoardableTrip } from '../tripData';
import { exactFirstMinutes, serviceClock, serviceClockMinutes } from './serviceSpan';

/** The minute a time is given as: the TTC's times carry seconds (Line 1 on Sunday leaves at 7:50:30 and reads 7:51). */
const said = (minutes: number): number => serviceClockMinutes(serviceClock(minutes)) ?? Math.floor(minutes);

interface Span { first: string | null; last: string | null; shorterTripsFirst?: ShorterTrip[]; firstIsShort?: string; lastIsShort?: string }

/**
 * `nextDay`: the next day's trips, whose first hours are the rest of this night (Sunday night's are the weekday file's).
 * `runs`: when every trip of the route runs that day. A time none of them is running at is another weekday's bus, which the timetable's one
 * date doesn't hold, so it stays (Kenosha's school trips: 4:02 PM, an hour later than on the Friday the timetable reads).
 */
export function withBoardableTrips<S extends Span>(span: S, list: readonly BoardableTrip[], runs: ReadonlyArray<readonly [start: number, end: number]>, nextDay: readonly BoardableTrip[] = list): S {
  if (!list.length) return span;
  // The night before's trips written as 0:xx are the end of this day's service, never its first. A break after the first given isn't
  // the night's, though: GO 31 runs at 4 AM and again from 2:45 PM.
  const afterTail = dayFirstAfterNightTail(list.map(t => t.start)), given = exactFirstMinutes(span);
  const dayFirst = afterTail != null && afterTail < MINUTES_PER_DAY / 2 && (given == null || list.every(t => t.start >= afterTail || t.start < given)) ? afterTail : null, isTail = (t: BoardableTrip) => dayFirst != null && t.start < dayFirst;
  const day = list.filter(t => !isTail(t)), tail = list.filter(isTail);
  const at = (minutes: number) => (t: BoardableTrip) => t.leaves.some(m => said(m) === minutes);
  const running = (minutes: number) => runs.some(([start, end]) => [minutes, minutes - MINUTES_PER_DAY].some(m => Math.floor(start) <= m && m <= Math.ceil(end)));
  const first = given, earliest = said(Math.min(...day.map(t => t.start)));
  const opens = first != null && first < earliest && !day.some(at(first)) && running(first) ? earliest : first;
  const last = span.last == null ? null : serviceClockMinutes(span.last);
  // A last after midnight can be a trip the file writes as 0:xx.
  const nightTrips = last != null && last >= MINUTES_PER_DAY ? list.filter(at(last - MINUTES_PER_DAY)) : [];
  const latest = said(Math.max(...day.map(t => t.start), ...tail.map(t => t.start + MINUTES_PER_DAY)));
  const ends = last != null && last > latest && !nightTrips.length && !list.some(at(last)) && running(last) ? latest : last;
  const { shorterTripsFirst, firstIsShort, lastIsShort: _last, ...rest } = span;
  const shorter = opens == null ? shorterTripsFirst : shorterTripsFirst?.filter(t => (serviceClockMinutes(t.leaves) ?? 0) < opens);
  // A sentence the rows gave can be the other direction's (London 10 on weekends: 20 stops at 6:43 AM, though a full-length bus leaves at 6:34).
  const opening = opens == null ? [] : day.filter(at(opens));
  const short = opening.some(t => t.whole) ? null : (opens == null ? null : partOnly(opening, day.filter(t => t.whole && said(t.start) > opens), 'first')) ?? (opens === first ? firstIsShort : null);
  // The buses leaving then: this day's, the next day's early ones, or this day's written as 0:xx where neither has any.
  const then = ends == null ? [] : [...list.filter(at(ends)), ...nextDay.filter(at(ends - MINUTES_PER_DAY))], closing = then.length || ends == null ? then : list.filter(at(ends - MINUTES_PER_DAY));
  // After midnight the next day's early trips are this night's too (the M101: 1:03 AM, all the way).
  const full = [...day.map(t => ({ ...t, end: t.start })), ...nextDay.map(t => ({ ...t, end: t.start + MINUTES_PER_DAY }))].filter(t => t.whole && ends != null && t.end < ends && said(t.end) < ends);
  const shortLast = partOnly(closing, full.map(t => ({ ...t, start: t.end })), 'last');
  return { ...rest, first: opens === first ? span.first : serviceClock(opens!), last: ends === last ? span.last : serviceClock(ends!),
    ...(shorter?.length ? { shorterTripsFirst: shorter } : {}), ...(short ? { firstIsShort: short } : {}), ...(shortLast ? { lastIsShort: shortLast } : {}) } as S;
}

/** The words for a first or last bus that runs only part of the route, where every bus leaving then does, with the nearest one that runs all of it. */
function partOnly(then: readonly BoardableTrip[], whole: readonly BoardableTrip[], which: 'first' | 'last'): string | null {
  if (!then.length || !whole.length || !then.every(t => t.part)) return null;
  const stops = Math.max(...then.map(t => t.stops)), starts = whole.map(t => t.start);
  return which === 'first' ? MCP_ANSWER_NOTES.firstIsShort(stops, serviceClock(Math.min(...starts))) : MCP_ANSWER_NOTES.lastIsShort(stops, serviceClock(Math.max(...starts)));
}
