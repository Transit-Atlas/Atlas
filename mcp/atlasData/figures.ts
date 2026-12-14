import type { PeriodFigure } from '../../shared/mcpStore';
import { PERIOD_LABELS, formatPeriodRange, type PeriodKey } from '../../shared/config';
import { publicTierOf } from '../../shared/rules/frequency';
import { readingKeptAt } from '../../shared/routeHeadwayFilter';
import { clockTime } from '../../shared/timeText';
import { routeReading } from '../../shared/routeReading';
import { listRangeOptions } from '../../shared/effectiveHeadway';
import { departuresInPeriodClockHours, routeRuns } from '../../shared/routeRuns';
import { headwayEvery } from '../../shared/headwayText';
import { frequencyShown } from '../../shared/frequencyDisplay';
import { MINUTES_PER_DAY, PERIOD_MINUTES, SPARKLINE_START_HOUR, isHourInPeriod } from '../../shared/rules/periods';
import { nightGradeOf, runsThroughNight } from './night';
import type { RouteRows } from './routes';
import { cardLinesFor, cardRows, type CardDirectionContext } from './cardLines';
import { MCP_ANSWER_NOTES } from '../answerNotes';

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
  const isMorning = (h: number) => h < 24;
  const night = departuresInPeriodClockHours(only(h => h >= 24), period, lastBoarding);
  const morning = departuresInPeriodClockHours(only(isMorning), period, lastBoarding);
  // Round 4 P5: a period with only the next morning's first trips (TTC 510 Overnight: 6 in the 5 AM hour, after the night's last
  // boarding at 1:18 AM) says so too, so "some trips" doesn't read as night service.
  if (!morning || lastBoarding == null || (!night && period !== 'overnight')) return null;
  const hours = [...new Set(rows.flatMap(row => Object.entries(row.departuresByHour ?? {}).filter(([h, n]) => isMorning(+h) && isHourInPeriod(+h, period) && n > 0).map(([h]) => +h)))].sort((a, b) => a - b);
  return { night, morning, firstHour: hours[0], morningHours: `${hours.length > 1 ? 'from' : 'in'} the ${clockTime(hours[0] * 60)} hour` };
}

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
 * `firstStart` (Atlas-Internal#1581): the route's first trip of the day from the timetable, in minutes, as service.first gives
 * it (routeServiceSpan, the one first-trip reading). Where it comes before the hour the route rows' morning trips are counted
 * from, the Overnight words name it (OC Transpo 7 weekday: rows from the 5 AM hour, first trip 4:30 AM).
 */
export function periodFigure(r: RouteRows, period: PeriodKey, firstStart: number | null = null, context?: CardDirectionContext): PeriodFigure {
  // CIV-2953: the route's one reading (shared/routeReading.ts).
  const reading = routeReading(r.rows, period);
  const filter = reading.filterDisplay;
  const shown = reading.text(false);
  const waitMinutes = reading.wait;
  // #2190: no trips counted after the route's last boarding, the time serviceSpan gives as its last trip.
  const lastBoarding = routeRuns(r.rows as never, undefined, 'all')?.last;
  const trips = departuresInPeriodClockHours(r.rows as Array<{ departuresByHour?: Record<string, number> | null }>, period, lastBoarding);
  // #2204 (CIV-4253): a period that holds both the night's last trips and the next morning's first (Overnight 2–6 AM) says
  // which is which, so its count doesn't read as service after the last trip (TTC 504 Saturday: 18 in the 2 AM hour, all
  // boarded by 2:19 AM, and 6 in the 5 AM hour).
  const split = shown == null && trips > 0 ? nightAndMorningTrips(r.rows as Array<{ departuresByHour?: Record<string, number> | null }>, period, lastBoarding) : null;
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
  const firstOfMorning = earlierFirst ? `; the first of the morning, from the timetable, leaves at ${serviceClock(earlierFirst)}` : '';
  const morningTrips = (m: number) => (m === 1 ? 'this 1 is a morning trip' : `these ${m} are morning trips`);
  // #1581 (CIV-5140): the hour is read at the route's measuring stop, so beside an earlier first trip from the timetable
  // (TTC 504 weekday: 4:03 AM) "in the 5 AM hour" read as a contradiction; with earlierFirst the hour is left out.
  const morningHours = earlierFirst ? '' : `, ${split?.morningHours ?? ''}`;
  const splitMeaning = !split ? null
    : split.night ? `Of these ${split.night + split.morning}, ${split.night} are the night's last, with the last boarding at ${serviceClock(lastBoarding!)}, and ${split.morning} are morning trips${morningHours}${firstOfMorning}`
    : `None run through the night: the last boarding is at ${serviceClock(lastBoarding!)}, and ${morningTrips(split.morning)}${morningHours}${firstOfMorning}`;
  const meaning = [rangeMeaning, above, splitMeaning].filter(Boolean).join('. ');
  // Atlas-Internal#1605: the route's rows count no trip in this part of the day, but its first trip, from the timetable,
  // leaves in it (Kingston Transit 2 weekday: a 4:42 AM trip to the Bus Terminal, Overnight 2–6 AM): not "no service".
  const timetableOnly = shown == null && trips === 0 && firstStart != null && isHourInPeriod(Math.floor(firstStart / 60), period);
  return {
    period: PERIOD_LABELS[period],
    hours: formatPeriodRange(period),
    waitMinutes,
    shown: shown ?? (trips > 0 ? someTripsText(trips) : timetableOnly ? MCP_ANSWER_NOTES.timetableOnlyTrips : 'no service'),
    ...(meaning ? { meaning } : timetableOnly ? { meaning: MCP_ANSWER_NOTES.timetableOnlyFirst(serviceClock(firstStart!)) } : {}),
    // #1711: a range in shown drops the card's edge words (TTC 501 Sunday Late "every 5–10 min" beside a 47 min wait), so
    // the edge the filter read is named here in the card's own words ("every 5 min until 1:13 AM").
    // Atlas-Internal#1380 (CIV-4426): a wait below every shown figure but in the same public grade (TTC 510 Sunday Midday: 5 beside
    // "every 9 min", both ≤10) gets no warning, so the meaning says where the faster figure runs, from the card's own lines.
    ...(!edge && !meaning && sameGradeBelowShown(shown, waitMinutes) ? sameGradeMeaning(shown!, waitMinutes!, cardLinesFor(r, period, context)) : {}),
    ...(edge ? { meaning: `Atlas grades this part of the day as ${headwayEvery(waitMinutes)}, not by the trips that run: ${startsOrStopsIn(r, period) ? 'service starts or stops partway through it' : 'its first trip in it comes well after it starts, or its last well before it ends'}${cardEdge ? ` (the card: ${cardEdge})` : !edgeWait(shown, waitMinutes) && filter.edgeText ? ` (${filter.edgeText})` : ''}, and Atlas counts the wait to the edge of the period (${formatPeriodRange(period)}). This is Atlas's rule, not a data error.` } : {}),
    ...(waitBelowShown(shown, waitMinutes) ? { warning: `waitMinutes (${headwayEvery(waitMinutes)}) is more frequent than anything this route's list shows (${shown}). Give both figures and say they disagree; Atlas's figures don't say why, so don't give a cause or pick one.` } : {}),
    filter: reading.filter,
  };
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
  return { meaning: `waitMinutes (${headwayEvery(wait)}) is faster than the "${shown}" shown, in the same grade: ${rangeWhereIn(dirs, wait, Math.min(...minutesInShownText(shown)))}.` };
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

/**
 * CIV-3695 (#2069): a period figure as route_frequency gives it: the filter's wait and the frequency tier the map's filter
 * keeps the route at (readingKeptAt), in place of the edge-wait bitmask a model can't read. The summary keeps the reading
 * whole, for figurePasses.
 */
export function periodForAnswer(f: PeriodFigure): Omit<PeriodFigure, 'filter'> & { filter?: { wait: number | null; keptAt: number | null } } {
  const { filter, ...rest } = f;
  const keptAt = filter ? readingKeptAt(filter) : null;
  // CIV-3847 (#2120): the map's filter can keep a route at a tier where the route has no wait of its own (Wichita 13
  // Saturday AM peak: kept at 60, shown "Irregular"); the answer says the two disagree, as the waitMinutes warning does.
  const keptWarning = keptAt != null && f.waitMinutes == null && !rest.warning
    ? `The map's frequency filter keeps this route at ≤${keptAt} min in this part of the day, but waitMinutes has no figure and "shown" gives ${rest.shown}. Give both and say they disagree; Atlas's figures don't say why, so don't give a cause or pick one.`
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

/** A wait longer than every figure shown, where the shown text says service starts or stops in the period: the wait to the period's edge counted (settled rule 3). */
export function edgeWait(shown: string | null, waitMinutes: number | null): boolean {
  if (!shown || waitMinutes == null || !/\b(until|from)\b/.test(shown)) return false;
  const shownMins = minutesInShownText(shown);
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

/** The first and last departures of the day, and any break inside it, as clock times. */
/** A clock time in the service day, said as a rider hears it: a trip at 28:23 leaves at 4:23 AM after midnight (CIV-1840: the 329's last trip read as before its first). */
export const serviceClock = (minutes: number) => `${clockTime(minutes)}${minutes >= MINUTES_PER_DAY ? ' (after midnight)' : ''}`;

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

/**
 * Atlas-Internal#1653 (CIV-5380): a line's first trip from its directions' own firsts (directionSpansFor), where one is earlier:
 * GO Barrie on a Saturday read "first 3:17 PM", a time at a stop along the line, beside its southbound's 2:05 PM from Allandale
 * Waterfront. An hour-only first ("during the 3 PM hour") is replaced by a direction's exact first before that hour ends.
 */
export function withDirectionFirsts<S extends { first: string | null }>(span: S | null, directions: ReadonlyArray<{ first: string | null }>): S | null {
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
