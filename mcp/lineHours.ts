/**
 * CIV-7740: a route's first and last trips on a day, with its directions' own: the one function route_frequency gives them from, and
 * the lists read ready-made (RouteSummary.hours, made by the build from this), so a list never disagrees with the route's own answer.
 */
import type { DayType } from '../shared/rules/days';
import type { RouteSummary } from '../shared/mcpStore';
import { MINUTES_PER_DAY } from '../shared/rules/periods';
import { rowFullFirsts, type FullRouteFirsts } from '../shared/timetable';
import * as data from './atlasData';
import { directionSpansFor, type CardDirectionContext, type DirectionSpan, type LastBuses } from './atlasData/cardLines';
import { latestLastGiven, startsGiven } from './atlasData/directionStop';
import { withBoardableTrips } from './atlasData/boardableSpan';
import type { RouteRows } from './atlasData/routes';
import { readServiceSpan } from './routeSpanTools';
import * as trips from './tripData';
import { ownDayStarts } from '../shared/nightStarts';
import type { timetableStopsFor } from './timetableStops';

type Span = NonNullable<RouteSummary['span']>;
export interface LineHours { span: Span | null; directionSpans: DirectionSpan[]; oneStopSpans: DirectionSpan[]; fullFirsts: FullRouteFirsts | null; startsByDirection: Map<number, number[]> | null; /** CIV-7752: those with the night before's left out and this night's in (ownDayStarts). */ dayStarts: Map<number, number[]> | null }

export async function lineHours(agency: { slug: string }, r: RouteRows, found: RouteSummary, day: DayType, by: { nameOf: (stopId: string) => string | null; context?: CardDirectionContext; ownStops?: Awaited<ReturnType<typeof timetableStopsFor>>; lastBuses?: LastBuses }): Promise<LineHours> {
  const { slug } = agency, ids = found.routeIds, allNight = data.runsThroughNight(found.night);
  const startsByDirection = await trips.routeStartsByDirection(slug, ids, day).catch(() => null);
  if (allNight) return { span: null, directionSpans: [], oneStopSpans: [], fullFirsts: null, startsByDirection, dayStarts: startsByDirection };
  const fullFirsts = await trips.routeFullFirsts(slug, ids, day, rowFullFirsts(r.rows as never)).then(full => full ?? trips.routeFirstsPastShortTrips(slug, found, day)).catch(() => null);
  const directionSpans = directionSpansFor(r, by.context, by.nameOf, await trips.routeStartsByHeadsign(slug, ids, day).catch(() => null), startsByDirection, fullFirsts, by.ownStops, by.lastBuses);
  const oneStopSpans = directionSpans.length ? await trips.spansAtOneStop(slug, ids, day, r.rows, directionSpans, by.nameOf, fullFirsts) : [];
  // Atlas-Internal#1653 (CIV-5380): the line's first is never later than a direction's own first (GO Barrie, Saturday), as it is given below (CIV-7070: DRT 901).
  // Nor does its last bus set off before a direction's last does: one timed further along is taken back to when that trip starts (LA Metro 81: 3:55 AM; REM A1: 1:26, not 1:44).
  const boardable = await trips.boardableTrips(slug, ids, day).catch(() => null);
  const given = data.withTimetableLast(data.withDirectionFirsts(data.withDirectionFirsts(await readServiceSpan(slug, found, day), directionSpans, fullFirsts?.line), startsGiven(oneStopSpans)), boardable ? latestLastGiven(oneStopSpans) : null);
  // A last is said beside the rest of that night, which is the next day's timetable (NJ Transit 505, Sunday night: the weekday file's).
  const next = trips.dayAfter(day);
  const nextDay = !boardable || next === day ? boardable?.boardable : (await trips.boardableTrips(slug, ids, next).catch(() => null))?.boardable ?? [];
  // Friday's is Saturday's file, which a weekday's last can come from.
  const last = data.serviceClockMinutes(given?.last ?? ''), early = last == null ? null : last - MINUTES_PER_DAY;
  const saturday = day === 'Weekday' && early != null && early >= 0 && !boardable?.runs.some(([start, end]) => Math.floor(start) <= early && early <= Math.ceil(end)) ? (await trips.boardableTrips(slug, ids, 'Saturday').catch(() => null))?.boardable : undefined;
  const before = await trips.startsDayBefore(slug, ids, day).catch(() => null);
  const line = given && boardable ? withBoardableTrips(given, boardable.boardable, boardable.runs, nextDay, saturday, before, !directionSpans.length) : given;
  const nextStarts = await trips.routeStartsByDirection(slug, ids, next).catch(() => null);
  const dayStarts = startsByDirection && before && nextStarts ? new Map([...startsByDirection].map(([dir, own]) => [dir, ownDayStarts(own, before.get(dir) ?? [], nextStarts.get(dir) ?? [], data.exactFirstMinutes(line))])) : startsByDirection;
  return { span: line, directionSpans, oneStopSpans, fullFirsts, startsByDirection, dayStarts };
}

/** The directions that give a last, or a later trip from another stop, after the line's own last trip has set off; null where none does. */
export const lastLater = (spans: readonly DirectionSpan[], last: string | null | undefined): string[] | null => {
  const line = last == null ? null : data.serviceClockMinutes(last), later = line == null ? [] : spans.filter(s => (latestLastGiven([s]) ?? 0) > line);
  return later.length ? later.flatMap(s => s.direction ?? []) : null;
};

/** What the lists keep of it: absent for a route that runs all night, which has no first or last trip. */
export const hoursOf = (span: Span | null): Pick<RouteSummary, 'hours'> => {
  if (!span) return {};
  const { breaks: _breaks, ...hours } = span;
  return { hours };
};
