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
import { clockTime } from '../../shared/timeText';
import type { TimetableStops } from './timetablePatterns';
import { directionOrigins } from '../../shared/rowOriginLabel';
import { resolveDisplayHeadsign } from '../../shared/headsignDisplay';
import { MINUTES_PER_DAY, PERIOD_KEYS, PERIOD_MINUTES, isHourInPeriod } from '../../shared/config';
import type { FullRouteFirsts } from '../../shared/timetable';
import type { ShorterTrip } from '../../shared/mcpStore';
import { exactFirstMinutes, nextMorningStarts, serviceClock, serviceClockMinutes, serviceSpan, shorterTrips, spanFrom, withFullRouteFirst, withTimetableFirst, withTimetableLast } from './serviceSpan';
import { dayFirstAfterNightTail, startsMayBeNightTail } from '../../shared/timetable';
import { timetableBreaks } from './serviceBreaks';
import type { RouteRows } from './routes';

import { cutList } from '../listCut.js';
import { MCP_ANSWER_NOTES } from '../answerNotes';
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
  return withoutEstimates(cardDirectionsFor(r, period, context, nameOf).map(({ dirId: _dirId, ...d }) => d));
}

/**
 * CIV-5967: a direction's first and last departures of the day at its reading stops, or null where its rows hold none. `surelyFirst`
 * is false where a row counts a trip in an hour before `first`, so nothing is called the day's first on it. `firstStop` and `lastStop`
 * are the stops those two times are read at (CIV-6947).
 */
function directionDay(rows: RouteRows['rows'], dirId: string | number): { first: number; last: number; surelyFirst: boolean; firstStop?: string; lastStop?: string } | null {
  const own = cardRows(rows).filter(p => dirIdNum(p.directionId as string | number | null | undefined) === dirIdNum(dirId));
  const stretches = own.flatMap(p => [directionStretch(p), ...tailStretches(p)]).filter(s => s != null);
  const spans = stretches.flatMap(s => (s.span?.first != null && s.span.last != null ? [{ first: s.span.first, last: s.span.last, stop: s.refStop ?? undefined }] : []));
  if (!spans.length) return null;
  const first = Math.min(...spans.map(s => s.first)), last = Math.max(...spans.map(s => s.last));
  // Hours before the Overnight part starts are the night before's last trips, not this day's first.
  const nightEnds = (PERIOD_MINUTES.overnight.start % MINUTES_PER_DAY) / 60;
  const hours = [...own, ...stretches].flatMap(s => Object.entries(s.departuresByHour ?? {})).filter(([h, n]) => n > 0 && Number(h) >= nightEnds).map(([h]) => Number(h));
  return { first, last, surelyFirst: hours.every(h => h >= Math.floor(first / 60)), firstStop: spans.find(s => s.first === first)?.stop, lastStop: spans.find(s => s.last === last)?.stop };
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
  return { ...start, ...end };
}

/** The clock times in a card line, in order, as minutes of the service day from `from` (a time before it is after midnight). */
const timesIn = (line: string, from: number): number[] => (line.match(/\d{1,2}(?::\d{2})? [AP]M/g) ?? [])
  .flatMap(t => { const m = serviceClockMinutes(t); return m == null ? [] : [m < from ? m + MINUTES_PER_DAY : m]; });

/** The day a direction's lines are read on: its shared stretch's own where its branches share one, else the direction's. */
function lineDay(d: CardLinesDirection & { dirId: string | number }, rows: RouteRows['rows']) {
  const shared = d.lines.length > 1 && isSharedStretchLabel(d.lines[0].label);
  return { shared, day: shared ? stretchDay(rows, d.dirId) : directionDay(rows, d.dirId) };
}

/**
 * CIV-7468: when service runs in a part of the day, over the directions the card shows then: the earliest and latest start, and the earliest
 * and latest end, each the part's own end where a direction runs past it. Null where every direction runs the whole part, or where a
 * direction's day isn't known.
 */
export function serviceEndsIn(r: Pick<RouteRows, 'rows'>, period: PeriodKey): { start: [number, number]; end: [number, number] } | null {
  const part = PERIOD_MINUTES[period], days = cardDirectionsFor(r, period).map(d => lineDay(d, r.rows).day);
  if (!days.length || days.some(d => d == null)) return null;
  const starts = days.map(d => (d!.first > part.start && d!.first < part.end ? d!.first : part.start));
  const ends = days.map(d => (d!.last > part.start && d!.last < part.end ? d!.last : part.end));
  if (starts.every(t => t === part.start) && ends.every(t => t === part.end)) return null;
  return { start: [Math.min(...starts), Math.max(...starts)], end: [Math.min(...ends), Math.max(...ends)] };
}

/**
 * CIV-5967 (Ryan: "The MCP could reply with Starts at X Then every X minutes from X to X"): a part of the day as one line, from
 * the card's own lines and times. Directions that run alike are said once; otherwise each is named. A direction whose branches share
 * a stretch gives that stretch's line (its branches stay in cardLines). Null where the card shows no service. `stops`: the stop each
 * direction's own first or last time in the line is read at (CIV-6947); none where its two times are read at different stops.
 */
function scheduleOf(dirs: ReadonlyArray<CardLinesDirection & { dirId: string | number }>, rows: RouteRows['rows'], period: PeriodKey): { text: string | null; stops: ReadonlyMap<string | number, string> } {
  const stops = new Map<string | number, string>();
  const part = PERIOD_MINUTES[period];
  const parts = dirs.flatMap(d => {
    const { shared, day } = lineDay(d, rows);
    // Where the direction's day starts or ends inside this part, the line runs from or to that trip, not the part's own end. A
    // branch's own line keeps the part's ends: the direction's first trip may be another branch's.
    const whole = shared || d.lines.length === 1;
    const within = (m: number | undefined, otherwise: number) => clockTime(whole && m != null && m > part.start && m < part.end ? m : otherwise);
    return (shared ? cutList(d.lines, 1).rows : d.lines).map(l => {
      const bus = firstBusNamed(l.value);
      // The line's own times win: a first or last trip that contradicts one (Cincinnati Metro 43 Saturday Late, "until 12:09 AM"
      // beside a recorded last trip of 11:37 PM) isn't used, so a line never runs backwards.
      const named = timesIn(l.value, part.start);
      const start = within(named.some(t => day != null && t < day.first) ? undefined : day?.first, part.start);
      const end = within(named.some(t => day != null && t > day.last) ? undefined : day?.last, part.end);
      const text = headwayScheduleLine(l.value, start, end, bus != null && day != null && day.surelyFirst && clockTime(day.first) === bus);
      const said = (t: string, at: number) => t !== clockTime(at) && text.includes(t);
      const at = [...(said(start, part.start) ? [day?.firstStop] : []), ...(said(end, part.end) ? [day?.lastStop] : [])];
      if (at[0] && at.every(stop => stop === at[0])) stops.set(d.dirId, at[0]);
      return {
        where: [d.direction, d.lines.length > 1 || !d.direction ? l.label : null].filter(Boolean).join(', '),
        alone: d.lines.length === 1 ? '' : shared ? `${l.label}: ` : null,
        text,
      };
    });
  });
  if (!parts.length) return { text: null, stops };
  if (parts[0].alone != null && parts.every(p => p.alone === parts[0].alone && p.text === parts[0].text)) return { text: `${parts[0].alone}${parts[0].text}`, stops };
  return { text: parts.map(p => `${p.where}: ${p.text}`).join('; '), stops };
}

/** CIV-6523: the lines as the answer gives them, without the minutes route_frequency's note reads. */
export const withoutEstimates = (dirs: readonly CardLinesDirection[]): CardLinesDirection[] =>
  dirs.map(d => ({ ...d, lines: d.lines.map(({ estimated: _estimated, ...line }) => line) }));

/** CIV-5967: route_frequency's part of the day: the card's lines and the one schedule line made from them, from one read of the card. */
export function cardPeriodFor(r: Pick<RouteRows, 'rows'>, period: PeriodKey, context?: CardDirectionContext, nameOf?: (stopId: string) => string | null): { cardLines: CardLinesDirection[]; schedule: string | null } {
  const dirs = cardDirectionsFor(r, period, context, nameOf);
  const { text, stops } = scheduleOf(dirs, r.rows, period);
  // CIV-6947 (Atlas-Internal#2157): a time only the schedule line gives ("every 61 min from 3 PM to 6:29 PM") names its stop too.
  const cardLines = dirs.map(({ dirId, ...d }) => {
    const stop = d.readAt ? undefined : stops.get(dirId), at = stop && nameOf ? nameOf(stop) : null;
    // Beside a shared stretch, a branch line's own times can be read at another stop (Atlas-Internal#2106).
    const sharedOnly = d.lines.length > 1 && isSharedStretchLabel(d.lines[0].label) && d.lines.slice(1).some(l => CLOCK_IN_LINE.test(l.value));
    return at ? { ...d, readAt: at, ...(sharedOnly ? { readAtLine: d.lines[0].label } : {}) } : d;
  });
  return { cardLines, schedule: text };
}

function cardDirectionsFor(r: Pick<RouteRows, 'rows'>, period: TimePeriod, context?: CardDirectionContext, nameOf?: (stopId: string) => string | null): Array<CardLinesDirection & { dirId: string | number }> {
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
      return { dirId: g.dirId, direction: g.boundLabel ?? null, lines, ...(at ? { readAt: at } : {}), ...(at && sharedLine && rowClock ? { readAtLine: sharedLine.label } : {}) };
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

/** The card's one model for a part of the day, or null where the card shows no service in it (CIV-4789 reads the same model for branch figures). */
export function cardModelFor(r: Pick<RouteRows, 'rows'>, period: TimePeriod, context?: CardDirectionContext): RouteCardModel | null {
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

export function directionSpansFor(r: Pick<RouteRows, 'rows'> & Partial<RouteRows>, context: CardDirectionContext | undefined, nameOf: (stopId: string) => string | null, startsByHeadsign?: ReadonlyMap<string, readonly number[]> | null, startsByDirection?: ReadonlyMap<number, readonly number[]> | null, fullFirsts?: FullRouteFirsts | null, timetableStops?: TimetableStops | null): DirectionSpan[] {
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
      ...(best && atStop ? { lastAtLineStop: { stop: atStop, time: serviceClock(best.last) } } : {}),
    };
  });
}
