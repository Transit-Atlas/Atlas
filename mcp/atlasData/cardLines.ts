import type { ShapeProperties, TimePeriod } from '../../shared/cardTypes';
import type { PeriodKey } from '../../shared/config';
import { buildDirectionGroups, type RouteCardDirectionGroup } from '../../shared/routeCardDirectionGroups';
import { buildRouteCardModel, cardGroupLines, type RouteCardModel } from '../../shared/routeCardRows';
import { labelDirectionGroups } from '../../shared/directionLabel';
import { nowDirections, type NowRouteRow } from '../../shared/liveNow';
import { routeCardDirectionOrder } from '../../shared/routeCardRoute';
import { readCardAtMapStop } from '../../shared/routeCardMapStop';
import { markTripsLeftOut } from '../../shared/tripsLeftOut';
import { keepRowsThatWouldGo } from '../../shared/routeCardKeptRows';
import { longestWaitAtLastStop, rowLongestWait } from '../../shared/rowLongestWait';
import { dirIdNum } from '../../shared/routeCardTrunk';
import { isSharedStretchLabel } from '../../shared/noticeCopy';
import { directionReadStop, directionStretch, tailStretches } from '../../shared/measuringStop';
import { firstBusNamed, headwayScheduleLine, wholeGap } from '../../shared/headwayText';
import { clockTime, timeRange } from '../../shared/timeText';
import type { TimetableStops } from './timetablePatterns';
import { directionOrigins } from '../../shared/rowOriginLabel';
import { resolveDisplayHeadsign } from '../../shared/headsignDisplay';
import { MINUTES_PER_DAY, PERIOD_KEYS, PERIOD_MINUTES, isHourInPeriod } from '../../shared/config';
import { nearMissGrace } from '../../shared/rules/frequency';
import type { FullRouteFirsts } from '../../shared/timetable';
import type { ShorterTrip } from '../../shared/mcpStore';
import { exactFirstMinutes, nextMorningStarts, serviceClock, serviceClockMinutes, serviceSpan, shorterTrips, spanFrom, withFullRouteFirst, withTimetableFirst, withTimetableLast } from './serviceSpan';
import { dayFirstAfterNightTail, startsMayBeNightTail } from '../../shared/timetable';
import { timetableBreaks } from './serviceBreaks';
import type { RouteRows } from './routes';

import { cutList } from '../listCut.js';
import { MCP_ANSWER_NOTES } from '../answerNotes';
import { leavingFor, leavingWords, type Leaving } from './departureTimes';
import { cardRows } from './cardRows';
export { cardRows };

/**
 * CIV-4792: what the card names a direction by: the agency's own words (config directionLabels, the card's routeDirectionOverrides),
 * else its line from the map's route shapes. The MCP's data holds no shapes, so a direction's line is made from its patterns' stops
 * in order (the schedule's own stop lists, as route_now's stops, shared/liveNow.ts) at their real coordinates. Both feed the card's
 * one labelling (labelDirectionGroups): no direction word is typed here.
 */
export interface CardDirectionContext { directionLabels?: Record<string, string>; /** The agency's own destination for a direction's rows (config directionHeadsigns). */ directionHeadsigns?: Record<string, string>; features?: GeoJSON.Feature[] }

/** One LineString per pattern of each direction (first stop to last, in order), with its directionId, from the rows' own stop lists. */
export function directionFeaturesFromStops(rows: readonly ShapeProperties[], stops: ReadonlyMap<string, { lat: number; lon: number }>): GeoJSON.Feature[] {
  const live = rows.filter(row => ((row as { departuresInDay?: number }).departuresInDay ?? 1) > 0);
  const placed = new Map([...stops].map(([id, s]) => [id, { name: id, lat: s.lat, lon: s.lon }]));
  return nowDirections(live as unknown as NowRouteRow[], placed, null).flatMap(d => d.patterns
    .filter(p => p.length >= 2)
    .map((p): GeoJSON.Feature => ({ type: 'Feature', properties: { directionId: d.directionId }, geometry: { type: 'LineString', coordinates: p.map(s => [s.lon, s.lat]) } })));
}

/** One direction's lines on the route card for a part of the day: the shared stretch, each branch and each short turn. */
/** A card line holding a clock time ("from 4:19 PM", "until 12:23 AM"). */
const CLOCK_IN_LINE = /\b\d{1,2}(:\d{2})? (AM|PM)\b/;

export interface CardLinesDirection { direction: string | null; lines: Array<{ label: string; value: string; /** CIV-5240: the line's longest scheduled wait in the part of the day, in minutes. */ longestWaitMinutes?: number; /** CIV-7318: where that wait is, when it isn't at the stop the line's figure is read at. */ longestWaitAt?: 'its last stop'; /** CIV-6523: the clock minutes in the line's words that Atlas worked out, from the edge that wrote them; route_frequency's note reads it and it is left out of the answer (withoutEstimates). */ estimated?: readonly number[] }>; /** #1558: the stop a line's own time ("from 4:19 PM") is read at; CIV-6947: or its schedule line's ("to 6:29 PM"). */ readAt?: string; /** Atlas-Internal#2106: the one line readAt is for, where the others can be read elsewhere. */ readAtLine?: string }

/**
 * CIV-4734 (Atlas-Internal#1507): the route card's own lines for one part of the day, per direction, from the card's one
 * model (buildRouteCardModel) and its one line reading (cardGroupLines, the one Live's Scheduled rows and the issue report
 * read), so route_frequency can't give a branch or direction figure the card doesn't (TTC 304 Sunday: each branch's own
 * "every 10 until 8:23 AM"; OC Transpo 62: the shared stretch and Tunney's Pasture lines beside the grade "Irregular").
 * Empty where the card shows no service in the period.
 */
export function cardLinesFor(r: Pick<RouteRows, 'rows'>, period: TimePeriod, context?: CardDirectionContext, nameOf?: (stopId: string) => string | null): CardLinesDirection[] {
  return withoutEstimates(cardDirectionsFor(r, period, context, nameOf).map(({ dirId: _dirId, lineStops: _lineStops, ...d }) => d));
}

/**
 * CIV-5967: a direction's first and last departures of the day at its reading stops, or null where its rows hold none. `surelyFirst`
 * is false where a row counts a trip in an hour before `first`, so nothing is called the day's first on it. `firstStop` and `lastStop`
 * are the stops those two times are read at (CIV-6947).
 * CIV-7530: a stretch with a last and no first is one with a bus before the day's hours. Its last counts like any other, and the direction
 * already runs when any part starts, unless that stretch's day only starts after another's first: its early bus was the night before's (CTA 21's
 * branch on Sunday, 12:20 AM and then 9:02; the route starts at 6:12). CTA 28's weekday evening read "to 7:02 PM", a branch's last; buses run to 12:42 AM.
 * `untilMorning`: such a stretch still has buses after 2 AM, so its next ones may follow the same night (CTA 9 runs all night, its day ending at
 * 4:52 AM): the overnight part then names no last bus. Only with a bus in the hour before 6 AM: TTC 352's last to Sunnybrook leaves about 4:55 AM.
 */
function directionDay(rows: RouteRows['rows'], dirId: string | number): { first: number; last: number; surelyFirst: boolean; firstStop?: string; lastStop?: string; untilMorning?: boolean; laterFirst?: number } | null {
  const own = cardRows(rows).filter(p => dirIdNum(p.directionId as string | number | null | undefined) === dirIdNum(dirId));
  const stretches = own.flatMap(p => [directionStretch(p), ...tailStretches(p)]).filter(s => s != null);
  // Hours before the Overnight part starts are the night before's last trips, not this day's first.
  const nightEnds = (PERIOD_MINUTES.overnight.start % MINUTES_PER_DAY) / 60;
  const dayHours = (rowsOf: ReadonlyArray<{ departuresByHour?: Record<string, number> | null }>) => rowsOf.flatMap(s => Object.entries(s.departuresByHour ?? {})).filter(([h, n]) => n > 0 && Number(h) >= nightEnds).map(([h]) => Number(h));
  // A last between 11 PM and midnight on a stretch with no first saved may only be where the file's day ends (the Staten Island
  // Ferry's read 11:55 PM and Clemson's football shuttles' 11:49, and both run all night), so it isn't taken as the last bus.
  const lastOf = (s: (typeof stretches)[number]) => (s.span?.last != null && !(s.span.first == null && s.span.last >= PERIOD_MINUTES.late.start && s.span.last < MINUTES_PER_DAY) ? s.span.last : null);
  const spans = stretches.flatMap(s => { const at = lastOf(s); return at != null ? [{ first: s.span!.first ?? 0, last: at, stop: s.refStop ?? undefined }] : []; });
  if (!spans.length) return null;
  const known = Math.min(...spans.filter(s => s.first > 0).map(s => s.first)), latest = Math.max(...spans.map(s => s.last));
  // Nor is a branch's earlier last, then: MiWay 14 runs to 11:25 PM, and its branch's 6:23 PM is no end of service.
  const last = stretches.some(s => lastOf(s) == null && (s.span?.last ?? 0) > latest) ? Infinity : latest;
  const runsAlready = (s: (typeof stretches)[number]) => { const at = dayHours([s]); return s.span?.last != null && s.span.first == null && !(at.length && Math.min(...at) >= Math.floor(known / 60)); };
  const first = !Number.isFinite(known) || stretches.some(runsAlready) ? 0 : known;
  const hours = dayHours([...own, ...stretches]);
  const beforeMorning = PERIOD_MINUTES.overnight.end / 60 - 1;
  const untilMorning = spans.some(s => s.first === 0 && s.last > PERIOD_MINUTES.overnight.start) && hours.some(h => h === beforeMorning || h === beforeMorning - MINUTES_PER_DAY / 60);
  return { first, last, ...(untilMorning ? { untilMorning } : {}), ...(first === 0 && Number.isFinite(known) ? { laterFirst: known } : {}), surelyFirst: first > 0 && hours.every(h => h >= Math.floor(first / 60)), firstStop: first > 0 ? spans.find(s => s.first === first)?.stop : undefined, lastStop: spans.find(s => s.last === last)?.stop };
}

/**
 * CIV-6963 (Atlas-Internal#2163): directionDay for a shared stretch's line: its first and last are the stretch's own, at the stop its
 * frequency is read at, never a branch's tail (Centro Sy 68 weekday evening: 10:27 PM at E Fayette St & Irving Ave, not 10:39 at a stop
 * only the 168 serves). Nor is a branch's last bus the stretch's (Bee-Line 2 weekday evening said to 7:51 PM; the
 * stretch runs to 11:12). A stretch with no exact last keeps the direction's.
 */
function stretchDay(rows: RouteRows['rows'], dirId: string | number): ReturnType<typeof directionDay> {
  const day = directionDay(rows, dirId);
  const main = cardRows(rows).filter(p => dirIdNum(p.directionId as string | number | null | undefined) === dirIdNum(dirId)).map(p => directionStretch(p)).find(s => s != null);
  const { first, last } = main?.span ?? {}, stop = main?.refStop ?? undefined;
  if (first == null && last == null) return day;
  // No first beside a last means its first bus leaves before the day's hours: the stretch already runs when any part starts
  // (Maryland 81 on Sunday read "from 8:16 AM", a branch's first; the stretch runs from 4:09).
  const start = first != null ? { first, firstStop: stop, surelyFirst: !!day?.surelyFirst && first === day.first } : { first: 0, firstStop: undefined, surelyFirst: false };
  // No last beside a first keeps the direction's, or none (the part's own end) where the direction has none either.
  const end = last != null ? { last, lastStop: stop } : { last: day?.last ?? Infinity, lastStop: day?.lastStop };
  // The stretch's own last stands, all night or not.
  return { ...start, ...end };
}

/** CIV-7530: what the timetable adds to a schedule line's end: the last bus people can board at the stop it is read at, and the buses that leave later from elsewhere. */
export interface LastBuses {
  /**
   * The last departure people can board, given the last time the rows hold at a stop, which can be an arrival (Calgary 9, 1:43 AM): at that stop,
   * or, where every trip ends there (Loudoun County 351), at the direction's first stop. Null where the timetable gives neither.
   * `night`: a last after 2 AM, followed to the night's end (Infinity where buses go on past 6 AM). For the overnight part, the day's own file's.
   */
  boarded: (dirId: string | number, stop: string, last: number, period?: PeriodKey) => { last: number; stop: string; night?: true; overnight?: { last: number } } | null;
  /** Where nobody can board that way at a stop: the trips that call there, each with when it leaves the first stop people can board it at. Null where people can, or where the timetable doesn't say. */
  leaving: (dirId: string | number, stop: string | undefined) => Leaving | null;
  /**
   * The stop a line's times are read at, where nobody can board there: the first of the direction's reading stops (`stops` first) with a trip at every
   * time, unless people can board at each time at one of the others (CTA 151's 12:14 AM is a departure on Lake Shore, and an arrival at Union Station).
   * 'unknown' where the line is only read where nobody can board and a time is no trip's.
   */
  leavingLine: (dirId: string | number, stops: readonly string[], times: readonly number[]) => Leaving | 'unknown' | null;
  /** For a list, whose words name no stop: when the trip behind a time leaves, where nobody can board any of the route's buses at that minute at the stops it is read at. Null where people can, or where no trip gets in then; 'unknown' where that trip's start isn't found. */
  arrival?: (time: number, dirId?: string | number) => number | 'unknown' | null;
  /**
   * What a line says where its wait doesn't fit when its buses leave: the trips that leave their first stop in that part of the day ("4 trips from 3:05 PM
   * to 4:10 PM"), or that none does, with those stops. `stops`: only trips that call at one of them, else the whole direction's. Null where a start isn't known.
   */
  trips?: (dirId: string | number, stops: readonly string[] | null, part: { start: number; end: number }) => { value: string; stops: string[] } | null;
  /** For a list: when the buses that way leave in that part of the day, at the first of those stops people can board at; with no stops, when each leaves its first stop. Null where it isn't known. */
  leaveTimes?: (dirId: string | number, stops: readonly string[] | null, part: { start: number; end: number }) => number[] | null;
  /** The direction's trips that start after that time and that nobody can board at that stop: where they go, and the last one's start. Null where there are none. */
/** When the direction's last bus from any of its stops leaves, at or after this one; Infinity where they run on into the morning. */
  runsTo?: (dirId: string | number, last: number, period: PeriodKey) => number;
  later: (dirId: string | number, stop: string | null | undefined, after: number, period?: PeriodKey) => { towards: string[]; last: number; /** When the first of them leaves. */ next?: number } | null;
  /** The last bus people can board that way at a stop, following from a time with no wait longer than `most`. Null where the stop's times aren't read. */
  goesOn?: (dirId: string | number, stop: string | undefined, from: number, most: number) => number | null;
  /** A stop's name, also one the route's rows don't list (LADOT 423's 6 AM trip starts at one). */
  nameOf?: (stop: string) => string | null;
  /** Those, for every direction whose line ended, as one sentence. */
  say: (ways: ReadonlyArray<{ towards: string[]; last: number }>) => string;
}

/** Each direction's last bus as the rows give it, with its stop: what LastBuses is asked about. */
export function lastsOfDirections(rows: RouteRows['rows']): Array<{ dirId: number; stop: string; last: number }> {
  const dirs = [...new Set(cardRows(rows).map(p => dirIdNum(p.directionId as string | number | null | undefined)))];
  return dirs.flatMap(dirId => [directionDay(rows, dirId), stretchDay(rows, dirId)].flatMap(d => (d?.lastStop != null && Number.isFinite(d.last) ? [{ dirId: Number(dirId), stop: d.lastStop, last: d.last }] : [])));
}

/** Every stop a direction's lines and times can be read at, with the times its rows hold there: what LastBuses.leaving is asked about. */
export function readStopsOfDirections(rows: RouteRows['rows']): Array<{ dirId: number; stop: string; times: number[] }> {
  const out = new Map<string, { dirId: number; stop: string; times: number[] }>();
  for (const p of cardRows(rows)) {
    const dirId = Number(dirIdNum(p.directionId as string | number | null | undefined));
    const add = (stop: string | null | undefined, span?: { first?: number | null; last?: number | null } | null) => {
      if (!stop) return;
      const at = out.get(`${dirId}|${stop}`) ?? out.set(`${dirId}|${stop}`, { dirId, stop, times: [] }).get(`${dirId}|${stop}`)!;
      at.times.push(...[span?.first, span?.last].filter((t): t is number => t != null));
    };
    for (const s of [directionStretch(p), ...tailStretches(p)]) add(s?.refStop, s?.span);
    add(p.rowPeriodEdgeStop as string | undefined);
  }
  return [...out.values()];
}

/** The clock times in a card line, in order, as minutes of the service day from `from` (a time before it is after midnight). */
export const timesIn = (line: string, from: number): number[] => (line.match(/\d{1,2}(?::\d{2})? [AP]M/g) ?? [])
  .flatMap(t => { const m = serviceClockMinutes(t); return m == null ? [] : [m < from ? m + MINUTES_PER_DAY : m]; });

/** The day a direction's lines are read on: its shared stretch's own where its branches share one, else the direction's. */
function lineDay(d: CardLinesDirection & { dirId: string | number }, rows: RouteRows['rows']) {
  const shared = d.lines.length > 1 && isSharedStretchLabel(d.lines[0].label);
  return { shared, day: shared ? stretchDay(rows, d.dirId) : directionDay(rows, d.dirId) };
}

/** A direction's day with its last the last bus people can board at the stop it is read at, never a last trip's arrival there, and its first likewise. */
function boardedDay<D extends { first: number; last: number; firstStop?: string; lastStop?: string; untilMorning?: boolean }>(dirId: string | number, read: D | null | undefined, buses: LastBuses | undefined, period: PeriodKey): (D & { unknown?: number[]; noLast?: number; arrives?: number }) | null | undefined {
  const boarded = read && buses && read.lastStop != null && Number.isFinite(read.last) ? buses.boarded(dirId, read.lastStop, read.last, period) : undefined;
  const leaving = read && read.first > 0 ? buses?.leaving(dirId, read.firstStop) : null, first = leaving ? leavingFor(leaving, read!.first) : null;
  const day = read && leaving ? { ...read, first: first?.at ?? 0, firstStop: first?.stop } : read;
  const ended = day && boarded !== undefined ? { ...day, last: boarded?.last ?? Infinity, lastStop: boarded?.stop, untilMorning: day.untilMorning && !boarded?.night } : day;
  // A list's: also where people can board other trips at that stop.
  const [from, to] = [ended?.first, ended?.last].map(t => (t != null && t > 0 && Number.isFinite(t) ? buses?.arrival?.(t, dirId) : null));
  // Times whose bus can't be found leaving: the line then gives its trips.
  const unknown = [...(leaving && !first ? [read!.first] : []), ...(from === 'unknown' ? [ended!.first] : []), ...(to === 'unknown' ? [ended!.last] : [])];
  return ended && { ...ended, ...(unknown.length ? { unknown } : {}), ...(boarded === null ? { noLast: read!.last } : {}), ...(boarded && boarded.last < read!.last ? { arrives: read!.last } : {}), ...(from != null ? { first: from === 'unknown' ? -Infinity : from } : {}), ...(to != null ? { last: to === 'unknown' ? Infinity : to } : {}) };
}

/** A direction's last where it says when service ends: not overnight on one that runs on into the morning. */
const lastIn = (day: { last: number; untilMorning?: boolean } | null | undefined, period: PeriodKey): number | undefined =>
  day && Number.isFinite(day.last) && !(period === 'overnight' && day.untilMorning) ? day.last : undefined;

/** Whether a direction's first and last in a part of the day are known as departures. */
function timesKnown(day: { last: number; unknown?: number[]; noLast?: number; arrives?: number; untilMorning?: boolean } | null | undefined, period: PeriodKey): boolean {
  const part = PERIOD_MINUTES[period], inside = (t: number | undefined) => t != null && t > part.start && t < part.end;
  // Its last bus left before this part began, and only gets in during it (T3 Transit 23 on weekdays: 6:26 PM read "from 7 PM to 6:26 PM").
  if (day && inside(day.arrives) && day.last <= part.start) return false;
  return !day?.unknown?.some(inside) && !inside(day?.noLast == null ? undefined : lastIn({ last: day.noLast, untilMorning: day.untilMorning }, period));
}

/**
 * CIV-7530: a direction's line with its times when the buses leave, where it is read at a stop nobody can board at: the first of its stops at which
 * the timetable has every time it names. `noTimes`: the wait doesn't fit when its buses leave, so the line gives its trips. Null where it stays as it is.
 */
function lineLeaving(d: CardLinesDirection & { dirId: string | number; lineStops?: ReadonlyArray<ReadonlyArray<string>> }, i: number, read: ReturnType<typeof directionDay> | undefined, day: ReturnType<typeof boardedDay<NonNullable<ReturnType<typeof directionDay>>>>, whole: boolean, period: PeriodKey, buses?: LastBuses): { value: string; stops: string[]; noTimes?: true } | null {
  const { value } = d.lines[i], part = PERIOD_MINUTES[period];
  if (!buses || !/every \d/.test(value)) return null;
  // A line never keeps its wait without its times (Strategy, 2026-12-27): it gives its trips, or stays as it is where the timetable doesn't say when they start.
  const asTrips = () => { const t = buses.trips?.(d.dirId, d.lines.length === 1 ? null : d.lineStops?.[i] ?? [], part); return t ? { ...t, noTimes: true as const } : null; };
  if (whole && !timesKnown(day, period)) return asTrips();
  const named = timesIn(value, part.start), found = named.length ? buses.leavingLine(d.dirId, d.lineStops?.[i] ?? [], named) : null;
  // With no time of its own, the line's hours are the direction's day, read at its own stops.
  const leaving = named.length ? found : whole ? buses.leaving(d.dirId, read?.lastStop) ?? buses.leaving(d.dirId, read?.firstStop) : null;
  // A time no trip's start is found for is still an arrival.
  if (leaving === 'unknown') return asTrips();
  if (!leaving) return null;
  const inside = (m: number | undefined, otherwise: number) => (whole && m != null && m > part.start && m < part.end ? m : otherwise);
  // Overnight, the rows' last is only where their day ends, at 5 AM, on a direction that runs on (the Staten Island Ferry, every 30 min all night).
  const hours = (of: typeof read): [number, number] => [inside(of?.first, part.start), inside(lastIn(of, period), part.end)];
  // An end the timetable follows past this last trip (busesAfter) has its waits read to that trip alone.
  const said = leavingWords(value, part, leaving, { there: hours(read), leaves: hours(day) });
  if (!said) return asTrips();
  // The line's own end is the last bus to reach the stop; one that turns back before it can leave later (Eastern Sierra's Purple Line: 4:45 PM, then 5:15).
  const until = / until (\d{1,2}(?::\d{2})? [AP]M)$/.exec(said.value), arrives = lastIn(read, period) ?? null;
  const end = !whole || arrives == null || !day ? null : until ? (value.endsWith(clockTime(arrives)) ? timesIn(until[1], part.start)[0] : null) : said.value.includes(' until ') ? null : leavingFor(leaving, arrives)?.at;
  const pace = Math.max(...[...said.value.matchAll(/every (?:\d+–)?(\d+)/g)].map(m => Number(m[1])));
  if (end == null || !day || end < part.start || end >= part.end || day.last < end + 1) {
    // Nor does a line that slows or stops before the day's last bus end while buses still leave there at its pace, though they turn back before the stop (Kamloops 3 on Saturday: 8:55 PM, then 9:55).
    const ends = whole && until ? timesIn(until[1], part.start)[0] : null, on = ends == null ? null : buses.goesOn?.(d.dirId, said.stops.at(-1), ends, pace + nearMissGrace(pace)) ?? null;
    return on == null || on < ends! + 1 ? said : { ...said, value: on < part.end ? said.value.replace(until![0], ` until ${clockTime(on)}`) : said.value.slice(0, -until![0].length) };
  }
  if (Math.min(day.last, part.end) - end > pace + nearMissGrace(pace)) return asTrips();
  return until ? { ...said, value: day.last < part.end ? said.value.replace(until[0], ` until ${clockTime(day.last)}`) : said.value.slice(0, -until[0].length) } : said;
}

/**
 * CIV-7718: a list's words with the times route_frequency gives: "every 30 min until 1:12 AM" is SeaBus's 1 AM sailing getting in. Only a time one of
 * the card's lines names, or a direction's first or last, changes. `trips`: the list gives the route's own lines instead, these directions their trips (lineLeaving).
 */
export function listWordsLeaving(shown: string, r: Pick<RouteRows, 'rows'>, period: PeriodKey, buses: LastBuses): { shown: string; trips?: ReadonlySet<string | number> } {
  const moved = new Map<string, number>(), part = PERIOD_MINUTES[period];
  const trips = new Set<string | number>();
  // A first bus that leaves before the part of the day starts: the line runs from its start, which no list says. A last after it ends runs to its end (CTA 151 on Sunday: 2 AM, not 2:13).
  const move = (from: number, time: number) => { const to = Math.min(Math.max(time, part.start), part.end); if (clockTime(from) !== clockTime(to)) moved.set(clockTime(from), Math.max(to, moved.get(clockTime(from)) ?? to)); };
  for (const d of cardDirectionsFor(r, period)) {
    const { shared, day: read } = lineDay(d, r.rows), day = boardedDay(d.dirId, read, buses, period), whole = shared || d.lines.length === 1;
    if (whole && !timesKnown(day, period) && buses.trips?.(d.dirId, null, part)) { trips.add(d.dirId); continue; }
    if (read && day) for (const [was, now] of [[read.last, day.last], [read.first, day.first]]) if (was > 0 && now > 0 && Number.isFinite(was) && Number.isFinite(now)) move(was, now);
    d.lines.filter((_, i) => !shared || i === 0).forEach((line, i) => {
      const l = lineLeaving(d, i, read, day, whole, period, buses);
      if (l?.noTimes) { trips.add(d.dirId); return; }
      const was = timesIn(line.value, part.start), now = l ? timesIn(l.value, 0) : [];
      if (l) was.forEach((t, k) => move(t, now[k - (was.length - now.length)] ?? part.start));
    });
  }
  // A direction already running from an earlier bus doesn't start at one stretch's own first (TheBus 52: 6:55 AM, with buses since 4:30), unless another direction does.
  const reads = cardDirectionsFor(r, period).map(d => lineDay(d, r.rows).day);
  for (const d of reads) if (d?.laterFirst != null && d.laterFirst > part.start && d.laterFirst < part.end && !reads.some(o => o && Math.round(o.first) === Math.round(d.laterFirst!))) move(d.laterFirst, part.start);
  if (trips.size) return { shown, trips };
  // A time none of those lines names is still an arrival (Washington State Ferries to Clinton: "until 8:50 PM" is the 8:30 getting in). Where the bus leaves before the part of the day, or its start isn't known, no time is given.
  const dirs = cardDirectionsFor(r, period).map(d => d.dirId);
  for (const time of new Set(timesIn(shown, part.start))) {
    if (moved.has(clockTime(time)) || [...moved.values()].some(t => clockTime(t) === clockTime(time)) || time <= part.start || time >= part.end) continue;
    const leaves = buses.arrival?.(time);
    if (leaves == null) continue;
    // Its first bus leaves before the part of the day: the line runs from its start.
    if (leaves !== 'unknown' && leaves <= part.start && shown.replace(/^every [\d–]+ min from /, '').startsWith(clockTime(time)) && /^every [\d–]+ min from /.test(shown)) moved.set(clockTime(time), part.start);
    else if (leaves === 'unknown' || leaves <= part.start) for (const d of dirs) { if (buses.arrival?.(time, d) != null && buses.trips?.(d, null, part)) trips.add(d); }
    else moved.set(clockTime(time), leaves);
  }
  if (trips.size) return { shown, trips };
  // Any other time before the part of the day (a change of pace: Staten Island's SIM3C, "then every 19 min from 7:34 PM") can't just go: the list gives the route's own lines.
  const early = (shown.match(/\d{1,2}(?::\d{2})? [AP]M/g) ?? []).filter(t => moved.get(t) === part.start);
  if (early.some(t => !new RegExp(`^every [\\d–]+ min from ${t}`).test(shown))) return { shown, trips };
  const to = (t: string) => (moved.has(t) ? clockTime(moved.get(t)!) : t);
  // "until 12:32 AM, then every 30 min", "At 6:57 AM, then every 15 min from 7:27 AM", and two directions' ends, "until 10:04–10:17 PM".
  const said = shown.replace(/(?:(\d{1,2}(?::\d{2})?)( [AP]M)?–)?(\d{1,2}(?::\d{2})?)( [AP]M)/g, (all, first: string | undefined, half: string | undefined, last: string, end: string) => {
    if (first == null) return to(all);
    const [a, b] = [timesIn(to(`${first}${half ?? end}`), part.start)[0], timesIn(to(`${last}${end}`), part.start)[0]];
    return Math.round(a) === Math.round(b) ? clockTime(a) : timeRange(Math.min(a, b), Math.max(a, b));
  });
  return { shown: [...moved.values()].includes(part.start) ? said.replace(new RegExp(` from ${clockTime(part.start)}(?![:\\d])`), '') : said };
}

/**
 * CIV-7468: when service runs in a part of the day, over the directions the card shows then: the earliest and latest start, and the earliest
 * and latest end, each the part's own end where a direction runs past it. Null where every direction runs the whole part, or where a
 * direction's day isn't known.
 */
export function serviceEndsIn(r: Pick<RouteRows, 'rows'>, period: PeriodKey, buses?: LastBuses): { start: [number, number]; end: [number, number] } | null {
  const part = PERIOD_MINUTES[period], days = cardDirectionsFor(r, period).map(d => {
    const { shared, day: read } = lineDay(d, r.rows), day = boardedDay(d.dirId, read, buses, period);
    // Where a direction gives a line for each branch, no line names its end, so it ends at its last bus from any stop (SEPTA 57 on Sunday night: 3:32 AM at one stop, and buses all night).
    return day && !shared && d.lines.length > 1 && Number.isFinite(day.last) && buses?.runsTo ? { ...day, last: buses.runsTo(d.dirId, day.last, period) } : day;
  });
  // A way whose own day isn't known fills the part of the day, as the route's own line gives it (Montréal's 354 overnight: to 4:36 AM one way, and to 6 AM the other).
  if (days.every(d => d == null)) return null;
  const starts = days.map(d => (d && d.first > part.start && d.first < part.end ? d.first : part.start));
  const ends = days.map(d => (d && d.last > part.start && d.last < part.end ? d.last : part.end));
  if (starts.every(t => t === part.start) && ends.every(t => t === part.end)) return null;
  return { start: [Math.min(...starts), Math.max(...starts)], end: [Math.min(...ends), Math.max(...ends)] };
}

/** CIV-7718: when the buses leave each way in a part of the day, for a list that gives the route's own lines: a direction given as `trips` from its first stops, any other at the stop its line is read at. Null where one isn't known. */
export function busesEachWay(r: Pick<RouteRows, 'rows'>, period: PeriodKey, buses: LastBuses, trips: ReadonlySet<string | number>): Array<{ at: number[] }> | null {
  const part = PERIOD_MINUTES[period], dirs = cardDirectionsFor(r, period);
  // A way the card has no line for still runs (GO 21 on Saturday mornings: two buses westbound).
  const others = [...new Set(r.rows.map(p => Number(p.directionId ?? 0)))].filter(id => !dirs.some(d => Number(d.dirId) === id));
  const ways = [...dirs.map(d => buses.leaveTimes?.(d.dirId, trips.has(d.dirId) ? null : d.lineStops[0] ?? [], part) ?? null), ...others.map(id => buses.leaveTimes?.(id, null, part) ?? [])];
  return ways.length && ways.every(at => at != null) ? ways.map(at => ({ at: at! })) : null;
}

/** The ways whose lines give trips or "Irregular", never a wait, and whose last bus in the part of the day leaves after this time (Winnipeg 74, weekday late: two trips to the university, the last at 12:01 AM). */
export function tripWaysAfter(r: Pick<RouteRows, 'rows'>, period: PeriodKey, buses: LastBuses, after: number): Array<{ towards: string[]; last: number }> {
  return cardDirectionsFor(r, period).filter(d => d.lines.every(l => !/^every /i.test(l.value))).flatMap(d => {
    const way = buses.later(d.dirId, null, after, period);
    return way && (way.next ?? way.last) < PERIOD_MINUTES[period].end ? [{ towards: way.towards, last: way.last }] : [];
  });
}

/** What a schedule line calls a direction's line: the direction, and the line's own name where it has several. */
const whereOf = (d: CardLinesDirection, line: { label: string }) => [d.direction, d.lines.length > 1 || !d.direction ? line.label : null].filter(Boolean).join(', ');

/**
 * CIV-5967 (Ryan: "The MCP could reply with Starts at X Then every X minutes from X to X"): a part of the day as one line, from
 * the card's own lines and times. Directions that run alike are said once; otherwise each is named. A direction whose branches share
 * a stretch gives that stretch's line (its branches stay in cardLines). Null where the card shows no service. `stops`: the stop each
 * direction's own first or last time in the line is read at (CIV-6947); none where its two times are read at different stops.
 */
export function scheduleOf(dirs: ReadonlyArray<CardLinesDirection & { dirId: string | number; lineStops?: ReadonlyArray<ReadonlyArray<string>> }>, rows: RouteRows['rows'], period: PeriodKey, buses?: LastBuses, asTrips?: ReadonlySet<string | number>): { text: string | null; /** The buses that leave later from other stops, as the text says them. */ others: string | null; laterWays: Array<{ towards: string[]; last: number }>; stops: ReadonlyMap<string | number, string>; leaving: ReadonlyMap<string | number, { values: ReadonlyMap<number, string>; stops: string[]; moved?: true; /** The lines that give their trips, so the card's longest wait isn't theirs. */ trips?: Set<number> }> } {
  const leaves = new Map<string | number, { values: Map<number, string>; stops: string[]; moved?: true; /** The lines that give their trips, so the card's longest wait isn't theirs. */ trips?: Set<number> }>();
  const later = new Map<string | number, { towards: string[]; last: number }>();
  const stops = new Map<string | number, string>();
  const part = PERIOD_MINUTES[period];
  const parts = dirs.flatMap(d => {
    const { shared, day: read } = lineDay(d, rows);
    // An end is the last bus people can board at its stop, never a last trip's arrival there.
    const day = boardedDay(d.dirId, read, buses, period);
    // Where the direction's day starts or ends inside this part, the line runs from or to that trip, not the part's own end. A
    // branch's own line keeps the part's ends: the direction's first trip may be another branch's.
    const whole = shared || d.lines.length === 1;
    const within = (m: number | undefined, otherwise: number) => clockTime(whole && m != null && m > part.start && m < part.end ? m : otherwise);
    // The card's words can name that arrival too: SeaBus read "every 30 min until 1:12 AM", when its 1 AM sailing gets in.
    // So can the night before's last: a weekend file holds it (LIRR 12 on Sunday: 1:29 AM is Saturday night's, and Sunday's is 1:23).
    const before = period === 'overnight' || !read?.lastStop ? undefined : buses?.boarded(d.dirId, read.lastStop, read.last)?.overnight?.last;
    const arrival = read && day ? [read.last, before].filter((t): t is number => t != null && Number.isFinite(t) && t > day.last).map(t => `until ${clockTime(t)}`) : [];
    const own = leaves.set(d.dirId, { values: new Map(), stops: [] }).get(d.dirId)!;
    const given = asTrips?.has(d.dirId) ? buses?.trips?.(d.dirId, null, part) : null;
    if (given) return [{ where: d.direction ?? d.lines[0].label, alone: '', text: `${given.value[0].toUpperCase()}${given.value.slice(1)}` }];
    return (shared ? cutList(d.lines, 1).rows : d.lines).map((given, i) => {
      const left = lineLeaving(d, i, read, day, whole, period, buses);
      if (left) { own.moved = true; own.values.set(i, left.value); own.stops.push(...left.stops); if (left.noTimes) (own.trips ??= new Set()).add(i); }
      const line = left ? { ...given, value: left.value } : given;
      if (left?.noTimes) return { where: whereOf(d, line), alone: d.lines.length === 1 ? '' : shared ? `${line.label}: ` : null, text: `${left.value[0].toUpperCase()}${left.value.slice(1)}` };
      const arrives = whole ? arrival.find(a => line.value.endsWith(a)) : undefined, ended = arrives ? { ...line, value: `${line.value.slice(0, -arrives.length)}until ${clockTime(day!.last)}` } : line;
      // A slower end whose only buses can't be boarded there isn't said (Barrie 8A, Saturday evening: "every 35 min until 8:42 PM, then every 60", when 8:42 is the last).
      const slower = arrival.length && whole ? / until (\d{1,2}(?::\d{2})? [AP]M), then every (?:\d+–)?(\d+) min$/.exec(ended.value) : null, wait = Number(slower?.[2]);
      const l = slower && day!.last - timesIn(slower[1], part.start)[0] < wait - nearMissGrace(wait) ? { ...ended, value: `${ended.value.slice(0, slower.index)} until ${clockTime(day!.last)}` } : ended;
      if (l !== line) own.values.set(i, l.value);
      const bus = firstBusNamed(l.value);
      // The line's own times win: a first or last trip that contradicts one (Cincinnati Metro 43 Saturday Late, "until 12:09 AM"
      // beside a recorded last trip of 11:37 PM) isn't used, so a line never runs backwards.
      const named = timesIn(l.value, part.start);
      const start = within(named.some(t => day != null && t < day.first) ? undefined : day?.first, part.start);
      const end = within((period === 'overnight' && day?.untilMorning) || named.some(t => day != null && t > day.last) ? undefined : day?.last, part.end);
      const text = headwayScheduleLine(l.value, start, end, bus != null && day != null && day.surelyFirst && clockTime(day.first) === bus);
      const said = (t: string, at: number) => t !== clockTime(at) && text.includes(t);
      if (whole && day && day.last > part.start && day.last < part.end && text.includes(clockTime(day.last))) { const more = buses?.later(d.dirId, day.lastStop, day.last, period); if (more) later.set(d.dirId, more); }
      const at = [...(said(start, part.start) ? [day?.firstStop] : []), ...(said(end, part.end) ? [day?.lastStop] : [])];
      if (at[0] && at.every(stop => stop === at[0])) stops.set(d.dirId, at[0]);
      return {
        where: whereOf(d, l),
        alone: d.lines.length === 1 ? '' : shared ? `${l.label}: ` : null,
        text,
      };
    });
  });
  if (!parts.length) return { text: null, stops, leaving: leaves, others: null, laterWays: [] };
  const others = later.size ? `. ${buses!.say([...later.values()])}` : '';
  if (parts[0].alone != null && parts.every(p => p.alone === parts[0].alone && p.text === parts[0].text)) return { text: `${parts[0].alone}${parts[0].text}${others}`, stops, leaving: leaves, others: others || null, laterWays: [...later.values()] };
  return { text: `${parts.map(p => `${p.where}: ${p.text}`).join('; ')}${others}`, stops, leaving: leaves, others: others || null, laterWays: [...later.values()] };
}

/** CIV-6523: the lines as the answer gives them, without the minutes route_frequency's note reads. */
export const withoutEstimates = (dirs: readonly CardLinesDirection[]): CardLinesDirection[] =>
  dirs.map(d => ({ ...d, lines: d.lines.map(({ estimated: _estimated, ...line }) => line) }));

/** CIV-5967: route_frequency's part of the day: the card's lines and the one schedule line made from them, from one read of the card. */
export function cardPeriodFor(r: Pick<RouteRows, 'rows'>, period: PeriodKey, context?: CardDirectionContext, nameOf?: (stopId: string) => string | null, buses?: LastBuses, asTrips?: ReadonlySet<string | number>): { cardLines: CardLinesDirection[]; schedule: string | null; others: string | null; laterWays: Array<{ towards: string[]; last: number }> } {
  const dirs = cardDirectionsFor(r, period, context, nameOf);
  const { text, stops, leaving, others, laterWays } = scheduleOf(dirs, r.rows, period, buses, asTrips);
  // CIV-6947 (Atlas-Internal#2157): a time only the schedule line gives ("every 61 min from 3 PM to 6:29 PM") names its stop too.
  const cardLines = dirs.map(({ dirId, lineStops: _lineStops, ...given }) => {
    const left = leaving.get(dirId);
    // CIV-7530: a line read where nobody can board gives when its buses leave, and names the stop or stops they leave from.
    if (left?.values.size) {
      const d = { ...given, lines: given.lines.map((l, i) => (left.values.has(i) ? { ...(left.trips?.has(i) ? { label: l.label } : l), value: left.values.get(i)! } : l)) };
      // Only the last bus differs, at the line's own stop.
      if (!left.moved) return d;
      const from = [...new Set([...left.stops, ...(stops.has(dirId) ? [stops.get(dirId)!] : [])].map(stop => nameOf?.(stop) ?? buses?.nameOf?.(stop)).filter((n): n is string => !!n))];
      const { readAt: _readAt, readAtLine: _readAtLine, ...rest } = d;
      return from.length ? { ...rest, readAt: from.join(' and ') } : rest;
    }
    const d = given;
    const stop = d.readAt ? undefined : stops.get(dirId), at = stop && nameOf ? nameOf(stop) : null;
    // Beside a shared stretch, a branch line's own times can be read at another stop (Atlas-Internal#2106).
    const sharedOnly = d.lines.length > 1 && isSharedStretchLabel(d.lines[0].label) && d.lines.slice(1).some(l => CLOCK_IN_LINE.test(l.value));
    return at ? { ...d, readAt: at, ...(sharedOnly ? { readAtLine: d.lines[0].label } : {}) } : d;
  });
  return { cardLines, schedule: text, others, laterWays };
}

function cardDirectionsFor(r: Pick<RouteRows, 'rows'>, period: TimePeriod, context?: CardDirectionContext, nameOf?: (stopId: string) => string | null): Array<CardLinesDirection & { dirId: string | number; lineStops: string[][] }> {
  const model = cardModelFor(r, period, context);
  if (!model) return [];
  // #1558 (West Coast Express: "every 35 min from 4:19 PM", though the first train leaves Waterfront at 3:50 PM): a line with a
  // clock time names the stop it is read at (the direction's measuring stop), as directionSpans' lastAtLineStop does.
  const readAtOf = (dirId: string | number) => {
    const stop = cardRows(r.rows).filter(p => dirIdNum(p.directionId as string | number | null | undefined) === dirIdNum(dirId)).map(p => directionReadStop(p as never)).find((s): s is string => !!s);
    return stop && nameOf ? nameOf(stop) : null;
  };
  return model.groups
    .map((g, gi) => {
      const lines: CardLinesDirection['lines'] = cardGroupLines(g, gi, model.limitedWord, false).map(({ label, value, estimated }) => ({ label, value, ...(estimated ? { estimated } : {}) }));
      // CIV-5240 (Ryan, 2026-12-12, picked 1): each row line's longest scheduled wait beside its typical one, from the gap
      // spread the card's own range reads (periodGapSpread.high, CIV-4731: between two of the row's departures inside the
      // part of the day, never the wait before its first or after its last), so no new measure. CIV-6869: read from the same buses
      // as the line's own figure (rowLongestWait), so it is never shorter than that figure. The shared stretch line has
      // no spread of its own and gets none otherwise. Row lines follow the shared line, in the group's row order (cardGroupLines).
      // CIV-6968: a line that reads "Irregular" gives its long gap here, as an "Irregular" row does (CIV-6884).
      const rowStart = g.shared ? 1 : 0;
      if (g.shared?.irregular?.longestWait != null) lines[0].longestWaitMinutes = wholeGap(g.shared.irregular.longestWait);
      g.rows.forEach((row, i) => {
        const line = lines[rowStart + i], { value } = row.display(null), longest = row.night ? null : rowLongestWait(row.feature, period, value, line?.label);
        if (longest == null || !line) return;
        line.longestWaitMinutes = longest;
        if (longestWaitAtLastStop(longest, row.feature, period, value)) line.longestWaitAt = 'its last stop';
      });
      // Atlas-Internal#2106: beside a shared stretch, a branch line's times can be read at another stop (TTC 510 to Spadina Station,
      // "from 7:47 AM", at Harbourfront Centre), so readAt is the shared line's stop only.
      const sharedLine = g.shared ? lines[0] : null, rowClock = lines.slice(rowStart).some(l => CLOCK_IN_LINE.test(l.value));
      const at = (sharedLine ? CLOCK_IN_LINE.test(sharedLine.value) : rowClock) ? readAtOf(g.dirId) : null;
      const stopsOf = (p: unknown) => { const f = p as { rowPeriodEdgeStop?: string } | undefined; return [...new Set([directionReadStop(f as never), f?.rowPeriodEdgeStop].filter((s): s is string => !!s))]; };
      const lineStops = [...(g.shared ? [stopsOf(g.rows[0]?.feature)] : []), ...g.rows.map(row => stopsOf(row.feature))];
      return { dirId: g.dirId, lineStops, direction: g.boundLabel ?? null, lines, ...(at ? { readAt: at } : {}), ...(at && sharedLine && rowClock ? { readAtLine: sharedLine.label } : {}) };
    })
    .filter(d => d.lines.length > 0);
}

/**
 * CIV-6878 (Atlas-Internal#2083): the map's wait counts every bus on the stretch the route's trips share, and the card's lines leave
 * some of them out: every line with a figure is slower than the wait and shows only its own buses (ownBusesSwap, CIV-4425).
 * Calgary 3, weekday 3-7 PM: every 8 beside "every 10" and "every 11", which leave out the short trips. It reads that cause, never
 * the gap between the figures, so a near miss (60 beside 61) is not one, and neither is a card with a Shared stretch line.
 */
export function cardLeavesOutStretchBuses(r: Pick<RouteRows, 'rows'>, period: TimePeriod, waitMinutes: number | null, context?: CardDirectionContext): boolean {
  const model = waitMinutes == null ? null : cardModelFor(r, period, context);
  if (!model || waitMinutes == null || model.groups.some(g => g.shared)) return false;
  const values = model.groups.map(g => g.rows.map(row => row.display(null).value).filter(v => v.shownHeadway != null));
  return values.length > 0 && values.every(vs => vs.length > 0 && vs.every(v => v.ownBuses === true && Math.round(v.shownHeadway!) > waitMinutes));
}

/**
 * The card's own labelling (labelDirectionGroups) of its direction groups: the agency's words first, then the stop-made lines, but
 * only where every direction in the period has a line. A direction with no stop list (Kingston 2's short span row) would leave the
 * card's label for the others to a guess it might not make, so then only the agency's words label. The card also reorders its
 * directions from the shapes, which route_frequency's lines keep out (their order stays as every earlier answer gave it).
 */
function labelled(groups: RouteCardDirectionGroup[], context?: CardDirectionContext): RouteCardDirectionGroup[] {
  if (!context || groups.length < 2) return groups;
  const lined = new Set((context.features ?? []).map(f => (f.properties as { directionId: number }).directionId));
  const features = groups.every(g => lined.has(g.dirId)) ? context.features ?? [] : [];
  const labels = labelDirectionGroups(features, groups.map(g => g.dirId), context.directionLabels);
  return groups.map(g => (labels.has(g.dirId) ? { ...g, boundLabel: labels.get(g.dirId) } : g));
}

/** The models of the last route read. A list's words read a route's card up to nine times for each part of the day, and making it is most of the work (CIV-7530: Studio's files took 3.5 times as long). */
let lastRead: { rows: RouteRows['rows']; context?: CardDirectionContext; models: Map<TimePeriod, RouteCardModel | null> } | null = null;

/** The card's one model for a part of the day, or null where the card shows no service in it (CIV-4789 reads the same model for branch figures). */
export function cardModelFor(r: Pick<RouteRows, 'rows'>, period: TimePeriod, context?: CardDirectionContext): RouteCardModel | null {
  if (lastRead?.rows !== r.rows || lastRead.context !== context) lastRead = { rows: r.rows, context, models: new Map() };
  const { models } = lastRead;
  if (!models.has(period)) models.set(period, makeCardModel(r, period, context));
  return models.get(period)!;
}

function makeCardModel(r: Pick<RouteRows, 'rows'>, period: TimePeriod, context?: CardDirectionContext): RouteCardModel | null {
  // CIV-4917: the card reads each row at the map's stop (CIV-3676, shared/routeCardRoute.ts); route_frequency's lines read the same.
  const raw = markTripsLeftOut(cardRows(r.rows));
  const feats = raw.map(p => readCardAtMapStop(p));
  if (!feats.length) return null;
  const first = feats[0];
  const card = { routeShortName: first.routeShortName ?? null, routeLongName: first.routeLongName ?? null, directions: routeCardDirectionOrder(feats as ShapeProperties[], period) };
  const groups = labelled(buildDirectionGroups(card, period, undefined, context?.directionHeadsigns), context);
  const input = { ...card, directionGroups: groups, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false };
  // CIV-4964 (#1526): the card keeps a destination row the map-stop reading would drop, read at the row's last stop
  // (CIV-3676, keepRowsThatWouldGo), as useRouteCardModel does, so a branch row the card shows ("Irregular") is never missing here.
  const lastStop = routeCardDirectionOrder(raw, period);
  const todayGroups = buildDirectionGroups({ ...card, directions: lastStop }, period, undefined, context?.directionHeadsigns).map(g => {
    const named = groups.find(d => dirIdNum(d.dirId) === dirIdNum(g.dirId));
    return named?.boundLabel ? { ...g, boundLabel: named.boundLabel } : g;
  });
  const model = keepRowsThatWouldGo(buildRouteCardModel(input), buildRouteCardModel({ ...input, directions: lastStop, directionGroups: todayGroups }), period);
  // CIV-4964: a route that runs only part of the period still shows its rows on the card, under "This route runs only from
  // 11 PM–2 AM" (Metro Transit 10, Sunday Late: "to Downtown Minneapolis / via Central · Irregular"), so they're read here too.
  return model.doesNotRun || (model.hasPeriodService === false && !model.hasPartialPeriodService) ? null : model;
}

/** One direction's first and last trips of the day, the way the route's whole-line span reads them, with where the last trip leaves and where it is last seen along the line. */
export interface DirectionSpan {
  direction: string | null;
  first: string | null;
  last: string | null;
  breaks: string[];
  /** Where trips of this direction start: its first stop, the place first and last are read at. Null where they start at different stops (see origins). */
  from: string | null;
  /** CIV-5285: where a direction's trips start at more than one stop, each of them (GO Barrie southbound). */
  origins?: string[];
  /** CIV-7070: where no stop starts half the trips, each start with its own first and last. */
  originTimes?: Array<{ from: string; first: string; last: string }>;
  /** CIV-7070: a bus from another stop that makes service earlier, or later, than first and last at `from`. */
  earlierElsewhere?: string;
  laterElsewhere?: string;
  firstStartsEarlier?: string;
  /** CIV-6783: where first is the first full-route bus (Decatur 52), the shorter trips that leave before it. */
  shorterTripsFirst?: ShorterTrip[];
  /** CIV-6970: where first is itself a short trip (FullRouteFirsts.stuck), said with the first full-route bus. */
  firstIsShort?: string;
  /** The same last trip's departure at the stop the card's period figures are read at ("until 12:23 AM" on the card), with that stop's name. */
  lastAtLineStop?: { stop: string; time: string };
}

/**
 * Atlas-Internal#1513: each direction's first and last trip, from the same reading the whole-line span uses (serviceSpan, over the
 * direction's own rows: routeRuns' first and last boardings, times past midnight read as the service day) and named as the route card
 * names the direction (labelled, via the card's own model). A card period's "until 12:23 AM" is a departure at the stretch's reference
 * stop; the last trip leaves its first stop earlier, so lastAtLineStop gives that figure beside it. Empty for a one-direction route.
 */
/**
 * CIV-5164 (#1595): a direction the card gives no heading (Kingston 2: two null directions) is named by where its trips go, in the
 * card's "to X" words, where all its rows go to one place; null otherwise.
 */
const towardsOf = (rows: ReadonlyArray<{ headsign?: string | null }>): string | null => {
  const ends = [...new Set(rows.map(p => p.headsign?.trim()).filter((h): h is string => !!h))];
  return ends.length === 1 ? `to ${ends[0]}` : null;
};

/** Each direction's name by its id, in id order: the card's heading for it, else where its trips go; empty for a route of one direction. */
export function directionNames(r: Pick<RouteRows, 'rows'> & Partial<RouteRows>, context: CardDirectionContext | undefined): Map<number, string | null> {
  const feats = cardRows(r.rows);
  const dirs = [...new Set(feats.map(p => Number(p.directionId ?? 0)))].sort((a, b) => a - b);
  if (dirs.length < 2) return new Map();
  const labels = new Map<number, string>();
  for (const period of PERIOD_KEYS) for (const g of cardModelFor(r, period, context)?.groups ?? []) if (g.boundLabel && !labels.has(g.dirId)) labels.set(g.dirId, g.boundLabel);
  return new Map(dirs.map(d => [d, labels.get(d) ?? towardsOf(feats.filter(p => Number(p.directionId ?? 0) === d))]));
}

/**
 * Atlas-Internal#2084 (YRT 360 weekday AM peak: "some trips (1)", with three westbound and no eastbound): each direction's trips
 * that leave their first stop in a part of the day, from the timetable. Null where a direction has no name or the timetable
 * doesn't tell the directions apart.
 */
export function directionTripsIn(r: Pick<RouteRows, 'rows'> & Partial<RouteRows>, context: CardDirectionContext | undefined, startsByDirection: ReadonlyMap<number, readonly number[]> | null): (period: PeriodKey) => string | null {
  const names = startsByDirection ? directionNames(r, context) : new Map<number, string | null>();
  if (!names.size || [...names].some(([d, name]) => !name || !startsByDirection!.has(d))) return () => null;
  return period => {
    const own = [...names].map(([d]) => startsByDirection!.get(d)!.filter(t => isHourInPeriod(Math.floor(t / 60), period)));
    // CIV-7013: where neither way has one, the trips are the next morning's (TTC 301's 6:08 AM, written 30:08), as periodFigure counts them.
    const read = own.some(starts => starts.length) ? own : [...names].map(([d]) => nextMorningStarts(startsByDirection!.get(d)!, period) ?? []);
    if (!read.some(starts => starts.length)) return null;
    return MCP_ANSWER_NOTES.tripsByDirection([...names].map(([, name], i) => {
      // CIV-7752: a night's trips written past midnight go by the clock beside the morning's (NJ Transit 139 on Sunday: 2:30 to 4:33 AM, not "from 4 AM to 2:30 AM").
      const starts = period === 'overnight' && read[i].some(t => t < MINUTES_PER_DAY) ? read[i].map(t => t % MINUTES_PER_DAY) : read[i];
      return { direction: name!, trips: starts.length, ...(starts.length ? { first: serviceClock(Math.min(...starts)), last: serviceClock(Math.max(...starts)) } : {}) };
    }));
  };
}

export function directionSpansFor(r: Pick<RouteRows, 'rows'> & Partial<RouteRows>, context: CardDirectionContext | undefined, nameOf: (stopId: string) => string | null, startsByHeadsign?: ReadonlyMap<string, readonly number[]> | null, startsByDirection?: ReadonlyMap<number, readonly number[]> | null, fullFirsts?: FullRouteFirsts | null, timetableStops?: TimetableStops | null, buses?: LastBuses): DirectionSpan[] {
  const feats = cardRows(r.rows);
  const dirs = [...new Set(feats.map(p => Number(p.directionId ?? 0)))].sort((a, b) => a - b);
  if (dirs.length < 2) return [];
  const names = directionNames(r, context);
  // CIV-5103 (Atlas-Internal#1576): each direction's first from the timetable, as the whole line's service.first is (OC Transpo 7
  // weekday: service.first 4:30 AM beside both directions "during the 5 AM hour"). A timetable trip counts for the direction
  // whose rows carry its headsign; a headsign both directions carry is left out, so a direction never takes the other's trip.
  // CIV-5164 (#1595): a timetable headsign with a short branch prefix (Kingston 2's "B - Bus Terminal") is its row's "Bus Terminal".
  const key = (h: string) => h.trim().toLowerCase().replace(/^[a-z0-9]{1,3} - /, '');
  const headsignsOf = (d: number) => new Set(feats.filter(p => Number(p.directionId ?? 0) === d).flatMap(p => [p.headsign, ...((p as { headsigns?: string[] }).headsigns ?? [])]).filter((h): h is string => !!h).map(key));
  const dirHeadsigns = new Map(dirs.map(d => [d, headsignsOf(d)]));
  const first = feats[0];
  // CIV-5164 (#1595): a timetable whose trips carry their direction is read by it, the id the rows are grouped by: a headsign
  // can name the other way's end (Kingston 2's 4:42 AM "B - Bus Terminal" runs the Division Street way) or words no row has
  // (YRT 85 Sunday's "Napa Valley Drive - WB", so westbound's 8:51 PM last trip was dropped). Headsigns only on older timetables.
  const startsOf = (d: number): number[] => {
    if (startsByDirection) return [...(startsByDirection.get(d) ?? [])];
    if (!startsByHeadsign) return [];
    const own = dirHeadsigns.get(d)!;
    const others = dirs.filter(o => o !== d).map(o => dirHeadsigns.get(o)!);
    // CIV-5164 (#1595): a timetable headsign is also read as its row's would be (resolveDisplayHeadsign: YRT 85's "Napa Valley
    // Drive - WB" is the row's "Napa Valley Drive"), so an older timetable still finds the trips (CIV-5483's lone-trip match).
    const keysOf = (h: string) => { const shown = resolveDisplayHeadsign(h, first?.routeShortName ?? null, first?.routeLongName ?? null); return shown ? [key(h), key(shown)] : [key(h)]; };
    return [...startsByHeadsign].filter(([h]) => keysOf(h).some(k => own.has(k)) && !keysOf(h).some(k => others.some(o => o.has(k)))).flatMap(([, s]) => s);
  };
  return dirs.map(d => {
    const rows = feats.filter(p => Number(p.directionId ?? 0) === d);
    const starts = startsOf(d);
    const read = serviceSpan({ ...(r as RouteRows), rows });
    // CIV-6956: past the short trip its branch with no full-route bus gave it.
    const hourOnly = read != null && exactFirstMinutes(read) == null;
    const rowSpan = read && !hourOnly && fullFirsts?.moved?.has(d) ? spanFrom(read, fullFirsts.byDirection.get(d)!) : read;
    // CIV-5164 (#1595): its last from the timetable as well (King County E Line southbound: rows read to 8 PM, trips run to 3:52 AM).
    const span = starts.length ? withTimetableLast(withFullRouteFirst(rowSpan, fullFirsts?.byDirection.get(d)) ?? withTimetableFirst(rowSpan, Math.min(...starts), startsMayBeNightTail(starts), dayFirstAfterNightTail(starts)), Math.max(...starts)) : rowSpan;
    // CIV-5285 (#1644): one first stop is the direction's "from"; trips that start at several (GO Barrie southbound from
    // Allandale Waterfront, Aurora and Bradford) are named as several, never as whichever row came first.
    // CIV-7322: with no stop list on its rows, the first stops of its trips in the timetable.
    const rowOrigins = directionOrigins(rows), firstStops = rowOrigins.length ? rowOrigins : directionOrigins((timetableStops?.patterns ?? []).filter(p => p.directionId === d));
    // CIV-6970: past a short trip, the stop its first full-route bus leaves (GO Kitchener: the short one starts at Mount Pleasant).
    const origin = firstStops.length !== 1 ? null : fullFirsts?.startsAt?.has(d) ? fullFirsts.startsAt.get(d) ?? null : firstStops[0];
    const originName = (id: string) => nameOf(id) ?? timetableStops?.names.get(id) ?? null;
    const originNames = firstStops.length > 1 ? firstStops.map(originName).filter((n): n is string => !!n) : [];
    const best = rows.map(p => ({ stop: directionStretch(p)?.refStop, last: directionStretch(p)?.span?.last })).filter((x): x is { stop: string; last: number } => !!x.stop && x.last != null)
      .sort((a, b) => b.last - a.last)[0];
    const atStop = best ? nameOf(best.stop) : null;
    // CIV-7530: a last trip that ends at the stop has no departure there: the last people can board is given, where the line runs on past the direction's own last.
    const boards = best && buses ? buses.boarded(d, best.stop, best.last)?.last ?? null : best?.last ?? null, given = serviceClockMinutes(span?.last ?? '');
    const atLine = boards === best?.last || (boards != null && Number.isFinite(boards) && given != null && boards > given && buses?.boarded(d, best.stop, best.last)?.stop === best.stop) ? boards : null;
    const stuck = fullFirsts?.stuck?.find(x => x.dir === d);
    return {
      direction: names.get(d) ?? null, first: span?.first ?? null, last: span?.last ?? null,
      // Read from the starts where every trip of the direction is in them (they carry its direction), or they moved its first or last (#1606:
      // Kingston 2 "to Bus Terminal" also runs at 4:42 AM and 11:54 PM, which its rows can't see);
      // starts matched by headsign alone could miss one.
      breaks: (startsByDirection != null || span?.first !== rowSpan?.first || span?.last !== rowSpan?.last ? timetableBreaks([fullFirsts?.moved?.has(d) ? starts.filter(s => s >= fullFirsts.byDirection.get(d)!) : starts], span ? exactFirstMinutes(span) : null) : null) ?? span?.breaks ?? [],
      from: origin ? originName(origin) : null,
      ...shorterTrips(fullFirsts?.shortBefore.filter(t => t.dir === d)),
      ...(stuck && span?.first === serviceClock(stuck.start) ? { firstIsShort: MCP_ANSWER_NOTES.firstIsShort(stuck.stops, serviceClock(stuck.full)) } : {}),
      ...(originNames.length > 1 ? { origins: originNames } : {}),
      ...(atLine != null && atStop ? { lastAtLineStop: { stop: atStop, time: serviceClock(atLine) } } : {}),
    };
  });
}
