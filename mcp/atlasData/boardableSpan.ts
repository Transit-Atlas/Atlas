/**
 * CIV-7740: a line's first and last trips are ones people can board. The rows it is read from can name a time a bus only gets in (TTC 507
 * on weekends: 10:20 PM, though the last streetcar leaves at 10:05) or a trip that takes no riders (Windsor 1C on Saturday: 8:36 PM, not 7:24).
 * Both are when a trip leaves the first stop people can board it at: no stop is named beside them, so a time further along would make someone
 * at the start of the line miss it (REM A1 on Saturday: 1:26 AM, not the 1:44 its last train leaves the ninth stop at; Strategy, 2026-12-27).
 */
import { MCP_ANSWER_NOTES } from '../answerNotes';
import { MINUTES_PER_DAY } from '../../shared/rules/periods';
import { nightStartsAfter } from '../../shared/nightStarts';
import { dayFirstAfterNightTail } from '../../shared/timetable';
import type { ShorterTrip } from '../../shared/mcpStore';
import type { BoardableTrip } from '../tripData';
import { exactFirstMinutes, serviceClock, serviceClockMinutes } from './serviceSpan';

/** The minute a time is given as: the TTC's times carry seconds (Line 1 on Sunday leaves at 7:50:30 and reads 7:51). */
const said = (minutes: number): number => serviceClockMinutes(serviceClock(minutes)) ?? Math.floor(minutes);

interface Span { first: string | null; last: string | null; shorterTripsFirst?: ShorterTrip[]; firstIsShort?: string; lastIsShort?: string }

/**
 * `beforeStarts`: when each direction's trips set off the day before.
 * CIV-7752: a last after midnight is this night's own, never the night before's (CTA 12 on Saturday: 1:18 AM, not 1:22) nor a bus of the next morning
 * (CTA 169 on weekdays: 9:50 PM, not 3:40 AM). `saturday`: Saturday's, where a weekday's last is in neither (Pace 392: 3:50 AM). `nextDay`: the next day's trips, whose first hours are the rest of this night (Sunday night's are the weekday file's).
 * `runs`: when every trip of the route runs that day. A time none of them is running at is another weekday's bus, which the timetable's one
 * date doesn't hold, so it stays (Kenosha's school trips: 4:02 PM, an hour later than on the Friday the timetable reads).
 * `noDirections` (CIV-7014): the answer lists no directions, so nothing else names a bus before the first given (earlierUnsaid).
 */
/** The day's own early trips that end the night before (CIV-7752: NJ Transit 139 on Sunday: 2:07 AM), each direction's by itself, by the longer quiet in its own trips where the day before can't tell; null where all are. */
function tripsOfNightBefore(list: readonly BoardableTrip[], beforeStarts: ReadonlyMap<number, readonly number[]> | null, given: number | null): Set<BoardableTrip> | null {
  if (!beforeStarts) return null;
  const out = new Set<BoardableTrip>();
  for (const dir of new Set(list.map(t => t.dir))) {
    const own = list.filter(t => t.dir === dir), night = nightStartsAfter(beforeStarts.get(dir) ?? [], own.map(t => t.start));
    // A quiet after the first given is a morning gap (NJ Transit 501 on Saturday: 4:30 AM, then nothing from 6:30 to 8:21).
    const cut = night ? null : dayFirstAfterNightTail(own.map(t => t.start));
    const morning = cut != null && cut < MINUTES_PER_DAY / 2 && (given == null || own.every(t => t.start >= cut || t.start < given)) ? cut : -Infinity;
    for (const t of own) if (night ? night.includes(t.start + MINUTES_PER_DAY) : t.start < morning) out.add(t);
  }
  return out.size < list.length ? out : null;
}

/** When this night's last bus sets off, the latest of its directions'; null where a direction's night can't be told from the next morning, or the day has no evening. */
function nightEnd(day: readonly BoardableTrip[], nextDay: readonly BoardableTrip[]): number | null {
  const ends = [...new Set(day.map(t => t.dir))].map(dir => {
    const own = day.filter(t => t.dir === dir).map(t => t.start), night = nightStartsAfter(own, nextDay.filter(t => t.dir === dir).map(t => t.start));
    return night && Math.max(...own, ...night);
  });
  return !ends.length || ends.includes(null) || Math.max(...(ends as number[])) < MINUTES_PER_DAY / 2 ? null : said(Math.max(...(ends as number[])));
}

export function withBoardableTrips<S extends Span>(span: S, list: readonly BoardableTrip[], runs: ReadonlyArray<readonly [start: number, end: number]>, nextDay: readonly BoardableTrip[] = list, saturday: readonly BoardableTrip[] = [], beforeStarts: ReadonlyMap<number, readonly number[]> | null = null, noDirections = false): S {
  if (!list.length) return span;
  // The night before's trips written as 0:xx are the end of this day's service, never its first. A break after the first given isn't
  // the night's, though: GO 31 runs at 4 AM and again from 2:45 PM.
  const afterTail = dayFirstAfterNightTail(list.map(t => t.start)), given = exactFirstMinutes(span);
  const dayFirst = afterTail != null && afterTail < MINUTES_PER_DAY / 2 && (given == null || list.every(t => t.start >= afterTail || t.start < given)) ? afterTail : null, nightBefore = tripsOfNightBefore(list, beforeStarts, given);
  const isTail = (t: BoardableTrip) => (nightBefore ? nightBefore.has(t) : dayFirst != null && t.start < dayFirst);
  const day = list.filter(t => !isTail(t)), tail = list.filter(isTail);
  const from = (minutes: number) => (t: BoardableTrip) => said(t.start) === minutes, after = (minutes: number) => minutes - MINUTES_PER_DAY;
  const onItsWay = (minutes: number) => (t: BoardableTrip) => said(t.start) <= minutes && minutes <= Math.ceil(t.end);
  const running = (minutes: number) => runs.some(([start, end]) => [minutes, after(minutes)].some(m => Math.floor(start) <= m && m <= Math.ceil(end)));
  // A first no trip starts at is a stop further along: it goes back to when that trip starts, or on to the first people can board.
  const first = given, earliest = said(Math.min(...day.map(t => t.start)));
  const passing = first == null || day.some(from(first)) ? [] : day.filter(onItsWay(first));
  const found = passing.length ? said(Math.min(...passing.map(t => t.start))) : first != null && first < earliest && running(first) ? earliest : first;
  const unsaid = noDirections && found != null ? earlierUnsaid(day.filter(t => afterTail == null || t.start >= afterTail), found, span.shorterTripsFirst) : null, opens = unsaid?.first ?? found;
  const last = span.last == null ? null : serviceClockMinutes(span.last);
  // This night's trips: the day's own, and the early ones of the next day's timetable (this day's, written as 0:xx, where that has none).
  const early = nextDay.length ? nextDay : tail;
  const starting = (minutes: number) => [...list.filter(from(minutes)), ...nextDay.filter(from(after(minutes)))];
  // A last no trip starts at is a stop further along, or where a bus only gets in: it is when this night's last trip starts. Written after
  // midnight, that trip is among the next day's early ones (CTA 8A on weekdays: 12:20 AM, not 12:15).
  const underWay = last != null && !starting(last).length && !list.some(from(after(last))) && (running(last) || nextDay.some(onItsWay(after(last))));
  const morning = last != null && last >= MINUTES_PER_DAY ? dayFirstAfterNightTail(nextDay.map(t => t.start)) : null, night = morning != null && morning < MINUTES_PER_DAY / 2 ? morning : 0;
  const tonight = nightEnd(day, nextDay), known = last != null && [...list, ...nextDay, ...saturday].some(t => said(t.start) === after(last) || onItsWay(after(last))(t));
  // Later only from another day's file: a weekday's own holds that bus already.
  // Friday's later last bus is a weekday's too.
  const friday = saturday.length ? [...new Set(day.map(t => t.dir))].flatMap(dir => nightStartsAfter(day.filter(t => t.dir === dir).map(t => t.start), saturday.filter(t => t.dir === dir).map(t => t.start)) ?? []) : [];
  const wrongNight = last != null && tonight != null && (tonight > last ? nextDay !== list && tonight >= MINUTES_PER_DAY : tonight < last && last >= MINUTES_PER_DAY && known && !friday.some(start => said(start) === last));
  const ends = wrongNight ? tonight : underWay ? Math.max(...day.map(t => said(t.start)), ...early.filter(t => t.start < night || said(t.start) + MINUTES_PER_DAY <= last!).map(t => said(t.start) + MINUTES_PER_DAY)) : last;
  const { shorterTripsFirst, firstIsShort, lastIsShort: _last, ...rest } = span;
  // Nor is a short bus of the night before this day's (LIRR's Montauk Branch: 12:40 AM, before a first of 4:10).
  const lastNights = (minutes: number) => tail.some(from(minutes)) && !day.some(from(minutes));
  const shorter = (unsaid?.shorter ?? shorterTripsFirst)?.filter(t => { const at = serviceClockMinutes(t.leaves) ?? 0; return (opens == null || at < opens) && !lastNights(at); });
  // A sentence the rows gave can be the other direction's (London 10 on weekends: 20 stops at 6:43 AM, though a full-length bus leaves at 6:34).
  const opening = opens == null ? [] : day.filter(from(opens));
  const short = opening.some(t => t.whole) ? null : (opens == null ? null : partOnly(opening, day.filter(t => t.whole && said(t.start) > opens), 'first')) ?? (opens === first ? firstIsShort : null);
  // The buses leaving then: this day's, the next day's early ones, or this day's written as 0:xx where neither has any.
  const then = ends == null ? [] : starting(ends), closing = then.length || ends == null ? then : list.filter(from(after(ends)));
  // After midnight the next day's early trips are this night's too (the M101: 1:03 AM, all the way).
  const full = [...day.map(t => ({ ...t, end: t.start })), ...nextDay.map(t => ({ ...t, end: t.start + MINUTES_PER_DAY }))].filter(t => t.whole && ends != null && t.end < ends && said(t.end) < ends);
  const shortLast = partOnly(closing, full.map(t => ({ ...t, start: t.end })), 'last');
  return { ...rest, first: opens === first ? span.first : serviceClock(opens!), last: ends === last ? span.last : serviceClock(ends!),
    ...(shorter?.length ? { shorterTripsFirst: shorter } : {}), ...(short ? { firstIsShort: short } : {}), ...(shortLast ? { lastIsShort: shortLast } : {}) } as S;
}

/**
 * CIV-7014: the first and the shorter trips before it where a bus leaves before the first given and nothing says so; null where none does. One long
 * enough to run the whole route is the first (Yakima 3 on Saturday: 8:45 AM, not 2:15 PM); shorter ones are named before it (Kingston 31: 5:55 AM,
 * before 6:30). Where the first given is a short one too, the earliest is the first if the answer can say it runs only part of the route (West
 * Kootenay 31 on Saturday: 8:57 AM, not 9:49); a short branch's bus can't be, so it is named (Cornwall 8 on weekdays: 6:11 AM, before 6:45). A first
 * no trip here leaves at is another weekday's, and stays (CCTA 349 leaves once a day, at 3 PM but on Wednesdays, the day read: 2 PM). `day` holds
 * no bus that may end the night before, also where the day starts after noon (Clemson TL-24 on Saturday: 5 PM, not 12 AM).
 */
function earlierUnsaid(day: readonly BoardableTrip[], first: number, listed: readonly ShorterTrip[] = []): { first: number; shorter: ShorterTrip[] } | null {
  const before = day.filter(t => said(t.start) < first).sort((a, b) => a.start - b.start), isListed = (t: BoardableTrip) => listed.some(l => l.leaves === serviceClock(t.start));
  const given = day.filter(t => said(t.start) === first);
  if (!before.length || !given.length || isListed(before[0])) return null;
  const saidShort = before[0].part && !given.some(t => t.whole) && day.some(t => t.whole);
  const opening = before.find(t => t.whole) ?? (saidShort ? before[0] : null), opens = opening ? said(opening.start) : first;
  // A trip the timetable lists twice is named once (Dutchess B MS: 5:15 AM, under two services).
  const shorter = before.filter(t => said(t.start) < opens).map(t => ({ leaves: serviceClock(t.start), stops: t.stops }));
  return { first: opens, shorter: shorter.filter((t, i) => shorter.findIndex(o => o.leaves === t.leaves && o.stops === t.stops) === i) };
}

/** The words for a first or last bus that runs only part of the route, where every bus leaving then does, with the nearest one that runs all of it. */
function partOnly(then: readonly BoardableTrip[], whole: readonly BoardableTrip[], which: 'first' | 'last'): string | null {
  if (!then.length || !whole.length || !then.every(t => t.part)) return null;
  const stops = Math.max(...then.map(t => t.stops)), starts = whole.map(t => t.start);
  return which === 'first' ? MCP_ANSWER_NOTES.firstIsShort(stops, serviceClock(Math.min(...starts))) : MCP_ANSWER_NOTES.lastIsShort(stops, serviceClock(Math.max(...starts)));
}
