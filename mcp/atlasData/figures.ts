import type { PeriodFigure } from '../../shared/mcpStore';
import { PERIOD_KEYS, PERIOD_LABELS, formatPeriodRange, type PeriodKey } from '../../shared/config';
import { publicTierOf } from '../../shared/rules/frequency';
import { readingKeptAt } from '../../shared/routeHeadwayFilter';
import { clockTime, timeRange } from '../../shared/timeText';
import { routeReading } from '../../shared/routeReading';
import { isOnDemandRoute } from '../../shared/onDemandRoute';
import { partWeekListIrregular, partWeekRowsLeavingIn } from '../../shared/partWeekRows';
import { IRREGULAR_PERIOD_SHORT_LABEL } from '../../shared/noticeCopy';
import { listRangeOptions, routeListNoRegularService } from '../../shared/effectiveHeadway';
import { departuresInPeriodClockHours, routeRuns } from '../../shared/routeRuns';
import { boardingFirst, boardingLast } from '../../shared/routeReadingFields';
import { headwayEvery, headwayScheduleLine } from '../../shared/headwayText';
import { frequencyShown } from '../../shared/frequencyDisplay';
import type { ShapeProperties } from '../../shared/cardTypes';
import { MINUTES_PER_DAY, NIGHT_MIDPOINT_MIN, PERIOD_MINUTES, TIME_PERIODS, isHourInPeriod } from '../../shared/rules/periods';
import type { RouteRows } from './routes';
import { busesEachWay, cardLeavesOutStretchBuses, cardLinesFor, cardPeriodFor, type LastBuses, listWordsLeaving, serviceEndsIn, timesIn, tripWaysAfter, type CardDirectionContext } from './cardLines';
import { MCP_ANSWER_NOTES } from '../answerNotes';
import { nextMorningStarts, serviceClock, serviceClockMinutes } from './serviceSpan';

/** A part of the day with departures but no regular frequency, in route_frequency's words (its periods and its hours, #1788). */
export const someTripsText = (trips: number) => `some trips (${trips}), but no regular frequency`;
/** CIV-4882: an hour with no trips at the stop it is read at (was "no regular trips", which suggested irregular ones). */
export const NO_TRIPS_IN_HOUR = 'no trips';

/**
 * #2204: a period's trips split into the night's (hours from midnight on, 24:00 and later, up to the last boarding) and the
 * morning's (hours keyed as clock hours before midnight's 24:00, the day's early start), where it has both; null otherwise. The same count as
 * departuresInPeriodClockHours, read twice.
 */
export function nightAndMorningTrips(rows: ReadonlyArray<{ departuresByHour?: Record<string, number> | null }>, period: PeriodKey, lastBoarding: number | undefined) {
  const only = (keep: (h: number) => boolean) => rows.map(row => ({ departuresByHour: Object.fromEntries(Object.entries(row.departuresByHour ?? {}).filter(([h]) => keep(+h))) }));
  // Atlas-Internal#2107: the 11 PM hour is the night's own (Roam 3's Late read "4 morning trips"), so morning ends where the day's first period starts.
  // CIV-7336: an hour kept as the next day's (28 for 4 AM) is the morning's too where the night's last trip left before the middle of the night.
  const nextDay = (h: number) => h >= 24 && h * 60 >= NIGHT_MIDPOINT_MIN && lastBoarding != null && lastBoarding < NIGHT_MIDPOINT_MIN;
  const isMorning = (h: number) => h < TIME_PERIODS[0].startHour || nextDay(h);
  const night = departuresInPeriodClockHours(only(h => h >= 24 && !nextDay(h)), period, lastBoarding);
  const morning = departuresInPeriodClockHours(only(h => isMorning(h) && !nextDay(h)), period, lastBoarding) + departuresInPeriodClockHours(only(nextDay), period);
  // Round 4 P5: a period with only the next morning's first trips (TTC 510 Overnight: 6 in the 5 AM hour, after the night's last
  // boarding at 1:18 AM) says so too, so "some trips" doesn't read as night service.
  if (!morning || lastBoarding == null || (!night && period !== 'overnight')) return null;
  const hours = [...new Set(rows.flatMap(row => Object.entries(row.departuresByHour ?? {}).filter(([h, n]) => isMorning(+h) && isHourInPeriod(+h, period) && n > 0).map(([h]) => +h % 24)))].sort((a, b) => a - b);
  return { night, morning, firstHour: hours[0], morningHours: `${hours.length > 1 ? 'from' : 'in'} the ${clockTime(hours[0] * 60)} hour` };
}

/** The rows' hours with those up to a last trip after 2 AM counted as that night's (3 as 27), whichever way the file writes them. */
function nightHoursTo<T extends { departuresByHour?: Record<string, number> | null }>(last: number | null, rows: readonly T[]): ReadonlyArray<{ departuresByHour?: Record<string, number> | null }> {
  if (last == null || last < PERIOD_MINUTES.overnight.start) return rows;
  return rows.map(row => {
    const hours: Record<string, number> = {};
    for (const [h, n] of Object.entries(row.departuresByHour ?? {})) { const at = +h < 24 && +h * 60 + MINUTES_PER_DAY <= last ? +h + 24 : +h; hours[at] = (hours[at] ?? 0) + n; }
    return { departuresByHour: hours };
  });
}

/** How a period's meaning starts where its only trips are the next morning's first (Round 4 P5). */
const MORNING_ONLY = 'None run through the night';
/** CIV-7336: that case, read back from the figure, so night_service lists such a route by route_frequency's own test. */
export const onlyMorningTrips = (f: Pick<PeriodFigure, 'waitMinutes' | 'meaning'>): boolean => f.waitMinutes == null && f.meaning?.startsWith(MORNING_ONLY) === true;

/**
 * One period's figure as the map shows it. `waitMinutes` is the number the map colours and filters the route by: the
 * typical wait on the route's least frequent part (its slowest branch or direction). `shown` is the route list's words,
 * which give a range where parts or directions of the route differ ("every 5–16 min", each figure named from the card's
 * lines by rangeWhere) and name a long gap where the route card does.
 */
/**
 * CIV-4938 (#2342): which part of the route runs at the slower figure the map grades by, in the card's own words ("the trips
 * to Boundary Loop"), so "every 23 min" beside "every 3 min" doesn't read as a contradiction (TransLink 99 weekday AM peak:
 * its Boundary Loop short turns run every 23 min, the card's rows every 3). Empty where no single destination has that figure.
 */
export function slowestPartWords(rows: RouteRows['rows'], period: PeriodKey, wait: number | null): string {
  if (wait == null) return '';
  const parts = [...new Set(rows.filter(p => p?.headsign && (p.headwayByPeriod as Record<string, number | null> | undefined)?.[period] === wait).map(p => String(p.headsign).trim()))];
  return parts.length === 1 ? ` (the trips to ${parts[0]})` : '';
}

/**
 * CIV-5058: the card's one "from X" row (buses that start partway along the route, CIV-4956) whose own figure is `wait`, in
 * the card's words, or null. Such a row can set the top of the range or the graded wait, and is no part of the route
 * ("the quietest part"): GO 12 weekday PM peak, "every 30–66 min", where 66 is "from Dundas St. @ Hwy. 407 Park & Ride".
 */
export function startPartwayRow(r: RouteRows, period: PeriodKey, wait: number | null): string | null {
  if (wait == null) return null;
  const hits = cardLinesFor(r, period).flatMap(d => d.lines).filter(l => l.value === headwayEvery(wait));
  return hits.length === 1 && /(^|· )from /.test(hits[0].label) ? hits[0].label : null;
}
const slowerStartPartway = (r: RouteRows, period: PeriodKey, wait: number | null) => { const row = startPartwayRow(r, period, wait); return row ? ` (${startPartwayWords(row)})` : ''; };
const startPartwayWords = (label: string) => `the trips that start partway along it (the card's "${label}" row)`;

/** CIV-5158 (#1589): the route's first or last trip of the day falls inside the period (OC Transpo 7 runs all day, so its PM peak edge is a long first gap, not a start). */
function startsOrStopsIn(r: RouteRows, period: PeriodKey): boolean {
  const runs = routeRuns(r.rows as never, undefined, 'all');
  const { start, end } = PERIOD_MINUTES[period];
  const inside = (m: number | null | undefined) => m != null && [m, m - MINUTES_PER_DAY, m + MINUTES_PER_DAY].some(x => x > start && x < end);
  const first = runs?.first ?? (runs?.hours.length ? runs.hours[0] * 60 : null), last = runs?.last ?? (runs?.hours.length ? (runs.hours[runs.hours.length - 1] + 1) * 60 : null);
  return first == null || last == null || inside(first) || inside(last);
}

/**
 * CIV-5159/CIV-5158 (Atlas-Internal#1590, #1589): where a range's two figures come from, in the card's own lines, never "the
 * quietest part" (CIV-5058). A spread between directions says so (Brampton 501 Zum Queen AM peak, "every 6–12 min": every 6
 * eastbound, every 12 westbound); a top found in one card line names that line in its words (TTC 29 Saturday Late, "every
 * 8–31 min": 31 is only "from Dufferin Gate Loop to Wilson" after 12:47 AM). Anywhere else, the range is the spread of the
 * card's lines, with no part named.
 */
const rangeWhere = (r: RouteRows, period: PeriodKey, value: number, top: number, context?: CardDirectionContext) => rangeWhereIn(cardLinesFor(r, period, context), value, top);
export function rangeWhereIn(dirs: ReadonlyArray<{ direction: string | null; lines: ReadonlyArray<{ label: string; value: string }> }>, value: number, top: number): string {
  const has = (text: string, n: number) => [...text.matchAll(/every (\d+)/g)].some(m => Number(m[1]) === n);
  const where = (n: number) => dirs.flatMap((d, gi) => d.lines.filter(l => has(l.value, n)).map(l => ({ gi, dir: d.direction, line: l })));
  const lo = where(value), hi = where(top);
  const groupsOf = (xs: typeof lo) => [...new Set(xs.map(x => x.gi))];
  const named = (xs: typeof lo) => (xs[0].dir ? ` (${xs[0].dir})` : xs.length === 1 ? ` (the card's "${xs[0].line.label}" line)` : '');
  if (dirs.length === 2 && lo.length && hi.length && groupsOf(lo).length === 1 && groupsOf(hi).length === 1 && groupsOf(lo)[0] !== groupsOf(hi)[0])
    return `${headwayEvery(value)} one way${named(lo)}, ${headwayEvery(top)} the other way${named(hi)}: the range is between the two directions, not parts of the route`;
  if (hi.length === 1) {
    const { dir, line } = hi[0];
    const whole = line.value === headwayEvery(top);
    return `${headwayEvery(value)} to ${headwayEvery(top)} across the card's lines: ${top} is the card's "${line.label}" line${dir ? ` (${dir})` : ''}${whole ? '' : `, only where it reads "${line.value}"`}`;
  }
  return `${headwayEvery(value)} to ${headwayEvery(top)} across the card's lines`;
}

/**
 * CIV-6219: the first trip leaving in a part of the day (minutes) and how many do, from the timetable's starts, else the first or
 * last boarding any of the route's rows gives in it (one is known, not how many); null where none does.
 */
function boardingIn(rows: RouteRows['rows'], period: PeriodKey, tripStarts: readonly number[] | null): { first: number; trips: number } | null {
  // The next morning's first trips are no night service (#2204); route_frequency names them by the timetable's first trip (timetableOnly).
  const inPart = (t: number) => isHourInPeriod(Math.floor(t / 60), period) && (period !== 'overnight' || t >= MINUTES_PER_DAY);
  const starts = (tripStarts ?? []).filter(inPart);
  if (starts.length) return { first: Math.min(...starts), trips: starts.length };
  const times = (['all', 'full'] as const).flatMap(reading => rows.flatMap(row => [boardingFirst(row, reading), boardingLast(row, reading)]))
    .filter((t): t is number => t != null && inPart(t));
  return times.length ? { first: Math.min(...times), trips: 1 } : null;
}

/**
 * CIV-7013 (Atlas-Internal#2182): the most departures any stop has in a part of the day, a stop where buses only arrive or only let
 * people off left out. A last trip that set off earlier still leaves stops after the part of the day begins (PART 17: 6:50 PM from
 * Winston-Salem, 7:10 PM at a stop along the way), though none starts in it and it skips the stop the figures are read at.
 */
function mostLeavingAStop(rows: RouteRows['rows'], period: PeriodKey): number {
  return Math.max(0, ...rows.flatMap(row => {
    const p = row as ShapeProperties;
    const closed = new Set([...(p.arriveOnlyStops ?? []), ...(p.dropOffOnlyStops ?? [])]);
    return Object.entries(p.stopOwnDepartures ?? {}).filter(([id]) => !closed.has(id)).map(([, own]) => own[period] ?? 0);
  }));
}

/** How a figure's meaning says its service doesn't cover the whole period. */
const PARTWAY_WORDS = 'service starts or stops partway through it';

/**
 * `firstStart` (Atlas-Internal#1581): the route's first trip of the day from the timetable, in minutes, as service.first gives
 * it (routeServiceSpan, the one first-trip reading). Where it comes before the hour the route rows' morning trips are counted
 * from, the Overnight words name it (OC Transpo 7 weekday: rows from the 5 AM hour, first trip 4:30 AM).
 * `firstStops` (CIV-6970): that trip's stops where it is a short one before the first full-route bus, so the words say so.
 * `lastGiven` (CIV-7752): the line's last trip as service.last gives it (lineHours), so the Overnight words never name another (CTA 12 on Saturday: 1:18
 * AM, and the rows' 1:22 AM); the trips up to it are the night's (Metro-North Hudson on Sunday: 3:08 AM).
 */
export function periodFigure(r: RouteRows, period: PeriodKey, firstStart: number | null = null, context?: CardDirectionContext, tripStarts: readonly number[] | null = null, firstStops: number | null = null, lastGiven: number | null = null): PeriodFigure {
  // CIV-2953: the route's one reading (shared/routeReading.ts).
  const reading = routeReading(r.rows, period);
  const filter = reading.filterDisplay;
  const text = reading.text(false);
  const waitMinutes = reading.wait;
  // #2190: no trips counted after the route's last boarding, the time serviceSpan gives as its last trip.
  const lastBoarding = routeRuns(r.rows as never, undefined, 'all')?.last;
  const counted = departuresInPeriodClockHours(r.rows as Array<{ departuresByHour?: Record<string, number> | null }>, period, lastBoarding);
  // CIV-6761: a part-week row can read "Irregular" from its flag alone. The trip count and the timetable's own words (how many trips
  // leave, the first at when) say more, so they come first and the list's word is used only without them.
  // CIV-6769: Overnight too, where the lists stay blank (#1322) but the route card says it runs: a day type is a service day until
  // 6 AM, so CyRide 992's 2:00 AM trip on Friday nights is weekday Overnight service.
  // CIV-6822: and where a trip that set off earlier still leaves stops, as the card's row says.
  // CIV-7749: so can a route with a trip or two in the period, for having a trip at all.
  // CIV-8259: so does every on-demand route, which has no wait: its trip count says more.
  const flagOnly = text == null ? partWeekRowsLeavingIn(r.rows, period).length > 0
    : text === IRREGULAR_PERIOD_SHORT_LABEL && (r.rows.every(isOnDemandRoute) || (!routeListNoRegularService(r.rows, period)
      && (partWeekListIrregular(r.rows, period) || filter.tripsOnly === true)));
  const shown = flagOnly ? null : text;
  // #2204 (CIV-4253): a period that holds both the night's last trips and the next morning's first (Overnight 2–6 AM) says
  // which is which, so its count doesn't read as service after the last trip (TTC 504 Saturday: 18 in the 2 AM hour, all
  // boarded by 2:19 AM, and 6 in the 5 AM hour).
  const nightLast = lastBoarding == null ? undefined : lastGiven ?? lastBoarding;
  const sorted = shown == null && counted > 0 ? nightAndMorningTrips(nightHoursTo(lastGiven, r.rows as Array<{ departuresByHour?: Record<string, number> | null }>), period, nightLast) : null;
  // CIV-7752: hours are read along the line, so a bus from before 2 AM can be in them; a later last trip adds none to the night's (SEPTA 109: one, 2:22 AM).
  // Where the last trip leaves before midnight, every one counted is the morning's (MBTA 441/442 on weekdays: 5:30 and 5:45 AM, the second passing its stop after 6).
  const split = !sorted || lastGiven == null ? sorted : lastGiven < MINUTES_PER_DAY ? { ...sorted, night: 0, morning: Math.max(sorted.morning, counted) }
    : { ...sorted, night: Math.min(sorted.night, Math.max(0, counted - sorted.morning)) };
  // CIV-7752: "some trips (N)" gives the number its sentence sorts into night and morning (LIRR 10 on weekdays: 4, not 3; SEPTA T4: 4, not 5, its last at 1:31 AM).
  const trips = !split ? counted : lastGiven != null ? split.night + split.morning : Math.max(counted, split.night + split.morning);
  // CIV-3752: the range shown's words hold, read from the list's own figures (the same ones its words came from, through the
  // one range decision), not parsed back out of the text.
  const list = reading.list;
  const range = shown != null && list.edgeText == null ? frequencyShown(list.sharedHeadway, list.headway, listRangeOptions(list)) : null;
  const topRow = range?.top != null ? startPartwayRow(r, period, range.top) : null;
  const rangeMeaning = range?.top != null ? (topRow ? `${headwayEvery(range.value)} on the busiest part of the route, ${headwayEvery(range.top)} on ${startPartwayWords(topRow)}` : rangeWhere(r, period, range.value, range.top, context)) : null;
  // Atlas-Internal#1380: no figure in shown, the edge only in the card's lines; named the same way, in the card's words.
  // The card's lines are read only for a figureless shown beside a wait (rare), never for every period of every route.
  const cardEdge = shown && waitMinutes != null && minutesInShownText(shown).length === 0
    ? edgeOnlyInCards(shown, waitMinutes, cardLinesFor(r, period, context).flatMap(d => d.lines.map(l => l.value))) : null;
  const edge = edgeWait(shown, waitMinutes) || edgeBehindWait(shown, waitMinutes, filter.edgeText) || cardEdge != null;
  // #1787: the reverse of waitBelowShown (RTD 31 weekday AM peak: waitMinutes 60 beside "every 10 min"). The answer names
  // the slower figure the map grades by, so a model neither drops it nor reads it as the whole route's service.
  const above = !edge && waitAboveShown(shown, waitMinutes)
    ? `Atlas colours and filters this route by ${headwayEvery(waitMinutes)}, the typical wait on its least frequent part or direction${slowestPartWords(r.rows, period, waitMinutes) || slowerStartPartway(r, period, waitMinutes)}, which is slower than anything "shown" gives (${shown}). Give both figures, and say the map grades the route by the slower one.`
    : null;
  const earlierFirst = split && firstStart != null && isHourInPeriod(Math.floor(firstStart / 60), period) && firstStart < split.firstHour * 60 ? firstStart : null;
  // CIV-5538 (Editorial, CIV-4304): "All 3 start the morning" read as "three morning-starting trips" overnight.
  const firstOfMorning = earlierFirst ? `; the first of the morning, from the timetable, leaves at ${serviceClock(earlierFirst)}${firstStops == null ? '' : ` and runs only part of the route (${firstStops} stops)`}` : '';
  const morningTrips = (m: number) => (m === 1 ? 'this 1 is a morning trip' : `these ${m} are morning trips`);
  // #1581 (CIV-5140): the hour is read at the route's measuring stop, so beside an earlier first trip from the timetable
  // (TTC 504 weekday: 4:03 AM) "in the 5 AM hour" read as a contradiction; with earlierFirst the hour is left out.
  const morningHours = earlierFirst ? '' : `, ${split?.morningHours ?? ''}`;
  const splitMeaning = !split ? null
    : split.night ? `Of these ${split.night + split.morning}, ${split.night} ${split.night === 1 ? 'is' : 'are'} the night's last, with the last trip leaving at ${serviceClock(nightLast!)}, and ${split.morning === 1 ? '1 is a morning trip' : `${split.morning} are morning trips`}${morningHours}${firstOfMorning}`
    // A last trip at 2 AM or later is a bus of the night, so the morning's aren't the only ones (TCAT 17: 2:30 AM, which no hour counts).
    : `${nightLast! < PERIOD_MINUTES.overnight.start ? `${MORNING_ONLY}: the` : 'The'} last trip leaves at ${serviceClock(nightLast!)}, and ${morningTrips(split.morning)}${morningHours}${firstOfMorning}`;
  // CIV-6878: a wait faster than everything shown because the card's lines leave out buses on the shared stretch says so, in place of
  // the warning that no cause is known.
  const everyBus = !edge && (waitBelowShown(shown, waitMinutes) || sameGradeBelowShown(shown, waitMinutes)) && cardLeavesOutStretchBuses(r, period, waitMinutes, context)
    ? MCP_ANSWER_NOTES.mapCountsEveryBus(waitMinutes!) : null;
  const meaning = [rangeMeaning, above, everyBus, splitMeaning].filter(Boolean).join('. ');
  // Atlas-Internal#1605: the route's rows count no trip in this part of the day, but its first trip, from the timetable,
  // leaves in it (Kingston Transit 2 weekday: a 4:42 AM trip to the Bus Terminal, Overnight 2–6 AM): not "no service".
  const timetableOnly = shown == null && trips === 0 && firstStart != null && isHourInPeriod(Math.floor(firstStart / 60), period);
  // CIV-6219, CIV-5428: the same for any direction's first or last trip the rows give: it leaves in this part of the day and
  // passes the stops trips are counted at in another (TTC 304 Saturday: 1:40 AM, counted after 2, so Late read "no service").
  // `tripStarts` (the route's timetable starts that day, where the caller has them) also finds a trip in the middle of the day.
  const boardedOnly = shown == null && trips === 0 && !timetableOnly ? boardingIn(r.rows, period, tripStarts) : null;
  // CIV-7013: "no service" only where no bus leaves any stop then.
  const uncounted = shown == null && trips === 0 && !timetableOnly && boardedOnly == null && !flagOnly;
  const stillLeaving = uncounted ? mostLeavingAStop(r.rows, period) : 0;
  // CIV-7221 (Atlas-Internal#2267): a trip the timetable starts then counts whether or not the rows hold a departure for it (AC Transit 701:
  // 3:55 AM, before the 5 AM their hours start at); then no reason is given. One written past 6 AM of the next day (30:00) belongs to that
  // next morning, so it counts only where the rows show buses still leaving stops then, as timetableOnlyRoutes lists it.
  const starts = stillLeaving ? tripStarts : tripStarts?.filter(t => t < PERIOD_MINUTES.overnight.end) ?? null;
  const morningStarts = uncounted ? nextMorningStarts(starts, period) : null;
  const running = !stillLeaving && !morningStarts?.length ? null : morningStarts?.length
    ? { shown: MCP_ANSWER_NOTES.timetableOnlyTrips, meaning: MCP_ANSWER_NOTES.timetableOnlyBoarding(serviceClock(Math.min(...morningStarts)), morningStarts.length, stillLeaving > 0) }
    : { shown: MCP_ANSWER_NOTES.stillRunning, meaning: MCP_ANSWER_NOTES.stillRunningAtStops(stillLeaving, morningStarts != null) };
  // CIV-5924 (Atlas-Internal#1790; accuracy first, manager's pick 1): a wait slower than every shown figure but in the same
  // grade (STM 1 weekday Midday: "every 4 min" beside a wait of 6, the card "every 4 min until 9:17 AM, then every 6 min")
  // gives the card's whole line as shown, so the faster figure isn't read as the whole part of the day.
  const wholeLine = !edge && !meaning && sameGradeAboveShown(shown, waitMinutes) ? cardLineThen(cardLinesFor(r, period, context), waitMinutes!) : null;
  return {
    period: PERIOD_LABELS[period],
    hours: formatPeriodRange(period),
    waitMinutes,
    shown: wholeLine?.value ?? shown ?? (trips > 0 ? someTripsText(trips) : timetableOnly || boardedOnly != null ? MCP_ANSWER_NOTES.timetableOnlyTrips : flagOnly ? IRREGULAR_PERIOD_SHORT_LABEL : running?.shown ?? 'no service'),
    ...(wholeLine ? { meaning: MCP_ANSWER_NOTES.shownWholeCardLine(wholeLine.direction, headwayEvery(waitMinutes)) } : meaning ? { meaning } : timetableOnly ? { meaning: MCP_ANSWER_NOTES.timetableOnlyFirst(serviceClock(firstStart!), firstStops) } : boardedOnly != null ? { meaning: MCP_ANSWER_NOTES.timetableOnlyBoarding(serviceClock(boardedOnly.first), boardedOnly.trips) } : running ? { meaning: running.meaning } : {}),
    // #1711: a range in shown drops the card's edge words (TTC 501 Sunday Late "every 5–10 min" beside a 47 min wait), so
    // the edge the filter read is named here in the card's own words ("every 5 min until 1:13 AM").
    // Atlas-Internal#1380 (CIV-4426): a wait below every shown figure but in the same public grade (TTC 510 Sunday Midday: 5 beside
    // "every 9 min", both ≤10) gets no warning, so the meaning says where the faster figure runs, from the card's own lines.
    ...(!edge && !meaning && sameGradeBelowShown(shown, waitMinutes) ? sameGradeMeaning(shown!, waitMinutes!, cardLinesFor(r, period, context)) : {}),
    ...(edge ? { meaning: `Atlas grades this part of the day as ${headwayEvery(waitMinutes)}, not by the trips that run: ${startsOrStopsIn(r, period) ? PARTWAY_WORDS : 'its first trip in it comes well after it starts, or its last well before it ends'}${cardEdge ? ` (the card: ${cardEdge})` : !edgeWait(shown, waitMinutes) && filter.edgeText ? ` (${filter.edgeText})` : ''}, and Atlas counts the wait to the edge of the period (${formatPeriodRange(period)}). This is Atlas's rule, not a data error.` } : {}),
    ...(!everyBus && waitBelowShown(shown, waitMinutes) ? { warning: `The wait Atlas grades this part of the day by (${headwayEvery(waitMinutes)}) is more frequent than anything this route's list shows (${shown}). Give both figures and say they disagree; Atlas's figures don't say why, so don't give a cause or pick one.` } : {}),
    filter: reading.filter,
  };
}

/** CIV-5924: waitMinutes above every figure shown but in the same public grade, so waitAboveShown stays quiet. */
function sameGradeAboveShown(shown: string | null, waitMinutes: number | null): boolean {
  if (!shown || waitMinutes == null || waitAboveShown(shown, waitMinutes)) return false;
  const mins = minutesInShownText(shown);
  return mins.length > 0 && waitMinutes > Math.max(...mins);
}
/**
 * CIV-5924: the card line that reaches the wait after a faster start ("every 4 min until 9:17 AM, then every 6 min"), the
 * first such line of any direction, with its direction's name; null where no line ends at the wait.
 */
export function cardLineThen(dirs: ReadonlyArray<{ direction?: string | null; lines: ReadonlyArray<{ value: string }> }>, wait: number): { value: string; direction: string | null } | null {
  for (const d of dirs) for (const l of d.lines) {
    const mins = minutesInShownText(l.value);
    if (mins.length > 1 && mins[0] < wait && mins[mins.length - 1] === wait) return { value: l.value, direction: d.direction ?? null };
  }
  return null;
}
/** Atlas-Internal#1380: waitMinutes below every figure shown but in the same public grade, so waitBelowShown stays quiet. */
function sameGradeBelowShown(shown: string | null, waitMinutes: number | null): boolean {
  if (!shown || waitMinutes == null || waitBelowShown(shown, waitMinutes)) return false;
  const mins = minutesInShownText(shown);
  return mins.length > 0 && waitMinutes < Math.min(...mins);
}
/**
 * Atlas-Internal#1380 (CIV-4426): the meaning for a wait in the same grade as, but faster than, every shown figure, where a card
 * line reads "every <wait>": it says where the faster figure runs, in the card's own words (rangeWhereIn). Nothing otherwise.
 */
export function sameGradeMeaning(shown: string, wait: number, dirs: Parameters<typeof rangeWhereIn>[0]): { meaning?: string } {
  if (!dirs.some(d => d.lines.some(l => [...l.value.matchAll(/every (\d+)/g)].some(m => Number(m[1]) === wait)))) return {};
  return { meaning: `The wait Atlas grades this part of the day by (${headwayEvery(wait)}) is faster than the "${shown}" shown, in the same grade: ${rangeWhereIn(dirs, wait, Math.min(...minutesInShownText(shown)))}.` };
}

/**
 * CIV-5287 (Atlas-Internal#1646): where the grade is slower than every direction's first card line (TTC 504 weekday AM peak:
 * graded every 13 beside the card's "every 4" westbound and "every 10, then every 4 from 7:17 AM" eastbound) and nothing else
 * says why, the meaning names the card line the grade comes from, so a model neither drops it nor reads it as the whole route.
 * Null where the grade appears first on some direction's first line, or no line holds it. No figure changes.
 */
export function gradeSlowerThanCardLines(waitMinutes: number | null, directions: ReadonlyArray<{ direction?: string | null; lines: ReadonlyArray<{ label: string; value: string }> }>): string | null {
  if (waitMinutes == null || directions.length === 0) return null;
  const firsts = directions.map(d => minutesInShownText(d.lines[0]?.value ?? '')[0]);
  if (firsts.some(n => n == null || n >= waitMinutes)) return null;
  const from = directions.flatMap(d => d.lines.filter(l => minutesInShownText(l.value)[0] === waitMinutes).map(l => ({ dir: d.direction, l })))[0];
  if (!from) return null;
  return MCP_ANSWER_NOTES.gradeSlowerThanCardLines(waitMinutes, `"${from.l.label}" (${from.dir ? `${from.dir}, ` : ''}"${from.l.value}")`);
}

/** CIV-5967: a route list's words for a part of the day as a schedule line, with both its times ("Every 15 min from 9 AM to 3 PM"). */
export const scheduleInPeriod = (shown: string, period: PeriodKey): string => headwayScheduleLine(shown, clockTime(PERIOD_MINUTES[period].start), clockTime(PERIOD_MINUTES[period].end));

/**
 * CIV-5967: one route's row in a list for a part of the day: its schedule line, then the map's figure in `map`, with the meaning
 * and warning route_frequency gives for it (CIV-5934, Atlas-Internal#1758), so the two tools agree.
 */
export const scheduleRow = (f: { schedule?: string; shown: string; waitMinutes: number | null; meaning?: string; warning?: string }, period: PeriodKey) => ({
  schedule: f.schedule ?? scheduleInPeriod(f.shown, period),
  map: { shown: f.shown, waitMinutes: f.waitMinutes, ...(f.meaning ? { meaning: f.meaning } : {}), ...(f.warning ? { warning: f.warning } : {}) },
});

/**
 * CIV-5967 (Ryan, 2026-12-15, picked 1; "should we really even be using those Frequency Map categorizations"): a part of the day
 * leads with its schedule in plain words; the map's figure for it (shown, waitMinutes, filter, and why they read as they do)
 * comes last, in `map`, for a question about the map. A meaning with no grade beside it (which trips are the night's last) is
 * about the schedule, so it stays outside.
 */
export function periodScheduleFirst(f: ReturnType<typeof periodForAnswer>, schedule: string | null, rest: Record<string, unknown> = {}) {
  const { period, hours, waitMinutes, shown, filter, meaning, warning, ...other } = f;
  const graded = waitMinutes != null || filter?.keptAt != null;
  return {
    period, hours, schedule: schedule ?? scheduleInPeriod(shown, PERIOD_KEYS.find(k => PERIOD_LABELS[k] === period)!),
    ...(meaning && !graded ? { meaning } : {}),
    ...other, ...rest,
    map: { shown, waitMinutes, ...(filter ? { filter } : {}), ...(meaning && graded ? { meaning } : {}), ...(warning ? { warning } : {}) },
  };
}

/**
 * CIV-3695 (#2069): a period figure as route_frequency gives it: the filter's wait and the frequency tier the map's filter
 * keeps the route at (readingKeptAt), in place of the edge-wait bitmask a model can't read. The summary keeps the reading
 * whole, for figurePasses.
 */
export function periodForAnswer(f: PeriodFigure): Omit<PeriodFigure, 'filter' | 'leaves'> & { filter?: { wait: number | null; keptAt: number | null } } {
  const { filter, leaves: _leaves, ...rest } = f;
  const keptAt = filter ? readingKeptAt(filter) : null;
  // CIV-3847 (#2120): the map's filter can keep a route at a tier where the route has no wait of its own (Wichita 13
  // Saturday AM peak: kept at 60, shown "Irregular"); the answer says the two disagree, as the waitMinutes warning does.
  const keptWarning = keptAt != null && f.waitMinutes == null && !rest.warning
    ? `The map's frequency filter keeps this route at ≤${keptAt} min in this part of the day, but Atlas has no regular wait for it and the route's list shows ${rest.shown}. Give both and say they disagree; Atlas's figures don't say why, so don't give a cause or pick one.`
    : null;
  return { ...rest, ...(keptWarning ? { warning: keptWarning } : {}), ...(filter ? { filter: { wait: filter.wait, keptAt } } : {}) };
}

/**
 * CIV-4266: the minutes the route list's words name, for the checks below. "every N" always; with `ranges`, both ends of a
 * range ("every 5–10 min" is 5 and 10, else just 5); with `gaps`, a named gap ("with one 60 min gap" is 60).
 */
export function minutesInShownText(shown: string, { ranges = false, gaps = false }: { ranges?: boolean; gaps?: boolean } = {}): number[] {
  const every = [...shown.matchAll(/every (\d+(?:\.\d+)?)(?:–(\d+(?:\.\d+)?))?/g)]
    .flatMap(m => [Number(m[1]), ...(ranges && m[2] ? [Number(m[2])] : [])]);
  return gaps ? [...every, ...[...shown.matchAll(/(\d+(?:\.\d+)?) min gap/g)].map(m => Number(m[1]))] : every;
}

/**
 * #1952 (CIV-4390): whether the route list's words (`shown`, as route_frequency gives them) reach "every N or better":
 * some "every" figure at or under N, a range by its busiest end ("every 5–16 min" meets 15). "Irregular", a trip count,
 * "no service" and a slower figure ("every 18 min from 3:42 PM" for 15) don't.
 */
export function shownMeets(shown: string | null | undefined, every: number): boolean {
  if (!shown) return false;
  const mins = minutesInShownText(shown);
  return mins.length > 0 && Math.min(...mins) <= every;
}

/**
 * CIV-5687 (Atlas-Internal#1767): whether a part of the day's wait counts the time before its first trip or after its last
 * (settled rule 3), from its words or the meaning periodFigure gave it (a range's words name no end: TTC 501 Sunday Late).
 */
export const startsOrEndsPartway = (f: Pick<PeriodFigure, 'shown' | 'waitMinutes' | 'meaning'>): boolean => edgeWait(f.shown, f.waitMinutes) || (f.meaning?.includes(PARTWAY_WORDS) ?? false);

/**
 * CIV-5687 (Atlas-Internal#1767): a card's schedule as one line with every end time ("Every 5 min from 11 PM until 1:43–1:51 AM"),
 * where its directions and branches all run at one frequency from one time. Null otherwise, or where they end together.
 */
export function scheduleWithEveryEnd(schedule: string | null, period: PeriodKey): string | null {
  const lines = (schedule ?? '').split('; ').map(l => /(?:^|: )(Every \d+ min) from ([^,–]+) to ([^,–]+)$/.exec(l));
  const one = lines[0];
  if (!one || !lines.every(l => l != null && l[1] === one[1] && l[2] === one[2])) return null;
  const ends = lines.flatMap(l => { const m = serviceClockMinutes(l![3]); return m == null ? [] : [m < PERIOD_MINUTES[period].start ? m + MINUTES_PER_DAY : m]; });
  const first = Math.min(...ends), last = Math.max(...ends);
  return ends.length < lines.length || first === last ? null : `${one[1]} from ${one[2]} until ${timeRange(first, last)}`;
}

/**
 * CIV-5687: a list row's figure, with its schedule line wherever scheduleInPeriod's whole part of the day would be wrong. Where service starts or ends inside the period, shown's time can be one direction's (TTC Line 1
 * Saturday Late: until 1:43 AM, while the other way runs to 1:51 AM), so the row's schedule gives every end.
 */
export function listFigure(r: RouteRows, period: PeriodKey, given?: LastBuses, lastGiven: number | null = null): PeriodFigure {
  // CIV-7718: a time the route's own line gives is the list's too, so the two never disagree; one that is still an arrival there is CIV-7477's.
  const own = given?.arrival && new Set(cardPeriodFor(r, period, undefined, undefined, { ...given, arrival: undefined, later: () => null }).schedule?.match(/\d{1,2}(?::\d{2})? [AP]M/g));
  const buses: LastBuses | undefined = own ? { ...given!, arrival: (time, dirId) => (own.has(clockTime(time)) ? null : given!.arrival!(time, dirId)) } : given;
  const read = periodFigure(r, period, null, undefined, null, null, lastGiven), words = buses && /^(?:every|At) /.test(read.shown) ? listWordsLeaving(read.shown, r, period, buses) : null;
  const f = words && words.shown !== read.shown ? { ...read, shown: words.shown } : read;
  // Strategy, 2026-12-27: where a line gives its trips, so does the list, and every direction gives its own line.
  if (words?.trips) {
    // Two shared stretches with no direction named read "Shared stretch: ...; Shared stretch: ..." (NJ Transit 159).
    const lines = cardPeriodFor(r, period, undefined, undefined, { ...buses!, later: () => null }, words.trips).schedule?.replace(/^Shared stretch: ([^;]*); Shared stretch: ([^;]*)$/, 'One way: $1; the other way: $2') ?? null;
    const leaves = busesEachWay(r, period, buses!, words.trips);
    const more = lines ? tripWaysAfter(r, period, buses!, Math.max(PERIOD_MINUTES[period].start, ...timesIn(lines, PERIOD_MINUTES[period].start))) : [];
    if (lines) return { ...read, shown: lines.replace(/(^|: )(Every|At|No) /g, (_, a: string, b: string) => `${a}${b === 'At' ? b : b.toLowerCase()} `), schedule: more.length ? `${lines}. ${buses!.say(more)}` : lines, ...(leaves ? { leaves } : {}) };
  }
  const line = cardPeriodFor(r, period, undefined, undefined, buses), ownLine = line.schedule?.replace(line.others ?? '', '') ?? null;
  // Where every way has one wait and its own hours, a list reads them from the route's own line, so the two never disagree. Not where a way gives trips: Winnipeg 74's two to the university aren't every 33 minutes until 2 AM.
  const ways = /^every /.test(f.shown) ? hoursOfWays(ownLine, period, f.shown) : null, ends = ways ?? (/^every /.test(f.shown) ? serviceEndsIn(r, period, buses) : null);
  // The words' one end can be only one way's (Pace 505 on Saturday: 4:37 PM, and the other way runs to 5:10), and words with only a start name no end (AC Transit NX: from 4:45 PM, and the last at 6:15).
  const plain = /^(every [\d–]+ min) (?:from|until) \d{1,2}(?::\d{2})? [AP]M$/.exec(f.shown)?.[1];
  const everyEnd = /^every \d+ min(?: from | until )/.test(f.shown) ? scheduleWithEveryEnd(ownLine, period)
    ?? (plain && ways && (clockTime(ways.end[0]) !== clockTime(ways.end[1]) || (/ from /.test(f.shown) && ways.end[1] < PERIOD_MINUTES[period].end)) ? scheduleToItsEnds(plain, ways) : null)
    : /^every /.test(f.shown) && !/ [AP]M/.test(f.shown) ? scheduleToItsEnds(f.shown, ends) : null;
  // The buses that leave later from other stops are said as the route's own answer says them (Muni's T on Saturday: to 11:36 PM, and trains until 12:49 AM).
  const whole = everyEnd ?? scheduleInPeriod(f.shown, period), more = buses && /^every /.test(f.shown) ? [...line.laterWays, ...tripWaysAfter(r, period, buses, Math.max(...timesIn(whole, PERIOD_MINUTES[period].start)))] : [];
  const schedule = more.length ? `${whole}. ${buses!.say(more)}` : everyEnd;
  // The map still counts the time to a start or end the words no longer name (QM24, weekday 3–7 PM: "from 4:03 PM" was a bus getting in), so its buses say how often it runs.
  const leaves = f !== read && edgeWait(read.shown, read.waitMinutes) && !edgeWait(f.shown, f.waitMinutes) ? busesEachWay(r, period, buses!, new Set()) : null;
  return { ...f, ...(schedule ? { schedule } : {}), ...(leaves ? { leaves } : {}) };
}

/** Each way's first start and last end in a route's own schedule line, where every way has one wait from one time to another; null otherwise, or where they all fill the part of the day. */
function hoursOfWays(line: string | null, period: PeriodKey, shown: string): { start: [number, number]; end: [number, number] } | null {
  const { start, end } = PERIOD_MINUTES[period], ways = (line ?? '').split('; ').map(l => (/(?:^|: )Every [\d–]+ min from [^,]+ to [^,]+$/.test(l) ? timesIn(l, start) : []));
  // A shared stretch's hours aren't a way's: other buses run past it (CTA Purple Line on Saturday: the stretch to 1:26 AM, trains until 1:58).
  if (!ways.length || ways.some(w => w.length !== 2) || /Shared stretch/.test(line ?? '')) return null;
  // Nor are the hours of buses with another wait than the list's: TCAT 10's own line at midday gives only its "Last Loop" buses, every 24 min to 11:48 AM, and the list's every 12 run on past 3 PM.
  const wait = (l: string) => /every ([\d–]+) min/i.exec(l)?.[1];
  if (!line!.split('; ').some(l => wait(l) === wait(shown))) return null;
  const from = ways.map(w => w[0]), to = ways.map(w => w[1]);
  return from.every(t => t === start) && to.every(t => t === end) ? null : { start: [Math.min(...from), Math.max(...from)], end: [Math.min(...to), Math.max(...to)] };
}

/**
 * CIV-7468: a list's words with no clock time of their own, from the first trip and to the last where service starts or ends inside the
 * part of the day: Montréal's 361 on Saturday night read "Every 30 min from 2 AM to 6 AM", and its last buses leave at 4:29 and 4:52.
 * The directions' own times, as route_frequency gives them; null where they fill the part of the day.
 */
export function scheduleToItsEnds(shown: string, ends: ReturnType<typeof serviceEndsIn>): string | null {
  if (!ends) return null;
  const said = ([low, high]: readonly [number, number]) => (clockTime(low) === clockTime(high) ? clockTime(low) : timeRange(low, high));
  const from = said(ends.start), to = said(ends.end);
  const line = headwayScheduleLine(shown, from, to);
  return clockTime(ends.end[0]) === clockTime(ends.end[1]) ? line : line.replace(` to ${to}`, ` until ${to}`);
}

/** A wait longer than every figure shown, where the shown text says service starts or stops in the period: the wait to the period's edge counted (settled rule 3). */
export function edgeWait(shown: string | null, waitMinutes: number | null): boolean {
  if (!shown || waitMinutes == null || !/\b(until|from)\b/.test(shown)) return false;
  // Atlas-Internal#2077: a range by both ends: TTC 17's evening wait of 22 is "every 16–22 min"'s own slower end, not an edge.
  const shownMins = minutesInShownText(shown, { ranges: true });
  return shownMins.length > 0 && waitMinutes > Math.max(...shownMins);
}

/**
 * #1711: the filter's number comes from service starting or stopping partway through the period (its reading has edge
 * words) and is longer than every figure shown, though shown names no edge (a range drops the card's edge words).
 */
export function edgeBehindWait(shown: string | null, waitMinutes: number | null, edgeText: string | undefined): boolean {
  if (!shown || waitMinutes == null || !edgeText) return false;
  // Both ends of a range ("every 5–10 min" is 5 and 10), so a wait inside the range is never called an edge wait.
  const shownMins = minutesInShownText(shown, { ranges: true });
  return shownMins.length > 0 && waitMinutes > Math.max(...shownMins);
}

/**
 * Atlas-Internal#1380: the card's own edge lines ("every 15 min until 1:03 AM") behind a wait the route list gives no
 * figure for (Guelph 99 weekday Late: "Irregular" beside waitMinutes 85, its cards every 15 until 1:03 AM and until
 * 12:35 AM). The list counts the wait to the edge of the period, so its words have no number to set beside the wait, and
 * the answer needs the card's edge words to say why. Null where shown has a figure (edgeWait and edgeBehindWait read
 * those) or no card line names an edge.
 */
export function edgeOnlyInCards(shown: string | null, waitMinutes: number | null, cardValues: readonly string[]): string | null {
  if (!shown || waitMinutes == null || minutesInShownText(shown).length > 0) return null;
  const edges = [...new Set(cardValues.filter(v => /\b(until|from)\b/.test(v) && minutesInShownText(v).some(m => m < waitMinutes)))];
  return edges.length ? edges.join('; ') : null;
}

/** CIV-5339: a wait's public grade, the first public tier at or above it, or Infinity past the slowest (publicTierOf). */
const grade = (m: number): number => publicTierOf(m) ?? Infinity;

/**
 * #1787: a wait in a slower public grade than every figure the route list shows, counting both ends of a range and a
 * named gap ("every 30 min, with one 60 min gap"). waitMinutes reads the route's least frequent part or direction, which
 * the list's words can leave out. Compared by public grade, as waitBelowShown is: 13 beside "every 10 min" counts (the
 * next grade), 50 beside "every 45 min" doesn't (the same grade).
 */
export function waitAboveShown(shown: string | null, waitMinutes: number | null): boolean {
  if (!shown || waitMinutes == null) return false;
  const shownMins = minutesInShownText(shown, { ranges: true, gaps: true });
  if (!shownMins.length) return false;
  const top = Math.max(...shownMins);
  // #2232: past the slowest public grade every wait is the same grade, so one longer than any shown figure counts too
  // (Metro-North Hudson: waitMinutes 66 beside "every 23–62 min").
  if (grade(waitMinutes) === Infinity && grade(top) === Infinity) return waitMinutes > top;
  return grade(waitMinutes) > grade(top);
}

/**
 * A wait a whole public grade more frequent than the most frequent figure the route list shows (#1666: SEPTA 63 PM
 * peak, waitMinutes 10 beside "every 60 min"). waitMinutes reads the route's slower part, so it should never beat
 * every shown figure; when it lands in a better grade, the two contradict and the answer must say so. Same-grade
 * rounding (36 beside "every 37 min") is not flagged.
 */
export function waitBelowShown(shown: string | null, waitMinutes: number | null): boolean {
  if (!shown || waitMinutes == null) return false;
  const shownMins = minutesInShownText(shown);
  if (!shownMins.length) return false;
  return grade(waitMinutes) < grade(Math.min(...shownMins));
}

export { nextMorningStarts, serviceClock, serviceHourRange, exactFirstMinutes, startsOfDay, serviceClockMinutes, withTimetableFirst, shorterTrips, shorterTripsOf, withoutListedTrips, withDirectionFirsts, withFullRouteFirst, spanFrom, withTimetableLast, serviceSpan } from './serviceSpan';
