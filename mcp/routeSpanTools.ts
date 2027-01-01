/**
 * route_history, route_standards and routes_by_hours, and the route service span route_frequency shares; moved from
 * mcp/tools.ts unchanged (its 800-line limit).
 */
import type { RowFirsts } from '../shared/timetable';
import type { RouteSummary } from '../shared/mcpStore';
import { PERIOD_KEYS, PERIOD_LABELS, periodWithHours } from '../shared/config';
import { clockTime } from '../shared/timeText';
import type { DayType } from '../shared/rules/days';
import type { NightServiceFrequency } from '../shared/nightService';
import * as data from './atlasData';
import { cardPeriodFor } from './atlasData/cardLines';
import { lastBusesOf } from './lastBuses';
import { vehiclesWordForLabels } from '../shared/modeVehicles';
import * as trips from './tripData';
import { partialPeriodReadings } from './partialReadings';
import { standardDirections } from './standardDirections';
import { needAgency, needPublicAgency, needPeriod, mapLink, validThrough, SOURCE, window, type Args, FIGURE_LABELS, gradeFigure, pageOf, cutList } from './toolHelpers';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { historyJumps, HISTORY_JUMP_RATIO } from './historyJumps';
import { inputError } from '../shared/mcpInputError';


/**
 * CIV-4464: a route's first and last trips with the timetable's first departure (withTimetableFirst, CIV-3571). The one
 * path route_frequency and routes_by_hours both read, so they give the same first trip.
 */
export async function routeServiceSpan<S extends { first: string | null; last?: string | null }>(slug: string, r: { span: S | null; routeIds: readonly string[]; night?: NightServiceFrequency | null; fullFirsts?: ReadonlyArray<[number, number]>; laterFirsts?: ReadonlyArray<[number, number]>; rowFirsts?: RowFirsts; hours?: RouteSummary['hours'] }, day: DayType): Promise<S | null> {
  if (data.runsThroughNight(r.night)) return r.span;
  // CIV-7740: the hours the route's own answer gives, made with the release (lineHours).
  return r.span && r.hours ? { ...r.span, ...r.hours } : readServiceSpan(slug, r, day);
}

/** Those trips read from the timetable, before the directions' own are set beside them (lineHours). */
export async function readServiceSpan<S extends { first: string | null; last?: string | null }>(slug: string, r: { span: S | null; routeIds: readonly string[]; night?: NightServiceFrequency | null; fullFirsts?: ReadonlyArray<[number, number]>; laterFirsts?: ReadonlyArray<[number, number]>; rowFirsts?: RowFirsts }, day: DayType): Promise<S | null> {
  // Atlas-Internal#1658 (CIV-5385): a route that runs through the night has no first or last trip of the day (#1867), so the
  // timetable never fills one in. Durham's N1 read "first 1:15 AM" on Sunday from Saturday night's after-midnight trips.
  if (data.runsThroughNight(r.night)) return r.span;
  const [f, starts] = await Promise.all([trips.routeFirstDeparture(slug, r.routeIds, day), trips.routeTripStarts(slug, r.routeIds, day)]);
  // CIV-6783: the first full-route bus (CIV-4165) before the timetable's first of any trip: Decatur 52 reads 6:15, not its 5:45 short trip.
  const full = r.fullFirsts?.length ? await trips.routeFullFirsts(slug, r.routeIds, day, new Map(r.fullFirsts)) : null;
  // CIV-6937 (Atlas-Internal#2153): and where the line's first is a short trip before every direction's own (Hamilton 26's 5:09).
  const past = full ? null : await trips.routeFirstsPastShortTrips(slug, r, day);
  const atFull = past?.line != null && r.span ? data.spanFrom(r.span, past.line) : data.withFullRouteFirst(r.span, full?.line);
  // Its shorter buses go with it, so every tool that gives this first can name them.
  const read = (atFull && { ...atFull, ...data.shorterTrips((past ?? full)!.shortBefore.filter(t => t.start < (past ?? full)!.line!)) }) ?? data.withTimetableFirst(r.span, f.first, f.mayBeNightTail, f.dayFirst);
  // CIV-6970: a line whose first stays a short bus says so (London 10 on Saturday).
  const short = past?.stuckLine;
  const span = read && short && read.first === data.serviceClock(short.start) ? { ...read, firstIsShort: MCP_ANSWER_NOTES.firstIsShort(short.stops, data.serviceClock(short.full)) } : read;
  // CIV-5164 (#1595): the last trip from the timetable too, so the line's last is never earlier than a direction's.
  return span && typeof span.last === 'string' && starts?.length ? data.withTimetableLast(span as S & { last: string | null }, starts[starts.length - 1]) : span;
}

/** Atlas-Internal#2111: the failing routes that meet the standard in at least half the parts of the day tested, most first, so "none came close" is never said over them (Calgary 128 and 145: both peaks). */
export function closestToStandard(fail: ReadonlyArray<{ route: string; periods: ReadonlyArray<{ meets: boolean }> }>, parts: number): Array<{ meets: number; routes: string[] }> {
  const byCount = new Map<number, string[]>();
  for (const r of fail) { const meets = r.periods.filter(p => p.meets).length; if (meets > 0 && meets * 2 >= parts) byCount.set(meets, [...(byCount.get(meets) ?? []), r.route]); }
  return [...byCount].sort((a, b) => b[0] - a[0]).map(([meets, routes]) => ({ meets, routes }));
}

/**
 * CIV-4970 (Transit-Atlas/Atlas-Internal#1531): a year-by-year route_history answer where a schedule shows a range ("every
 * 8–16 min") gets historyRange, as the two-date comparison does, so TTC 29's range in 2024 and 2026 beside a single 8 in 2025
 * is not read as a change in service. The range itself is History's one range rule (frequencyWithLowText, as History shows it).
 */
export const historyShowsRange = (h: object): boolean =>
  'schedules' in h && Array.isArray(h.schedules) && h.schedules.some(r => Object.values(r as Record<string, unknown>).some(v => typeof v === 'string' && /^every \d+–\d+ min/.test(v)));

/** CIV-6628: the parts of the day that jump between their neighbouring schedules, marked no claim (historyJumps.ts). */
const noClaimOf = (h: object) => {
  const jumps = 'schedules' in h && Array.isArray(h.schedules) ? historyJumps(h.schedules as Array<Record<string, unknown>>) : [];
  return jumps.length ? { noClaim: jumps, noClaimNote: MCP_ANSWER_NOTES.historyNoClaim(HISTORY_JUMP_RATIO) } : {};
};

export const routeSpanHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  route_history: async ({ agency: q, route, day: d, from_date, to_date }) => {
    const a = await needPublicAgency(q);
    const dayType = data.parseDay(d);
    const read = await data.routeHistory(a, String(route ?? ''), dayType, { from_date, to_date });
    // CIV-4791: said plainly, with where today's figures are (OC Transpo, Calgary: no History at all).
    if (!read) return { agency: a.name, history: null, note: MCP_ANSWER_NOTES.noHistoryAgency(a.name), useInstead: { tool: 'route_frequency', agency: a.name, route: String(route ?? '') } };
    if ('routes' in read) {
      // Atlas-Internal#1650 (CIV-5377): a route the latest schedule comparison names (TTC 508, removed) is said to be there,
      // so route_history and schedule_changes never seem to disagree on whether it ran.
      const file = await data.scheduleComparison(a.slug).catch(() => null);
      const inComparison = file ? data.comparisonRoutes(file, String(route)).find((m): m is typeof m & { kind: 'added' | 'removed' } => m.kind === 'removed' || m.kind === 'added') : undefined;
      const ymd = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
      return { agency: a.name, history: null, note: MCP_ANSWER_NOTES.noHistoryRoute(read.routes, route) + (file && inComparison ? MCP_ANSWER_NOTES.historyRouteInComparison(inComparison.route, inComparison.kind, ymd(file.before.date), ymd(file.after.date)) : '') };
    }
    const { oneDirection = '', ...h } = read as typeof read & { oneDirection?: string };
    // CIV-4539 (HD2): today's first and last trips, read as route_frequency reads them, so the answer can end on them.
    const found = await data.findRouteOn(a, String(route ?? ''), dayType);
    const today = found && !data.runsThroughNight(found.night) ? await routeServiceSpan(a.slug, found, dayType) : null;
    return { agency: a.name, day: dayType, figureNote: MCP_ANSWER_NOTES.historyFigure(gradeFigure('Each figure is', 'route_frequency'), oneDirection), ...h, ...('comparison' in h ? { comparisonNote: MCP_ANSWER_NOTES.historyTwoDates, historyRange: MCP_ANSWER_NOTES.historyRange } : historyShowsRange(h) ? { historyRange: MCP_ANSWER_NOTES.historyRange } : {}), ...noClaimOf(h), ...(today ? { todaysService: today, todaysServiceNote: MCP_ANSWER_NOTES.historyToday } : {}), partsOfDay: PERIOD_KEYS.map(periodWithHours).join(', '), scheduleValidThrough: validThrough(a), note: MCP_ANSWER_NOTES.routeHistory, source: "Atlas's History data." };
  },
  // CIV-4787: each route's figure, first and last trip, and pass or fail against "every N" over a span, from routes_at_frequency's own reading.
  route_standards: async (args) => {
    const a = await needAgency(args.agency);
    const dayType = data.parseDay(args.day);
    const minutes = Number(args.every);
    if (!(minutes > 0)) throw inputError(MCP_ANSWER_NOTES.routeStandardsNeedSpan);
    const asked = (Array.isArray(args.periods) ? args.periods : args.periods != null ? [args.periods] : []).map(p => needPeriod(p));
    const clockWindow = args.from_time != null || args.to_time != null;
    if (!asked.length === !clockWindow) throw inputError(MCP_ANSWER_NOTES.routeStandardsNeedSpan);
    const midnight = (t: unknown) => (/^\s*midnight\s*$/i.test(String(t ?? '')) ? '24:00' : t);
    const w = clockWindow ? window({ from_time: midnight(args.from_time), to_time: midnight(args.to_time) }) : null;
    const split = w ? data.periodsForSpan(w) : null;
    const periods = split ? split.tested : PERIOD_KEYS.filter(k => asked.includes(k));
    // CIV-5488: a span with no period (1-5 AM, all before the first one starts) says so, not that no span was given.
    if (!periods.length) throw inputError(w ? MCP_ANSWER_NOTES.routeStandardsEarlySpan(w.label) : MCP_ANSWER_NOTES.routeStandardsNeedSpan);
    // CIV-5419: the covered hours of a part of the day the span only partly covers, each direction at its measuring stop.
    const res = await data.routeStandards(a, dayType, periods, minutes, w, r => routeServiceSpan(a.slug, r, dayType), r => trips.routeTripStarts(a.slug, r.routeIds, dayType), { periods: split?.edge ?? [], readingsOf: r => partialPeriodReadings(a, dayType, r) }, async r => {
      const rows = await data.routeWithRows(a, dayType, r), context = await data.cardDirectionContext(a, rows);
      // CIV-7530: each line ends at the last bus people can board, as route_frequency's does.
      const lastBuses = await lastBusesOf(a, rows, dayType, r.routeIds, vehiclesWordForLabels([r.mode])).catch(() => undefined);
      return k => cardPeriodFor(rows, k, context, undefined, lastBuses).schedule;
    }, async (r, together) => (w ? standardDirections(a, dayType, r, w, minutes, together) : null));
    const names = (list: readonly { route: string }[]) => list.map(r => r.route);
    const pass = res.rows.filter(r => r.result === 'pass'), fail = res.rows.filter(r => r.result === 'fail'), mainPart = res.rows.filter(r => r.result === 'mainPart');
    const spanText = `${clockTime(res.open)} to ${clockTime(res.close)}`;
    // #1511: the answer is totals and notes first, the failing routes a page at a time, passing routes by name.
    const { from, size } = pageOf(args);
    // Atlas-Internal#1749 (CIV-5939): list "passing" pages the passing routes with their figures, as failing routes come.
    const passingPage = args.list === 'passing';
    const paged = passingPage ? pass : fail;
    const pageCut = cutList(paged, size, undefined, from);
    const page = pageCut.rows;
    // CIV-5488: an offset past the end read "23–23 of 23" over no rows.
    const shown = page.length ? `${from + 1}–${from + page.length} of ${paged.length}` : paged.length ? `0 of ${paged.length} shown` : 'none';
    return {
      agency: a.name, day: dayType, every: minutes, span: spanText, periodsTested: periods.map(periodWithHours),
      ...(split?.edge.length ? { periodsPartlyInSpan: split.edge.map(periodWithHours) } : {}),
      figureNote: MCP_ANSWER_NOTES.standardsFigures(FIGURE_LABELS.typical),
      tested: res.rows.length, pass: pass.length, ...(w ? { passesOnMainPartOnly: mainPart.length } : {}), fail: fail.length, routesOnDay: res.routesOnDay, notRunningInSpan: res.notRunning.length,
      // CIV-4902 (round 5 AG6): each tested part of the day's missing routes, counted here, so "6 of 8 miss the evening" is read, not
      // counted from the failing rows (HSR: the answer said 6 and left out the 52). Span-edge misses (first and last trips) aren't a part of the day's.
      missesByPartOfDay: Object.fromEntries(periods.map(k => { const label = PERIOD_LABELS[k]; const miss = fail.filter(r => r.periods.some(t => t.period === label && !t.meets)).map(r => r.route); return [label, { count: miss.length, routes: miss }]; })),
      chosenNote: MCP_ANSWER_NOTES.routeStandardsChosen, ownCountNote: MCP_ANSWER_NOTES.ownCountRows,
      totalsNote: MCP_ANSWER_NOTES.routeStandardsTotals(res.rows.length, pass.length, fail.length, res.notRunning.length, res.routesOnDay, closestToStandard(fail, periods.length), periods.length, mainPart.length),
      periodsNote: MCP_ANSWER_NOTES.routeStandardsPeriods(minutes, periods.map(periodWithHours).join(', '), w ? `the clock span ${w.label}` : 'the span of the periods asked for', res.edgesRead),
      ...(w ? { eachWayNote: MCP_ANSWER_NOTES.standardEachWay(mainPart.length) } : {}), ...(res.edgesPooled ? { bothWaysTogetherNote: MCP_ANSWER_NOTES.standardWaitsPooled(res.edgesPooled) } : {}),
      ...(res.edgesUnread ? { edgeWaitsNote: MCP_ANSWER_NOTES.routeStandardsEdgeWaitsUnchecked(res.edgesUnread) } : {}),
      ...(res.partialUnread.length /* CIV-5419: never a silent skip */ ? { partlyCoveredNotGraded: res.partialUnread, partlyCoveredNotGradedNote: MCP_ANSWER_NOTES.routeStandardsPartUnread(res.partialUnread.length) } : {}),
      ...(split?.edge.length ? { partlyCoveredPeriodsNote: MCP_ANSWER_NOTES.routeStandardsPartPeriods(split.edge.map(periodWithHours)) } : {}),
      ...(split?.wholeOverlap ? { wholeOverlapNote: MCP_ANSWER_NOTES.routeStandardsWhole } : {}),
      edgeNote: split ? (split.edge.length ? MCP_ANSWER_NOTES.routeStandardsSpanEdge(split.edge.map(periodWithHours).join(', ')) : MCP_ANSWER_NOTES.routeStandardsPeriodsOnly) : MCP_ANSWER_NOTES.routeStandardsPeriodsOnly,
      afterMidnightNote: MCP_ANSWER_NOTES.afterMidnight,
      ...(res.someTripsOnly.length ? { someTripsOnlyNote: MCP_ANSWER_NOTES.routeStandardsSomeTripsOnly(res.someTripsOnly.length) } : {}),
      compactNote: passingPage ? MCP_ANSWER_NOTES.routeStandardsCompactPassing(shown, pass.length, fail.length) : MCP_ANSWER_NOTES.routeStandardsCompact(shown, fail.length, pass.length),
      ...(passingPage ? { passingRoutes: page.map(data.failingStandardRow) } : { failingRoutes: page.map(data.failingStandardRow) }), shown,
      ...(pageCut.truncated ? { more: (passingPage ? MCP_ANSWER_NOTES.routeStandardsMorePassing : MCP_ANSWER_NOTES.routeStandardsMore)(from + size, Math.min(size, paged.length - from - size)) } : {}),
      passing: names(pass), ...(mainPart.length ? { mainPartOnlyRoutes: mainPart.map(data.failingStandardRow) } : {}),
      failing: names(fail), startsAfterSpanOpens: names(res.rows.filter(r => 'startsAfterSpanOpens' in r)), endsBeforeSpanCloses: names(res.rows.filter(r => 'endsBeforeSpanCloses' in r)),
      ...(res.notRunning.length ? { notRunningRoutes: res.notRunning } : {}),
      ...(res.someTripsOnly.length ? { someTripsOnlyRoutes: res.someTripsOnly } : {}),
      mapLink: mapLink({ agencies: [a.slug], day: dayType, ...(periods.length === 1 ? { period: periods[0] } : {}), every: minutes }),
      scheduleValidThrough: validThrough(a), source: SOURCE,
    };
  },
  routes_by_hours: async (args) => {
    const a = await needAgency(args.agency);
    const dayType = data.parseDay(args.day);
    const endsBefore = args.ends_before != null ? data.serviceNightClock(data.parseClock(args.ends_before)) : null;
    const startsAfter = args.starts_after != null ? data.parseClock(args.starts_after) : null;
    const endsAfter = args.ends_after != null ? data.serviceNightClock(data.parseClock(args.ends_after)) : null;
    // #1709 (C8): a time given but unreadable is an error, never read as not given.
    for (const [k, v] of [['ends_before', endsBefore], ['starts_after', startsAfter], ['ends_after', endsAfter]] as const) if (args[k] != null && v == null) throw inputError(MCP_ANSWER_NOTES.badArgument(k, args[k], 'a clock time, such as "22:00" or "10 PM"'));
    if (endsBefore == null && startsAfter == null && endsAfter == null) throw inputError('Give ends_before, ends_after or starts_after as a clock time, such as "22:00".');
    const fitting = await data.routesByHours(a, dayType, endsBefore, startsAfter, r => routeServiceSpan(a.slug, r, dayType), endsAfter, (r, leftBefore) => trips.routeLastArrival(a.slug, r.routeIds, dayType, leftBefore));
    // CIV-7373: routes still running after ends_after on a trip that left before it are named apart.
    const stillOut = fitting.filter(r => r.stillRunningUntil && !r.occasional), leaving = fitting.filter(r => !r.stillRunningUntil);
    const unchecked = endsAfter != null && !(await trips.hasArrivals(a.slug));
    // CIV-5241: occasional routes are named apart, so school runs don't swamp the list ("Hide occasional routes" on the map).
    const routes = leaving.filter(r => !r.occasional), occasional = fitting.flatMap(({ occasional: off, ...r }) => (off ? [r] : []));
    const allNight = await data.allNightRoutesByHours(a, dayType, startsAfter);
    return { agency: a.name, day: dayType, ...(endsBefore != null ? { endsBefore: data.serviceClock(endsBefore) } : {}), ...(startsAfter != null ? { startsAfter: clockTime(startsAfter) } : {}), ...(endsAfter != null ? { endsAfter: data.serviceClock(endsAfter) } : {}), ...((list => { const none = list.filter(r => !r.bounds).length; return { routesOnDay: list.length, ...(none ? { routesWithNoTimes: none, routesWithNoTimesNote: MCP_ANSWER_NOTES.routesWithNoTimes(none) } : {}) }; })(await data.routeList(a, dayType))), count: routes.length, routes, ...(routes.some(r => r.runsAllNight) ? { runsAllNightNote: MCP_ANSWER_NOTES.runsAllNight } : {}), ...(endsAfter != null ? { endsAfterNote: MCP_ANSWER_NOTES.endsAfterReads } : {}), ...(stillOut.length ? { stillRunningRoutes: stillOut, stillRunningNote: MCP_ANSWER_NOTES.stillRunningByHours(stillOut.length) } : {}), ...(unchecked ? { stillRunningNote: MCP_ANSWER_NOTES.stillRunningUnchecked } : {}), ...(occasional.length ? { occasionalRoutes: occasional, occasionalNote: occasional.some(r => r.stillRunningUntil) ? MCP_ANSWER_NOTES.occasionalStillRunning : MCP_ANSWER_NOTES.occasionalByHours } : {}), ...(allNight.length ? { allNightRoutes: allNight, allNightNote: MCP_ANSWER_NOTES.startsAfterAllNight } : {}), ...(!routes.length && endsBefore != null && startsAfter != null && startsAfter >= endsBefore ? { answer: MCP_ANSWER_NOTES.startsAfterEndsBefore(clockTime(startsAfter), data.serviceClock(endsBefore)) } : {}), note: MCP_ANSWER_NOTES.afterMidnight, scheduleValidThrough: validThrough(a), source: SOURCE };
  },
};
