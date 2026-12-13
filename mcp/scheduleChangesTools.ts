/**
 * schedule_changes (moved out of tools.ts for its size, CIV-5243): what changed between an agency's two most recent
 * schedules, or, given a route, that route alone.
 */
import { IRREGULAR_PERIOD_SHORT_LABEL } from '../shared/noticeCopy';
import { headwayEvery } from '../shared/headwayText';
import { publicTierOf } from '../shared/rules/frequency';
import * as data from './atlasData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { todayIso } from './nowClock';
import { gradeFigure, validThrough, type Args } from './toolHelpers';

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
export const mapGradeOf = (wait: number | null): number | null => (wait == null ? null : publicTierOf(wait) ?? wait);

export const scheduleSideText = (grade: number | null, runs: boolean): string =>
  grade != null ? headwayEvery(grade) : runs ? IRREGULAR_PERIOD_SHORT_LABEL : 'no service';

export function staleComparisonNote(afterYmd: string, nowMs: number): { staleNote?: string } {
  const after = Date.parse(`${afterYmd.slice(0, 4)}-${afterYmd.slice(4, 6)}-${afterYmd.slice(6, 8)}T12:00:00Z`);
  if (Number.isNaN(after) || (nowMs - after) / 86_400_000 <= COMPARISON_STALE_DAYS) return {};
  return { staleNote: MCP_ANSWER_NOTES.staleComparison };
}

export const scheduleChangesHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  schedule_changes: async ({ agency: q, offset, limit, route: routeQuery }) => {
    const a = await data.findAgency(String(q ?? ''), await data.publicAgencies());
    if (!a) throw await data.noAgencyMatching(q, await data.publicAgencies());
    const file = await data.scheduleComparison(a.slug);
    // CIV-4986: say when History has nothing for the agency, so no answer offers a history Atlas can't give.
    const history = await data.hasHistory(a.slug);
    // #1567 (CIV-5094): with no comparison, the history note can't call one "the only past one".
    if (!file) return { agency: a.name, comparison: null, note: history ? MCP_ANSWER_NOTES.noComparison : MCP_ANSWER_NOTES.changesNoPast(a.name) };
    const historyNote = history ? {} : { historyNote: MCP_ANSWER_NOTES.changesNoHistory(a.name) };
    const changes = data.frequencyChanges(file);
    type Change = (typeof changes)[number];
    const changeRow = (c: Change) => ({ route: c.route, name: c.name, period: `${c.period} (${c.hours})`, ...(c.cardWords ? { before: c.cardWords.before, after: c.cardWords.after, mapGrade: `${scheduleSideText(mapGradeOf(c.before), c.beforeRuns)} → ${scheduleSideText(mapGradeOf(c.after), c.afterRuns)}` } : { before: scheduleSideText(mapGradeOf(c.before), c.beforeRuns), after: scheduleSideText(mapGradeOf(c.after), c.afterRuns) }), better: c.better, ...(c.before != null || c.after != null ? { waitMinutes: MCP_ANSWER_NOTES.changeTypicalWait(c.before ?? '–', c.after ?? '–') } : {}), ...(c.tripsBefore != null && c.tripsAfter != null ? { tripsPerDay: `${c.tripsBefore} → ${c.tripsAfter}` } : {}), ...(c.publicChange ? {} : { sameOnTheMap: true }) });
    const date = (ymd: string) => `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
    const compares = `${file.day ?? 'one day'} service on ${date(file.before.date)} (before) with ${date(file.after.date)} (after)`;
    // CIV-5243: one route's answer (and each other route of the same name), so a planner can confirm theirs without paging.
    if (routeQuery != null && String(routeQuery).trim()) {
      const matches = data.comparisonRoutes(file, String(routeQuery));
      if (!matches.length) return { compares, agency: a.name, ...historyNote, route: String(routeQuery), routes: [], note: MCP_ANSWER_NOTES.changesRouteNotInComparison(String(routeQuery)) };
      return {
        compares, agency: a.name, scheduleValidThrough: validThrough(a), ...historyNote,
        figure: gradeFigure('before and after are each', 'route_frequency'),
        routes: matches.map(m => {
          const own = changes.filter(c => c.route === m.route).map(changeRow);
          const result = m.kind === 'added' ? MCP_ANSWER_NOTES.changesRouteAdded : m.kind === 'removed' ? MCP_ANSWER_NOTES.changesRouteRemoved
            : m.kind === 'unchanged' ? MCP_ANSWER_NOTES.changesRouteUnchanged : own.length ? MCP_ANSWER_NOTES.changesRouteChanged(own.length) : MCP_ANSWER_NOTES.changesRouteNoStep;
          return { route: m.route, ...(m.name ? { name: m.name } : {}), result, ...(own.length ? { frequencyChanges: own } : {}) };
        }),
        ...staleComparisonNote(file.after.date, Date.parse(todayIso())),
        howToRead: MCP_ANSWER_NOTES.changesHowToRead,
      };
    }
    const from = offset != null ? Math.max(0, Number(offset)) : 0, size = limit != null ? Math.max(1, Math.min(200, Number(limit))) : 40;
    const paired = data.pairedChanges(file);
    return {
      compares,
      agency: a.name, scheduleValidThrough: validThrough(a), ...historyNote,
      figure: gradeFigure('before and after are each', 'route_frequency'),
      routesAdded: paired.filter(c => !c.before).map(c => c.route), routesRemoved: paired.filter(c => !c.after).map(c => c.route),
      // Atlas-Internal#1650 (CIV-5377): each added or removed route's trips that day, so the trips a removal lost can be told.
      ...(paired.some(c => !c.before || !c.after) ? {
        routesAddedOrRemovedTrips: paired.filter(c => !c.before || !c.after).map(c => ({ route: c.route, ...(c.name ? { name: c.name } : {}), change: c.before ? 'removed' : 'added', tripsPerDay: (c.before ?? c.after)!.trips })),
        routesAddedOrRemovedTripsNote: MCP_ANSWER_NOTES.changesAddedRemovedTrips,
      } : {}),
      frequencyChanges: changes.slice(from, from + size).map(changeRow),
      frequencyChangeCount: changes.length, shown: `${from + 1}–${Math.min(from + size, changes.length)}`,
      ...staleComparisonNote(file.after.date, Date.parse(todayIso())),
      howToRead: MCP_ANSWER_NOTES.changesHowToRead,
      ...(changes.slice(from, from + size).some(c => c.cardWords) ? { partPeriodNote: MCP_ANSWER_NOTES.changesPartPeriod } : {}),
      ...(from + size < changes.length ? { more: `Call again with offset ${from + size} for the next ${Math.min(size, changes.length - from - size)}.` } : {}),
    };
  },
};
