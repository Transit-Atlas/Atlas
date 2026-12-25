import { PERIOD_KEYS, PERIOD_LABELS, PERIOD_MINUTES, formatPeriodRange, type PeriodKey } from '../../shared/config';
import { frequencyChange } from '../../shared/frequencyChange';
import { pairFigures } from '../../shared/studioFigureText';
import type { StudioBeforeAfterFile, StudioRouteChange } from '../../shared/studioBeforeAfter';
import { countedOnDifferentDays } from '../../shared/comparedWeekday';
import { pairChanges } from '../../shared/scheduleChangePairing';
import { publicTierOf } from '../../shared/rules/frequency';
import { studioGroups, type StudioDay, type StudioVehicleGroup } from '../../shared/studioVehicles';
import { findRoute, otherExactMatches } from './routes';
import { store } from './state';

/** Studio's schedule comparison for an agency, if one was built (tmp/studio/<slug>-before-after.json). */
export const scheduleComparison = (slug: string): Promise<StudioBeforeAfterFile | null> => store.comparison(slug);

/**
 * Studio's comparison lists a route written differently in the two schedules (RTD's Bound, FreeRide and MetroRide in
 * another case) as removed and added. Pair those by name, ignoring case and spaces, into one route with both figures
 * (shared/scheduleChangePairing.ts, which Studio's page switches to under CIV-1868).
 */
export function pairedChanges(file: StudioBeforeAfterFile): StudioBeforeAfterFile['changes'] {
  return pairChanges(file.changes).filter(c => !isUncounted(c));
}

/**
 * Atlas-Internal#2074: a route on one side only, with no trip counted there (YRT 360: 0 trips on the older date and none on the
 * newer), ran on neither date compared, so it was not added or removed.
 */
const isUncounted = (c: StudioBeforeAfterFile['changes'][number]) => (!c.before || !c.after) && (c.before ?? c.after)?.trips === 0 && Object.values((c.before ?? c.after)!.headway).every(h => h == null);

/**
 * CIV-6866: a part-week route with weekday trips in only one of the two weeks read (YRT 360: Fridays, then none). One week can't say it was
 * added or removed, so it is neither, and no frequency change is read from it.
 */
export const isOneWeekOnly = (c: Pick<StudioRouteChange, 'before' | 'after'>): boolean => (!c.before || !c.after) && !!(c.before ?? c.after)?.countedOn;

/** CIV-6866: a route's days in the two weeks read, by name, from its change or, where its figures are the same, the file's own list. */
export const comparedDaysOf = (file: StudioBeforeAfterFile, route: string): Pick<StudioRouteChange, 'before' | 'after'> | undefined =>
  pairedChanges(file).find(c => c.route === route) ?? file.otherWeekdays?.find(c => c.route === route);

/**
 * #1674: whether a side's trips run during a period (its first trip before the period ends, its last after it starts). A
 * null grade there is a route with no regular frequency on the map (Kingston 2: one direction with 2 trips), not one
 * with no service.
 */
function runsInPeriod(day: { first: number | null; last: number | null } | null, period: PeriodKey): boolean {
  const p = PERIOD_MINUTES[period];
  return !!day && !!p && day.first != null && day.last != null && day.first < p.end && day.last >= p.start;
}

/** Frequency changes in a comparison, by the shared rule (a grade move on the one scale), biggest first. */
export function frequencyChanges(file: StudioBeforeAfterFile) {
  const out: Array<{ cardWords: { before: string; after: string } | null; route: string; name: string | null; period: string; hours: string; before: number | null; after: number | null; beforeRuns: boolean; afterRuns: boolean; steps: number; better: boolean; publicChange: boolean; tripsBefore: number | null; tripsAfter: number | null }> = [];
  for (const c of pairedChanges(file)) for (const period of isOneWeekOnly(c) ? [] : PERIOD_KEYS) {
    const before = c.before?.headway[period] ?? null, after = c.after?.headway[period] ?? null;
    const change = frequencyChange(before, after);
    // CIV-4800 (#1508): where a side runs only part of the period, both sides in the route card's words, as Studio shows them.
    const cardWords = c.before?.edge?.[period] || c.after?.edge?.[period] ? pairFigures(c.before ?? null, c.after ?? null, period) : null;
    // Atlas-Internal#1712: TTC 54's Late reads "every 10 min until 1:30 AM" on both sides: no change to tell.
    if (cardWords && cardWords.before === cardWords.after) continue;
    const beforeRuns = runsInPeriod(c.before, period), afterRuns = runsInPeriod(c.after, period);
    // CIV-5869: both sides reading Irregular (still running, no map grade on either side: a wait past the slowest
    // grade against no figure) is no frequency change, however the waits differ; a part-period row keeps its card words.
    if (change && !cardWords && beforeRuns && afterRuns && (before == null || publicTierOf(before) == null) && (after == null || publicTierOf(after) == null)) continue;
    if (change) out.push({ cardWords, route: c.route, name: c.name, period: PERIOD_LABELS[period], hours: formatPeriodRange(period), before, after, beforeRuns, afterRuns, steps: change.steps, better: change.better, publicChange: change.publicChange, tripsBefore: c.before?.trips ?? null, tripsAfter: c.after?.trips ?? null, countedOn: { before: { countedOn: c.before?.countedOn }, after: { countedOn: c.after?.countedOn } }, daysApart: countedOnDifferentDays(c.before, c.after) });
  }
  return out.sort((a, b) => b.steps - a.steps || Number(b.publicChange) - Number(a.publicChange));
}

/**
 * CIV-5243: one route's place in a comparison, for a planner checking whether their route changed ("confirming the TTC 29
 * and 929 didn't change took paging through 92 rows"). Matched by findRoute and otherExactMatches, as route_frequency
 * matches, over every route the comparison names (changed, added, removed and unchanged); each exact match is its own entry.
 */
export function comparisonRoutes(file: StudioBeforeAfterFile, query: string): Array<{ route: string; name: string | null; kind: 'added' | 'removed' | 'changed' | 'unchanged' | 'uncounted' | 'oneWeek' }> {
  const paired = pairedChanges(file);
  // CIV-6054: a route drawn on both sides ran in both compared schedules, whatever today's feed now lists. The lines
  // keys are that evidence in the file itself, so they stand in where an older file has no unchanged list (and agree
  // with it where it has one); a changed route keeps its change entry above.
  const sideLines = file.lines && !Array.isArray(file.lines) ? file.lines : null;
  const bothSides = sideLines && sideLines.before && sideLines.after ? Object.keys(sideLines.before).filter(r => Object.prototype.hasOwnProperty.call(sideLines.after, r)) : [];
  const unchangedRoutes = [...new Set([...(Array.isArray(file.unchanged) ? file.unchanged : []), ...bothSides])];
  const entries = [
    ...pairChanges(file.changes).filter(isUncounted).map(c => ({ shortName: c.route, name: c.route, longName: c.name, mode: '', route: c.route, kind: 'uncounted' as const })),
    ...paired.map(c => ({ shortName: c.route, name: c.route, longName: c.name, mode: '', route: c.route, kind: (isOneWeekOnly(c) ? 'oneWeek' : !c.before ? 'added' : !c.after ? 'removed' : 'changed') as 'oneWeek' | 'added' | 'removed' | 'changed' })),
    ...unchangedRoutes.filter(r => !pairChanges(file.changes).some(c => c.route === r)).map(r => ({ shortName: r, name: r, longName: null, mode: '', route: r, kind: 'unchanged' as const })),
  ];
  const picked = findRoute(entries, query);
  if (!picked) return [];
  return [picked, ...otherExactMatches(entries, query, picked)].map(e => ({ route: e.route, name: e.longName, kind: e.kind }));
}

// ---- Buses needed (CIV-1693; read through the store since CIV-1977, so the hosted server has it too) ----

export type BusesNeeded =
  | { cached: false }
  | { cached: true; feed: string; olderSchedule: boolean; referenceDate: string; groups: StudioVehicleGroup[]; noDayFigure?: true; /** The file has no group for the route in any part of any day. */ notInFile?: true };

/** A route number without leading zeros: Studio's file names Hamilton's routes "01", "02" (#1617). */
const noLeadingZeros = (r: string) => r.trim().replace(/^0+(?=\d)/, '');

/**
 * Buses needed to run a route in a period, from Studio's own buses-needed file (the same figures Studio's page shows).
 * It never runs the calculation itself: on a large agency that takes minutes (manager, 2026-11-17: "buses_needed must
 * not spawn an 8-minute calculation per question"). Where no file exists it says so, with no build command (#1613).
 */
export async function busesNeeded(slug: string, route: string, period: PeriodKey, day: StudioDay = 'Weekday'): Promise<BusesNeeded> {
  const v = await store.vehicles(slug);
  if (!v) return { cached: false };
  const newest = store.newestFeedName ? await store.newestFeedName(slug) : null;
  // CIV-3172: the route is found with the same matcher every other tool uses (findRoute), over the file's route names.
  // CIV-5234: a Saturday or Sunday the file was built without (before this) has no figure: said so, never read from the weekday.
  if (day !== 'Weekday' && !v.days?.[day]) return { cached: true, feed: v.feed, olderSchedule: !!newest && newest !== v.feed, referenceDate: v.referenceDate, groups: [], noDayFigure: true };
  const dayRows = day === 'Weekday' ? v.periods : v.days![day]!;
  const names = [...new Set(Object.values(dayRows).flatMap(gs => (gs ?? []).flatMap(g => g.routes)))];
  const find = (of: readonly string[]) => findRoute(of.map(n => ({ shortName: noLeadingZeros(n), name: n, longName: null, mode: '' })), noLeadingZeros(route));
  const picked = find(names);
  // CIV-7155: a route the file has on another day only isn't one Atlas lacks.
  const anyDay = picked ?? find([...new Set([v.periods, ...Object.values(v.days ?? {})].flatMap(d => Object.values(d ?? {}).flatMap(gs => (gs ?? []).flatMap(g => g.routes))))]);
  const groups = picked ? (dayRows[period] ?? []).filter(g => g.routes.includes(picked.name)) : [];
  return { cached: true, feed: v.feed, olderSchedule: !!newest && newest !== v.feed, referenceDate: v.referenceDate, groups, ...(anyDay ? {} : { notInFile: true as const }) };
}

/** CIV-4790: every group in Studio's file for a period, for the agency total (the groups share no routes: shared/studioVehicles.ts agencyFleet adds them up). */
export async function agencyBusesNeeded(slug: string, period: PeriodKey, day: StudioDay = 'Weekday'): Promise<BusesNeeded> {
  const v = await store.vehicles(slug);
  if (!v) return { cached: false };
  const newest = store.newestFeedName ? await store.newestFeedName(slug) : null;
  if (day !== 'Weekday' && !v.days?.[day]) return { cached: true, feed: v.feed, olderSchedule: !!newest && newest !== v.feed, referenceDate: v.referenceDate, groups: [], noDayFigure: true };
  return { cached: true, feed: v.feed, olderSchedule: !!newest && newest !== v.feed, referenceDate: v.referenceDate, groups: studioGroups(v, day, period) ?? [] };
}
