/**
 * schedule_changes (moved out of tools.ts for its size, CIV-5243): what changed between an agency's two most recent
 * schedules, or, given a route, that route alone.
 */
import { IRREGULAR_PERIOD_SHORT_LABEL } from '../shared/noticeCopy';
import { headwayEvery } from '../shared/headwayText';
import { publicTierOf } from '../shared/rules/frequency';
import { DAY_TYPES, type DayType } from '../shared/rules/days';
import { countedOnDifferentDays, weekdaysInWords, type CountedOn } from '../shared/comparedWeekday';
import { countOf } from '../shared/overflowText';
import * as data from './atlasData';
import { exactRouteMatches } from './atlasData/routes';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { agencyTodayIso } from './nowClock';
import { cutList, gradeFigure, needPublicAgency, pageOf, validThrough, type Args } from './toolHelpers';

export const COMPARISON_STALE_DAYS = 45;
/** A note when a comparison's later schedule is from well before today, so an answer doesn't call a route gone that runs now. */
/**
 * #1674: one side of a schedule_changes period. No grade while the route still runs then (Kingston 2 after November:
 * every 30 one way, 2 trips the other, so the map has no grade) reads Atlas's one no-number word, never "no service".
 */
/**
 * #2278: a side's map grade, from the route's wait in the period: Hamilton 01's AM peak at 15 and then 16 minutes moved from
 * every 15 to every 20, the change the tool lists, not "every 15 to every 16". Past the slowest grade the wait itself is given.
 */
/**
 * CIV-1612 (Atlas-Internal#1612): past the slowest grade the map shows no grade ("Irregular", as route_frequency's shown
 * does), never the wait itself: TTC 995 Evening read "every 73 min" beside route_frequency's "Irregular".
 */
export const mapGradeOf = (wait: number | null): number | null => (wait == null ? null : publicTierOf(wait));

/**
 * CIV-1612: whether "better" can be read: a side with no figure that still runs then (the map's Irregular) is not "no
 * service", so the shared rule's start-of-service reading (995 Evening: Irregular to every 73, called better) is left out.
 */
const betterKnown = (c: { before: number | null; after: number | null; beforeRuns: boolean; afterRuns: boolean }) => !((c.before == null && c.beforeRuns) || (c.after == null && c.afterRuns));

/**
 * CIV-1612 (Atlas-Internal#1612): of the routes a one-day comparison lists as removed, those today's schedule still runs on
 * another day type, with those days (YRT 360: removed on weekdays, runs Sundays 9 AM to 9:57 PM).
 */
async function removedRunsOtherDays(a: Awaited<ReturnType<typeof needPublicAgency>>, day: DayType | null, removed: readonly string[]): Promise<{ runsOtherDays?: Array<{ route: string; days: DayType[] }>; runsOtherDaysNote?: string; runsSameDayToday?: string[]; runsSameDayTodayNote?: string }> {
  if (!removed.length || !day) return {};
  const lists = await Promise.all(DAY_TYPES.map(async d => [d, await data.routeList(a, d).catch(() => [])] as const));
  const rows = removed.flatMap(route => {
    const days = lists.filter(([, list]) => list.some(r => r.shortName === route || r.name === route)).map(([d]) => d);
    return days.length ? [{ route, days }] : [];
  });
  // Atlas-Internal#2074: YRT 360 read as removed on weekdays while today's schedule runs it 23 times a weekday each way.
  const sameDay = rows.filter(r => r.days.includes(day)).map(r => r.route);
  const others = rows.filter(r => !r.days.includes(day));
  return {
    ...(others.length ? { runsOtherDays: others, runsOtherDaysNote: MCP_ANSWER_NOTES.changesRemovedOtherDays(day) } : {}),
    ...(sameDay.length ? { runsSameDayToday: sameDay, runsSameDayTodayNote: MCP_ANSWER_NOTES.changesRemovedSameDay(day) } : {}),
  };
}

export const scheduleSideText = (grade: number | null, runs: boolean): string =>
  grade != null ? headwayEvery(grade) : runs ? IRREGULAR_PERIOD_SHORT_LABEL : 'no service';

/** Whether a comparison's later schedule is well before today (COMPARISON_STALE_DAYS), the one rule both the stale note and the fallback below read. */
const comparisonIsStale = (afterYmd: string, nowMs: number): boolean => {
  const after = Date.parse(`${afterYmd.slice(0, 4)}-${afterYmd.slice(4, 6)}-${afterYmd.slice(6, 8)}T12:00:00Z`);
  return !Number.isNaN(after) && (nowMs - after) / 86_400_000 > COMPARISON_STALE_DAYS;
};

export function staleComparisonNote(afterYmd: string, nowMs: number): { staleNote?: string } {
  return comparisonIsStale(afterYmd, nowMs) ? { staleNote: MCP_ANSWER_NOTES.staleComparison } : {};
}

type Change = ReturnType<typeof data.frequencyChanges>[number];
type CountedSide = CountedOn & { trips: number };
/** CIV-6866: which weekdays a part-week route's trips are counted on, in Strategy's words; nothing where both weeks run it on the same days. */
export function countedDaysNote(c: { before: CountedSide | null; after: CountedSide | null }): string | null {
  const { before, after } = c;
  const days = (side: CountedSide) => weekdaysInWords(side.runsOn ?? [side.countedOn!]);
  if (before && after) {
    if (countedOnDifferentDays(before, after)) return before.countedOn && after.countedOn ? MCP_ANSWER_NOTES.changesWeekdayApart(days(before), days(after)) : null;
    return before.runsOn && after.runsOn ? MCP_ANSWER_NOTES.changesWeekdayShared(days(before), days(after), before.countedOn!) : null;
  }
  const only = before ?? after;
  if (!only?.countedOn) return null;
  const trips = `${countOf(only.trips, 'trip')}${(only.runsOn?.length ?? 1) > 1 ? ` on ${only.countedOn}` : ''}`;
  return before ? MCP_ANSWER_NOTES.changesOlderWeekOnly(days(only), trips) : MCP_ANSWER_NOTES.changesNewerWeekOnly(days(only), trips);
}
/** CIV-6866: each week's trips with their weekday ("30 on Friday"), where a part-week route's are counted on one it runs. */
export function tripsByDay(c: { before: CountedSide | null; after: CountedSide | null }): { tripsByDay?: { older?: string; newer?: string } } {
  if (!c.before?.countedOn && !c.after?.countedOn) return {};
  const text = (side: CountedSide) => `${side.trips}${side.countedOn ? ` on ${side.countedOn}` : ''}`;
  return { tripsByDay: { ...(c.before ? { older: text(c.before) } : {}), ...(c.after ? { newer: text(c.after) } : {}) } };
}
/** A row's trips: "30 → 20", with the weekday where it isn't the usual one, and never an arrow between two different weekdays. */
const rowTrips = (c: Change): { tripsPerDay?: string } & ReturnType<typeof tripsByDay> => {
  if (c.tripsBefore == null || c.tripsAfter == null) return {};
  if (c.daysApart) return tripsByDay({ before: { trips: c.tripsBefore, ...c.countedOn.before }, after: { trips: c.tripsAfter, ...c.countedOn.after } });
  return { tripsPerDay: `${c.tripsBefore} → ${c.tripsAfter}${c.countedOn?.after.countedOn ? ` on ${c.countedOn.after.countedOn}` : ''}` };
};
// CIV-5441 (Atlas-Internal#1692): a part-period row's before and after are the card's words; its waits include the
// period's start or end (YRT 320 evening "every 11 min until 9:39 PM" read "typical wait 81 → 11"), so they're left out.
// CIV-5495 (Atlas-Internal#1705): so is "better", which those waits decided: HSR 03 AM peak "every 20 min" to "every 15
// min from 6:29 AM" read worse (more often, but none before 6:29). The note says to describe both parts.
export const changeRow = (c: Change) => ({ route: c.route, name: c.name, period: `${c.period} (${c.hours})`, ...(c.cardWords ? { before: c.cardWords.before, after: c.cardWords.after, mapGradeNote: MCP_ANSWER_NOTES.changesPartPeriodGrade } : { before: scheduleSideText(mapGradeOf(c.before), c.beforeRuns), after: scheduleSideText(mapGradeOf(c.after), c.afterRuns) }), ...(betterKnown(c) && !c.cardWords && !c.daysApart ? { better: c.better } : {}), ...(!c.cardWords && (c.before != null || c.after != null) ? { waitMinutes: MCP_ANSWER_NOTES.changeTypicalWait(c.before ?? '–', c.after ?? '–') } : {}), ...rowTrips(c), ...(c.publicChange ? {} : { sameOnTheMap: true }) });

export const scheduleChangesHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  schedule_changes: async ({ agency: q, offset, limit, route: routeQuery }) => {
    const a = await needPublicAgency(q);
    const file = await data.scheduleComparison(a.slug);
    // CIV-4986: say when History has nothing for the agency, so no answer offers a history Atlas can't give.
    const history = await data.hasHistory(a.slug);
    // #1567 (CIV-5094): with no comparison, the history note can't call one "the only past one".
    if (!file) return { agency: a.name, comparison: null, note: history ? MCP_ANSWER_NOTES.noComparison : MCP_ANSWER_NOTES.changesNoPast(a.name) };
    const historyNote = history ? {} : { historyNote: MCP_ANSWER_NOTES.changesNoHistory(a.name) };
    const changes = data.frequencyChanges(file);
    const date = (ymd: string) => `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
    const compares = `${file.day ?? 'one day'} service on ${date(file.before.date)} (before) with ${date(file.after.date)} (after)`;
    // CIV-5243: one route's answer (and each other route of the same name), so a planner can confirm theirs without paging.
    if (routeQuery != null && String(routeQuery).trim()) {
      let matches = data.comparisonRoutes(file, String(routeQuery));
      // Atlas-Internal#1816: an unchanged route is listed by its number alone ("02"), so "2 Barton" matched nothing there and the
      // answer said the route was in neither schedule. The name is read as route_frequency reads it, then looked up by number.
      // CIV-7103 (Atlas-Internal#2232): an unchanged route is listed without its name, so one sharing the name asked for (TTC "King": the 504
      // beside the 304) was left out. Every route of the name today is looked up by number.
      const list = await data.routeList(a, file.day ?? DAY_TYPES[0]), sameName = exactRouteMatches(list, String(routeQuery));
      const add = (more: typeof matches) => { for (const m of more) if (!matches.some(x => x.route === m.route)) matches = [...matches, m]; };
      const stale = comparisonIsStale(file.after.date, Date.parse(agencyTodayIso(a.slug, a.timezone)));
      if (sameName.length > 1) for (const r of sameName) add(data.comparisonRoutes(file, r.shortName || r.name));
      if (sameName.length > 1 && !Array.isArray(file.unchanged) && !stale) add(sameName.map(r => ({ route: r.shortName || r.name, name: null, kind: 'unchanged' as const })));
      // A route of the name the comparison doesn't list (an old file with no unchanged list), and two it lists under one name, are said.
      const leftOut = sameName.length > 1 ? sameName.filter(r => !matches.some(m => m.route === (r.shortName || r.name))).map(r => r.name) : [];
      const together = matches.filter(m => list.filter(r => (r.shortName || r.name) === m.route).length > 1).map(m => m.route);
      const sameNameNote = [...(leftOut.length ? [MCP_ANSWER_NOTES.changesSameNameLeftOut(leftOut)] : []), ...together.map(MCP_ANSWER_NOTES.changesSameNameTogether)].join(' ');
      if (!matches.length) {
        const current = data.findRoute(list, String(routeQuery));
        if (current) matches = data.comparisonRoutes(file, current.shortName);
        // CIV-6054 (#1872): a file built before the unchanged list was written has none, so an unchanged route (TTC 29)
        // matched nothing and read as in neither schedule. The route is in the agency's own routes and not among the
        // changes (added, removed and changed routes are all in the file's changes), so it is unchanged here, unless
        // the comparison is stale: a route launched after its later schedule is in today's routes but in neither
        // compared schedule, so today's list must not speak for it then. A route drawn on both sides is already
        // matched above from the file's own lines, stale or not.
        if (!matches.length && current && !Array.isArray(file.unchanged) && !stale) matches = [{ route: current.shortName || current.name, name: null, kind: 'unchanged' }];
      }
      if (!matches.length) return { compares, agency: a.name, ...historyNote, route: String(routeQuery), routes: [], note: sameNameNote || MCP_ANSWER_NOTES.changesRouteNotInComparison(String(routeQuery)) };
      return {
        compares, agency: a.name, scheduleValidThrough: validThrough(a), ...historyNote,
        ...(sameNameNote ? { sameNameNote } : {}),
        figureNote: gradeFigure('before and after are each', 'route_frequency'),
        routes: await Promise.all(matches.map(async m => {
          const ownChanges = changes.filter(c => c.route === m.route), own = ownChanges.map(changeRow), stepRows = ownChanges.filter(c => c.publicChange);
          const today = m.kind === 'removed' ? await removedRunsOtherDays(a, file.day, [m.route]) : {};
          const otherDays = today.runsOtherDays?.[0]?.days;
          const day = file.day ?? 'one day';
          const compared = data.comparedDaysOf(file, m.route), daysNote = compared ? countedDaysNote(compared) : null;
          const result = daysNote && (m.kind === 'oneWeek' || m.kind === 'unchanged') ? daysNote : m.kind === 'uncounted' ? MCP_ANSWER_NOTES.changesRouteUncounted(day) : m.kind === 'added' ? MCP_ANSWER_NOTES.changesRouteAdded : m.kind === 'removed' ? (today.runsSameDayTodayNote ? MCP_ANSWER_NOTES.changesRouteNoneCounted(day) : MCP_ANSWER_NOTES.changesRouteRemoved)
            : m.kind === 'unchanged' ? MCP_ANSWER_NOTES.changesRouteUnchanged : stepRows.length ? MCP_ANSWER_NOTES.changesRouteChanged(stepRows.length, day) : own.length ? MCP_ANSWER_NOTES.changesRouteSameOnMap(day) : MCP_ANSWER_NOTES.changesRouteNoStep(day);
          return { route: m.route, ...(m.name ? { name: m.name } : {}), result, ...(daysNote && result !== daysNote ? { daysNote } : {}), ...(compared ? tripsByDay(compared) : {}), ...(otherDays ? { runsOtherDays: otherDays, runsOtherDaysNote: MCP_ANSWER_NOTES.changesRemovedOtherDays(file.day ?? 'one day') } : {}), ...(today.runsSameDayTodayNote ? { runsSameDayToday: true, runsSameDayTodayNote: today.runsSameDayTodayNote } : {}), ...(own.length ? { frequencyChanges: own } : {}) };
        })),
        ...staleComparisonNote(file.after.date, Date.parse(agencyTodayIso(a.slug, a.timezone))),
        howToRead: MCP_ANSWER_NOTES.changesHowToRead,
      };
    }
    const { from, size } = pageOf({ offset, limit });
    const paired = data.pairedChanges(file);
    const stepChanges = changes.filter(c => c.publicChange);
    // CIV-6866: a part-week route in one of the two weeks alone is told apart from the added and removed ones.
    const whole = paired.filter(c => !data.isOneWeekOnly(c)), added = whole.filter(c => !c.before), removed = whole.filter(c => !c.after);
    const partWeek = [...paired, ...(file.otherWeekdays ?? [])].flatMap(c => { const note = countedDaysNote(c); return note ? [{ route: c.route, ...(c.name ? { name: c.name } : {}), ...tripsByDay(c), note }] : []; });
    const pageCut = cutList(changes, size, undefined, from);
    const page = pageCut.rows;
    // CIV-5869: an offset at or past the end showed "4–3"; an empty page reads as none of them shown.
    const shown = page.length ? `${from + 1}–${from + page.length}` : `0 of ${changes.length} shown`;
    return {
      compares,
      agency: a.name, scheduleValidThrough: validThrough(a), ...historyNote,
      figureNote: gradeFigure('before and after are each', 'route_frequency'),
      routesAdded: added.map(c => c.route), routesRemoved: removed.map(c => c.route), ...(added.length || removed.length ? { addedRemovedScopeNote: MCP_ANSWER_NOTES.changesAddedRemovedWhole } : {}),
      ...(await removedRunsOtherDays(a, file.day, removed.map(c => c.route))),
      // Atlas-Internal#1650 (CIV-5377): each added or removed route's trips that day, so the trips a removal lost can be told.
      ...(partWeek.length ? { partWeekRoutes: partWeek } : {}),
      ...(paired.some(c => c.before?.countedOn || c.after?.countedOn) ? { countedDayNote: MCP_ANSWER_NOTES.changesCountedDay } : {}),
      ...(added.length || removed.length ? {
        routesAddedOrRemovedTrips: whole.filter(c => !c.before || !c.after).map(c => ({ route: c.route, ...(c.name ? { name: c.name } : {}), change: c.before ? 'removed' : 'added', tripsPerDay: (c.before ?? c.after)!.trips })),
        routesAddedOrRemovedTripsNote: MCP_ANSWER_NOTES.changesAddedRemovedTrips,
      } : {}),
      frequencyChanges: page.map(changeRow),
      frequencyChangeCount: stepChanges.length, ...(stepChanges.length < changes.length ? { sameOnTheMapNote: MCP_ANSWER_NOTES.changesSameOnMapCount(changes.length - stepChanges.length) } : {}), shown,
      ...staleComparisonNote(file.after.date, Date.parse(agencyTodayIso(a.slug, a.timezone))),
      howToRead: MCP_ANSWER_NOTES.changesHowToRead,
      ...(page.some(c => c.cardWords) ? { partPeriodNote: MCP_ANSWER_NOTES.changesPartPeriod } : {}),
      ...(pageCut.truncated ? { more: `Call again with offset ${from + size} for the next ${Math.min(size, changes.length - from - size)}.` } : {}),
    };
  },
};
