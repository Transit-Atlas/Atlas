import { formatPeriodRange, periodWithHours } from '../shared/config';
import * as data from './atlasData';
import { NEARBY_SEARCH_METERS } from '../shared/rules/limits';
import { needAgency, needPeriod, validThrough, SOURCE, nowAt, nowBlock, nearSchedule, type Args, cutList, estimatedTimesField } from './toolHelpers';
import { figuresAreTodays, outToday, unsureToday } from './todayService';
import { isNow } from './nowClock';
import { atOneStop, nearOwnStops } from './nearOwnStops';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { routeServiceSpan } from './routeSpanTools';

/** routes_near: every route that stops near a place, with its hours, and with "now" what each runs in this part of the day. */
export const nearHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  routes_near: async ({ agency: q, place, metres, when, period: p, day: d }) => {
    const a = await needAgency(q);
    // #1750: with "now", the first and last trips and each route's now figure read one service day, the one now falls in
    // (4:42 AM Monday is Sunday's service); without it, Weekday.
    const now = isNow(when) ? await nowAt(a) : null;
    // CIV-6644 (#1757, #1826): a part of the day asked gives each route's schedule here, so no second list is joined.
    const asked = !now && p != null ? { key: needPeriod(p), day: data.parseDay(d) } : null;
    const day = now?.day ?? asked?.day ?? 'Weekday', part = now?.period ?? asked?.key ?? null;
    // CIV-7339: each route's own departures from the listed stops, so none is given a wait its buses don't keep there.
    const own = await nearOwnStops(a, day, part);
    const { notLeaving, ...res } = await data.routesNear(a, String(place ?? ''), metres != null ? Number(metres) : NEARBY_SEARCH_METERS, w => routeServiceSpan(a.slug, w, day), day, own.leavingFrom) as Awaited<ReturnType<typeof data.routesNear>> & { notLeaving?: string[] };
    const notLeavingFields = notLeaving ? { notLeaving: MCP_ANSWER_NOTES.nearNotLeaving(notLeaving, day, part && formatPeriodRange(part), own.readOn) } : {};
    // Atlas-Internal#1849 (CIV-5954): the closest stop names sit at separate sites; each is offered, none is answered for.
    if ('sites' in res && res.sites) return { agency: a.name, place, routes: [], places: res.sites.map(names => cutList(names, 3).rows), note: MCP_ANSWER_NOTES.severalPlaces(res.sites.length), scheduleValidThrough: validThrough(a) };
    if (!res.matchedStops.length) {
      // CIV-5278 (Atlas-Internal#1637): the closest stop names, so "Downtown Brampton Terminal" offers "Downtown Terminal".
      const closest = await data.closestStopNames(a, String(place));
      return { agency: a.name, place, routes: [], ...(closest.length ? { closest } : {}), note: closest.length ? MCP_ANSWER_NOTES.noPlaceMatchClosest : MCP_ANSWER_NOTES.noPlaceMatch, scheduleValidThrough: validThrough(a) };
    }
    const ownFiguresNote = MCP_ANSWER_NOTES.ownFigure(MCP_ANSWER_NOTES.ownFigureNear);
    // Atlas-Internal#1823, #1826 (round b3): answers named one or a few of the routes listed here, as if they were all.
    const everyRowNote = res.routes.length > 1 ? { everyRowNote: MCP_ANSWER_NOTES.giveEveryRow(res.routes.length, 'routes') } : {};
    const inPeriod = asked && new Map((await data.routeList(a, asked.day)).map(r => [r.name, r.figures[asked.key] && { shown: r.figures[asked.key].shown, schedule: data.scheduleRow(r.figures[asked.key], asked.key).schedule }] as const));
    const atStopNote = (schedules: string[]) => (schedules.some(atOneStop) ? { atStopNote: MCP_ANSWER_NOTES.nearAtStop, ...estimatedTimesField(own.namesEstimatedTime) } : {});
    if (asked && inPeriod) {
      const routes = res.routes.map(r => {
        const figure = inPeriod.get(r.route);
        return { ...r, schedule: nearSchedule(r, asked.day, figure && own.schedule(r.route, r.stops, figure.shown, { whole: figure.schedule, withHours: w => data.scheduleInPeriod(w, asked.key) })) };
      });
      return { agency: a.name, place, day: asked.day, period: periodWithHours(asked.key), ...notLeavingFields, ...atStopNote(routes.map(r => r.schedule)), ...res, routes, scheduleNote: MCP_ANSWER_NOTES.nearScheduleWholeRoute, ownFiguresNote, ...everyRowNote, scheduleValidThrough: validThrough(a), source: SOURCE };
    }
    if (!now) return { agency: a.name, place, ...notLeavingFields, ...res, ownFiguresNote, ...everyRowNote, scheduleValidThrough: validThrough(a), source: SOURCE };
    // when "now" (#1627): each route's service in the current part of the day, on that same service day.
    const today = new Map((await data.routeList(a, now.day)).map(r => [r.name, { shown: r.figures[now.period]?.shown, ids: r.routeIds }]));
    const noFigures = MCP_ANSWER_NOTES.nearNoFigures(now.day), todays = figuresAreTodays(now.service);
    const listed = res.routes.map(r => ({ ...r, now: outToday(now.service, today.get(r.route)?.ids ?? []) ? 'no service' : nearSchedule(r, now.day, today.get(r.route)?.shown && own.schedule(r.route, r.stops, today.get(r.route)!.shown!)) }));
    // CIV-7507: where today's date doesn't run that day's timetable, its figures are never called now's.
    const routes = listed.map(({ now: schedule, ...r }) => {
      const unsure = todays ? unsureToday(now.service, today.get(r.route)?.ids ?? []) : null;
      return todays && !unsure ? { ...r, now: schedule } : { ...r, ...(unsure ? { today: unsure } : {}), ordinarySchedule: schedule };
    });
    return { agency: a.name, place, ...nowBlock(now, now.day, !notLeaving && listed.every(r => r.now === 'no service'), { names: new Set(res.routes.map(r => r.route)) }), ...(todays && listed.some(r => r.now === noFigures) && listed.every(r => r.now === 'no service' || r.now === noFigures) ? { nowNote: MCP_ANSWER_NOTES.nowNoneShown(now) } : {}), day: now.day, ...notLeavingFields, ...atStopNote(listed.map(r => r.now)), ...res, routes, scheduleNote: MCP_ANSWER_NOTES.nearScheduleWholeRoute, ownFiguresNote, ...everyRowNote, scheduleValidThrough: validThrough(a), source: SOURCE };
  },
};
