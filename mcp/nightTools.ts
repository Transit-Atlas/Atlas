/**
 * night_service (CIV-2080, narrowed: late-night frequency by period; routes_by_hours already gives first and last
 * trips): an agency's routes that run through the night, by the Night Service page's own rule and grades
 * (shared/nightService.ts: a departure every 30, 60 or 90 min or better from 2 to 5 AM), with each route's Late and
 * Overnight figures as route_frequency gives them.
 */
import { NIGHT_GRADES, NIGHT_GRADE_WIDEST, OVERNIGHT_NIGHT_GRADE, type NightServiceFrequency, NIGHT_HOURS_LABEL } from '../shared/nightService';
import { routeName } from './routeName';
import { periodWithHours } from '../shared/config';
import { compareRouteNumber } from '../shared/sortCompare';
import { nightRuleText } from '../shared/researchRules';
import { headwayOrBetter } from '../shared/headwayText';
import * as data from './atlasData';
import { morningOnlyFirst, timetableOnlyRoutes } from './timetableOnly';
import { onlyMorningTrips, scheduleRow } from './atlasData/figures';
import { needAgency, SOURCE, validThrough, type Args } from './toolHelpers';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { nightHoldsOnPart } from './nightPartOfRoute';
import { inputError } from '../shared/mcpInputError';

const LATE_PERIODS = ['late', 'overnight'] as const;
type Route = Awaited<ReturnType<typeof data.routeList>>[number];

export const nightHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  night_service: async (args) => {
    const a = await needAgency(args.agency);
    const day = data.parseDay(args.day);
    const every = (args.every != null ? Number(args.every) : OVERNIGHT_NIGHT_GRADE) as NightServiceFrequency;
    if (!NIGHT_GRADES.includes(every)) throw inputError(`every takes ${NIGHT_GRADES.join(', ')}: the Night Service page's grades.`);
    const list = await data.routeList(a, day);
    if (list.length && list.every(r => r.night === undefined)) {
      return { agency: a.name, day, routes: [], note: MCP_ANSWER_NOTES.noNightGrades, scheduleValidThrough: validThrough(a) };
    }
    const byNumber = (x: Route, y: Route) => compareRouteNumber(x.name, y.name, x.longName, y.longName);
    const late = (r: Route) => Object.fromEntries(LATE_PERIODS.map(k => [k, { hours: r.figures[k].hours, ...scheduleRow(r.figures[k], k) }]));
    const meets = list.filter(r => r.night != null && r.night <= every).sort((x, y) => x.night! - y.night! || byNumber(x, y));
    const row = (r: Route) => ({ route: r.name, name: routeName(a, r.name, r.longName), night: `${headwayOrBetter(r.night!)} from ${NIGHT_HOURS_LABEL}`, ...(nightHoldsOnPart(a.slug, r) ? { partOfRoute: MCP_ANSWER_NOTES.nightPartOfRoute } : {}), ...late(r) });
    // CIV-5363 (#1674): a route can meet the Night Service rule (a departure every N min or better from 2 to 5 AM, the page's
    // count) while its Overnight figure has too few or too uneven trips for a regular frequency (OC Transpo 45 at 90: "some
    // trips (8), but no regular frequency"). It stays in the count, as on the page, and is listed apart so the two readings
    // are never given as one.
    const regular = meets.filter(r => r.figures.overnight.waitMinutes != null);
    const irregular = meets.filter(r => r.figures.overnight.waitMinutes == null);
    // CIV-5364 (#1675): the routes that run between 2 and 6 AM but don't meet the grade, by name, so a "which don't" question
    // is answered from Atlas, not from memory. Routes in neither list have no Overnight service.
    const leavesThen = await timetableOnlyRoutes(a.slug, list, day, 'overnight');
    const overnightShown = (r: Route) => (leavesThen.has(r) ? MCP_ANSWER_NOTES.timetableOnlyTrips : r.figures.overnight.shown);
    const notMeeting = list.filter(r => !meets.includes(r) && (r.figures.overnight.shown !== 'no service' || leavesThen.has(r))).sort(byNumber);
    // Atlas-Internal#2122, #2139: the routes that miss the grade asked but meet a looser one, named with it (TransLink at 30: N10, N9, N35).
    const looser = every < NIGHT_GRADE_WIDEST ? list.filter(r => r.night != null && r.night > every && r.night <= NIGHT_GRADE_WIDEST).sort((x, y) => x.night! - y.night! || byNumber(x, y)) : [];
    const listMissing = args.not_meeting === true || args.not_meeting === 'true';
    // CIV-5510 (Atlas-Internal#1712 F6): the routes with some overnight trips but no regular frequency are named by default.
    // CIV-7341: a route named at a looser grade is in that list alone (Seattle's 44, 48, C, D and E were in both).
    const unlisted = notMeeting.filter(r => !looser.includes(r));
    // CIV-7336: a route whose only trips then are the morning's first is no night service (Calgary: 110 of its routes), so it is listed apart.
    // One the list's figures count no trip for is read from the timetable (Kingston: seven routes, their first buses before 6 AM).
    const morningFirst = new Map(await Promise.all([...leavesThen].map(async r => [r, await morningOnlyFirst(a.slug, r, day)] as const)));
    const morningOnly = unlisted.filter(r => onlyMorningTrips(r.figures.overnight) || morningFirst.get(r) != null);
    const someTripsOnly = unlisted.filter(r => r.figures.overnight.waitMinutes == null && !morningOnly.includes(r));
    // Every route with trips then is a morning one, and none runs through the night by any grade.
    const allMorning = morningOnly.length > 0 && morningOnly.length === notMeeting.length && !meets.length;
    const missingRow = (r: Route) => ({ route: r.name, name: routeName(a, r.name, r.longName), overnight: overnightShown(r), ...(morningFirst.get(r) != null ? { meaning: MCP_ANSWER_NOTES.timetableOnlyFirst(data.serviceClock(morningFirst.get(r)!)) } : r.figures.overnight.waitMinutes == null && r.figures.overnight.meaning ? { meaning: r.figures.overnight.meaning } : {}) });
    return {
      agency: a.name, day, rule: nightRuleText(every),
      periods: Object.fromEntries(LATE_PERIODS.map(k => [k, periodWithHours(k)])),
      routesRunningThroughNight: meets.length, routesOnDay: list.length, routes: regular.map(row),
      ...(irregular.length ? { routesMeetingRuleWithoutRegularOvernight: irregular.map(row), routesMeetingRuleWithoutRegularOvernightNote: MCP_ANSWER_NOTES.nightWithoutRegularOvernight } : {}),
      routesNotMeetingGrade: listMissing
        ? unlisted.filter(r => !morningOnly.includes(r)).map(missingRow)
        : notMeeting.length,
      ...(someTripsOnly.length && !listMissing ? { routesWithSomeTripsNoRegularFrequency: someTripsOnly.map(missingRow), routesWithSomeTripsNoRegularFrequencyNote: MCP_ANSWER_NOTES.nightSomeTripsOnly(someTripsOnly.length) } : {}),
      ...(morningOnly.length ? { routesWithOnlyMorningTrips: morningOnly.map(missingRow), routesWithOnlyMorningTripsNote: allMorning ? MCP_ANSWER_NOTES.nightAllMorningTrips : MCP_ANSWER_NOTES.nightMorningTripsOnly(morningOnly.length) } : {}),
      routesNotMeetingGradeNote: MCP_ANSWER_NOTES.nightNotMeeting(every, list.length - meets.length - notMeeting.length, listMissing, looser.length + morningOnly.length > 0),
      ...(looser.length ? { routesAtLooserGrade: looser.map(row) } : {}),
      ...(meets.length && every < NIGHT_GRADE_WIDEST ? { looserGradeNote: MCP_ANSWER_NOTES.nightLooserGrade(looser.length, NIGHT_GRADE_WIDEST) } : {}),
      ...(meets.length ? (meets.length < list.length ? { note: MCP_ANSWER_NOTES.onlyNightRoutes(meets.length, list.length) } : {}) : { note: MCP_ANSWER_NOTES.noNightRoute(a, every, day, list.some(r => r.night != null && r.night <= NIGHT_GRADE_WIDEST) ? null : NIGHT_GRADE_WIDEST) }),
      scheduleValidThrough: validThrough(a), source: SOURCE,
    };
  },
};
