import { periodWithHours } from '../shared/config';
import * as data from './atlasData';
import { NEARBY_SEARCH_METERS } from '../shared/rules/limits';
import { needAgency, needPeriod, validThrough, SOURCE, nowAt, nowBlock, nearSchedule, type Args, cutList } from './toolHelpers';
import { figuresAreTodays, outToday, unsureToday } from './todayService';
import { isNow } from './nowClock';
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
    const res = now
      ? await data.routesNear(a, String(place ?? ''), metres != null ? Number(metres) : NEARBY_SEARCH_METERS, w => routeServiceSpan(a.slug, w, now.day), now.day)
      : asked ? await data.routesNear(a, String(place ?? ''), metres != null ? Number(metres) : NEARBY_SEARCH_METERS, w => routeServiceSpan(a.slug, w, asked.day), asked.day)
      : await data.routesNear(a, String(place ?? ''), metres != null ? Number(metres) : NEARBY_SEARCH_METERS, w => routeServiceSpan(a.slug, w, 'Weekday'));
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
    if (asked && inPeriod) return { agency: a.name, place, day: asked.day, period: periodWithHours(asked.key), ...res, routes: res.routes.map(r => ({ ...r, schedule: nearSchedule(r, asked.day, inPeriod.get(r.route)?.schedule) })), scheduleNote: MCP_ANSWER_NOTES.nearScheduleWholeRoute, ownFiguresNote, ...everyRowNote, scheduleValidThrough: validThrough(a), source: SOURCE };
    if (!now) return { agency: a.name, place, ...res, ownFiguresNote, ...everyRowNote, scheduleValidThrough: validThrough(a), source: SOURCE };
    // when "now" (#1627): each route's service in the current part of the day, on that same service day.
    const today = new Map((await data.routeList(a, now.day)).map(r => [r.name, { shown: r.figures[now.period]?.shown, ids: r.routeIds }]));
    const noFigures = MCP_ANSWER_NOTES.nearNoFigures(now.day), todays = figuresAreTodays(now.service);
    const listed = res.routes.map(r => ({ ...r, now: outToday(now.service, today.get(r.route)?.ids ?? []) ? 'no service' : nearSchedule(r, now.day, today.get(r.route)?.shown) }));
    // CIV-7507: where today's date doesn't run that day's timetable, its figures are never called now's.
    const routes = listed.map(({ now: schedule, ...r }) => {
      const unsure = todays ? unsureToday(now.service, today.get(r.route)?.ids ?? []) : null;
      return todays && !unsure ? { ...r, now: schedule } : { ...r, ...(unsure ? { today: unsure } : {}), ordinarySchedule: schedule };
    });
    return { agency: a.name, place, ...nowBlock(now, now.day, listed.every(r => r.now === 'no service'), { names: new Set(res.routes.map(r => r.route)) }), ...(todays && listed.some(r => r.now === noFigures) && listed.every(r => r.now === 'no service' || r.now === noFigures) ? { nowNote: MCP_ANSWER_NOTES.nowNoneShown(now) } : {}), day: now.day, ...res, routes, scheduleNote: MCP_ANSWER_NOTES.nearScheduleWholeRoute, ownFiguresNote, ...everyRowNote, scheduleValidThrough: validThrough(a), source: SOURCE };
  },
};
