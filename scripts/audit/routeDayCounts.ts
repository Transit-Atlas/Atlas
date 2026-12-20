/**
 * CIV-6432: the counts a pipeline dry run needed by hand for CIV-6075 (run 50666006800), worked out from each side's
 * agency JSON with the app's own rules, so every dry-run compare reports them itself:
 * - route-days whose all-day figure goes to or from Infrequent (the grade past the last public maximum);
 * - route-days entering or leaving each frequency filter level the map offers (PUBLIC_TIER_MAXES, so 15, 30 and 60 too),
 *   read with All day picked (routePassesHeadwayFilter, exactly what the map draws);
 * - routes and agencies joining or leaving History, and routes moving between a figure, Limited and blank
 *   (buildV2Routes, the History build's own reading);
 * - route-days whose all-day figure is better than their best part of the day (should be 0), on the change side,
 *   with the base side's count beside it.
 * A route-day is one agency line (lineKeyOf) on one day type; it holds the lowest figure among its features, as the map
 * draws a route when any of its features passes.
 */
import { PERIOD_KEYS, PUBLIC_TIER_MAXES } from '../../shared/config.js';
import { routePassesHeadwayFilter } from '../../shared/routeHeadwayFilter.js';
import { filterHeadway } from '../../shared/routeReadingFields.js';
import { lineKeyOf } from '../../pipeline/dropGuard.js';
import { buildV2Routes } from '../../pipeline/historyV2.js';

type Props = Record<string, unknown>;
type Feature = { properties?: Props | null };

/** The map's frequency filter levels: the picker's options (HEADWAY_TIERS) bar Infrequent, which are the public maxes. */
export const FILTER_LEVELS: readonly number[] = PUBLIC_TIER_MAXES;
/** Above this all-day figure a route is drawn Infrequent. */
export const INFREQUENT_ABOVE = PUBLIC_TIER_MAXES[PUBLIC_TIER_MAXES.length - 1];

export interface RouteDay { allDay: number | null; bestPart: number | null; passes: Record<number, boolean> }
export type HistoryReading = 'figure' | 'limited' | 'blank';

export interface SideCounts {
  routeDays: Map<string, RouteDay>;
  /** History route key → its weekday reading. */
  history: Map<string, HistoryReading>;
}

const lowest = (values: Array<number | null>): number | null => {
  const nums = values.filter((v): v is number => v != null);
  return nums.length ? Math.min(...nums) : null;
};

/** One agency's route-days and History routes, keyed `slug|line|day` and `slug|historyKey`. */
export function sideCounts(slug: string, features: readonly Feature[]): SideCounts {
  const groups = new Map<string, { day: string; props: Props[] }>();
  for (const { properties: p } of features) {
    if (!p || p.routeId == null || p.stopId != null) continue;
    const day = String(p.day ?? '');
    const key = `${slug}|${lineKeyOf(p)}|${day}`;
    let g = groups.get(key);
    if (!g) { g = { day, props: [] }; groups.set(key, g); }
    g.props.push(p);
  }
  const routeDays = new Map<string, RouteDay>();
  for (const [key, { day, props }] of groups) {
    const passes: Record<number, boolean> = {};
    for (const max of FILTER_LEVELS) passes[max] = routePassesHeadwayFilter(props, 'all', day, max);
    routeDays.set(key, {
      allDay: lowest(props.map(p => filterHeadway(p, 'all'))),
      bestPart: lowest(PERIOD_KEYS.map(k => lowest(props.map(p => filterHeadway(p, k))))),
      passes,
    });
  }
  const history = new Map<string, HistoryReading>();
  for (const [key, route] of Object.entries(buildV2Routes(features as Feature[]).routes)) {
    const rep = route.rep as { h?: number; lim?: boolean };
    history.set(`${slug}|${key}`, rep.lim ? 'limited' : rep.h != null ? 'figure' : 'blank');
  }
  return { routeDays, history };
}

export function mergeCounts(into: SideCounts, from: SideCounts): void {
  for (const [k, v] of from.routeDays) into.routeDays.set(k, v);
  for (const [k, v] of from.history) into.history.set(k, v);
}

export const emptyCounts = (): SideCounts => ({ routeDays: new Map(), history: new Map() });

const isInfrequent = (d: RouteDay | undefined) => d?.allDay != null && d.allDay > INFREQUENT_ABOVE;
const betterAllDay = (d: RouteDay) => d.allDay != null && d.bestPart != null && d.allDay < d.bestPart;
const named = (keys: readonly string[], max = 8) =>
  keys.length ? ` (${keys.slice(0, max).map(k => k.split('|').join(' ')).join(', ')}${keys.length > max ? ', ...' : ''})` : '';

/** The summary section: one line per count, with up to 8 examples each. */
export function routeDayCountLines(base: SideCounts, change: SideCounts): string[] {
  const keys = [...new Set([...base.routeDays.keys(), ...change.routeDays.keys()])].sort();
  const toInf: string[] = [];
  const fromInf: string[] = [];
  const enter = new Map<number, string[]>(FILTER_LEVELS.map(m => [m, []]));
  const leave = new Map<number, string[]>(FILTER_LEVELS.map(m => [m, []]));
  for (const k of keys) {
    const b = base.routeDays.get(k);
    const c = change.routeDays.get(k);
    if (b && c) {
      if (!isInfrequent(b) && isInfrequent(c)) toInf.push(k);
      if (isInfrequent(b) && !isInfrequent(c)) fromInf.push(k);
    }
    for (const max of FILTER_LEVELS) {
      const bp = b?.passes[max] ?? false;
      const cp = c?.passes[max] ?? false;
      if (!bp && cp) enter.get(max)!.push(k);
      if (bp && !cp) leave.get(max)!.push(k);
    }
  }
  const hKeys = [...new Set([...base.history.keys(), ...change.history.keys()])].sort();
  const joins = hKeys.filter(k => !base.history.has(k));
  const leaves = hKeys.filter(k => !change.history.has(k));
  const moves = hKeys.filter(k => base.history.has(k) && change.history.has(k) && base.history.get(k) !== change.history.get(k));
  const agenciesOf = (m: Map<string, HistoryReading>) => new Set([...m.keys()].map(k => k.split('|')[0]));
  const ba = agenciesOf(base.history);
  const ca = agenciesOf(change.history);
  const agencyJoins = [...ca].filter(s => !ba.has(s)).sort();
  const agencyLeaves = [...ba].filter(s => !ca.has(s)).sort();
  const better = [...change.routeDays].filter(([, d]) => betterAllDay(d)).map(([k]) => k).sort();
  const betterBase = [...base.routeDays.values()].filter(betterAllDay).length;
  return [
    `- Infrequent (all-day figure over ${INFREQUENT_ABOVE} min): ${toInf.length} route-days go to it${named(toInf)}; ${fromInf.length} leave it${named(fromInf)}.`,
    ...FILTER_LEVELS.map(max => `- Filter ${max} min or better, all day: ${enter.get(max)!.length} route-days enter${named(enter.get(max)!)}; ${leave.get(max)!.length} leave${named(leave.get(max)!)}.`),
    `- History: ${joins.length} routes join${named(joins)}, ${leaves.length} leave${named(leaves)}, ${moves.length} move between a figure, Limited and blank${named(moves)}; agencies: ${agencyJoins.length} join${named(agencyJoins)}, ${agencyLeaves.length} leave${named(agencyLeaves)}.`,
    `- All-day figure better than its best part of the day (should be 0): ${better.length} route-days on the change side${named(better)}; ${betterBase} on the base side.`,
  ];
}
