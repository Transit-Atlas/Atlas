/**
 * CIV-4743: the stop card kind for compare-dry-runs.ts. No artifact stores stop-card rows: the app builds them in the
 * browser (buildStopRoutes, shared/stopRoutes.ts) from the agency's route file and its stop-edges file when a card opens,
 * so a change to how a stop card reads its rows showed as 0 changes (CIV-4223 read 0 against 1,436 rows a local sweep
 * found). Here each side's files go through that side's own copy of the card code (the base checkout's, passed as
 * --base-src; this checkout's for the change): for every route, day, stop on the route and period, the destination rows
 * as the card builds them for that route at that stop, with the stop-edges entries attached as the app attaches them.
 * A row whose figure or words differ is a change; changes are grouped by route, day, period and destination, with the
 * number of stops and one example stop, so a change that moves thousands of stops stays readable. CIV-5703: a figure
 * change counts under stop figures (what its rows say); only a words-only change counts under stop cards.
 *
 * CIV-6400: a route the card lists with no destination rows (trips here, no number: "Irregular") is a row too, keyed under
 * ROUTE_LIST_ROW, with its stop point's routePeriodBits passed as the app passes them.
 *
 * It reads one route at a time at a stop (the card shows every route at the stop and its sibling stops), which is what a
 * change to a row's own reading moves; a change to how routes interact on one card is not covered.
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { TimePeriod } from '../../shared/cardTypes.js';
import { stopRowWords } from '../../shared/stopRowText.js';
import { DAY_TYPES } from '../../shared/rules/days.js';
import { PERIOD_KEYS } from '../../shared/rules/periods.js';
import type { AgencyStopEdges, attachStopEdges } from '../../shared/stopEdges.js';
import type { buildStopRoutes, stopRoutePeriodBits, stopRowHeadway } from '../../shared/stopRoutes.js';
import type { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize.js';

/** One checkout's stop-card code. */
export interface StopCardCode {
  build: typeof buildStopRoutes;
  rowHeadway: typeof stopRowHeadway;
  normalize: typeof normalizeRouteFilterFeatures;
  /** Absent in a checkout from before CIV-4437: rows are then read without stop-edges entries. */
  attachEdges?: typeof attachStopEdges;
  /**
   * CIV-6400: each route's periods at the stop, from its stop point, as the app's card reads them (useStopCardData), so a
   * route with trips here but no number is listed in the card's route list ("Irregular"). Absent in a checkout from before
   * CIV-5730: that side then lists no such rows.
   */
  periodBits?: typeof stopRoutePeriodBits;
}

/** What compare-dry-runs reports per change (its Diff, without importing it back). */
export interface StopCardDiff { kind: 'stop cards' | 'stop figures'; slug: string; where: string; what: string; base: string; change: string }

/** Every period a stop card can be read for (the time menu's periods; "now" resolves to one of them). */
export const STOP_CARD_PERIODS: readonly TimePeriod[] = PERIOD_KEYS;

type Props = { routeId?: string; routeShortName?: string | null; routeLongName?: string | null; day?: string | null; stopOrder?: string[]; stopPeriodCoverageHeadways?: Record<string, unknown>; stopHeadways?: Record<string, unknown>; stopId?: string | number | null };
type Feature = GeoJSON.Feature & { properties: Props };

/**
 * CIV-6400: the destination a route-list row is keyed under. A route with trips at the stop in the period but no number has
 * no destination rows; the card lists it once, by route, with the route card's words ("Irregular"). Without it the compare
 * read such a route as "no row" (ABQ Ride 11 Saturday 6–9 AM at stop 1587), which looked like the card dropping the route.
 */
export const ROUTE_LIST_ROW = '(route list)';

/** A row as the card shows it: its figure and its words. */
export interface StopCardRow { figure: number | null; words: string }

type CompareBranch = { tripsText?: string; periodText?: string; rangeLow?: number; overnightCard?: true; directionId?: number; sharedEdge?: { text: string; every?: number | null } };

/**
 * CIV-6452: a row as the card shows it (stopRowWords, shared with StopRouteGroup): the period reading, the trips or
 * "Irregular" in place of a number, or the number alone with its "from" low. A shared stretch's words are the card's own
 * line (rowsOfSharedStretch), never added to a row: the compare printed "every 20, Irregular" and repeated phrases no
 * card shows.
 */
export function cardRow(b: CompareBranch, figure: number | null, period: TimePeriod): StopCardRow {
  const shown = stopRowWords({ hw: figure, periodText: b.periodText, tripsText: b.tripsText, overnightCard: b.overnightCard }, period);
  if (shown.limited) return { figure: null, words: shown.label ?? '' };
  return { figure, words: b.rangeLow != null ? `from ${b.rangeLow}` : '' };
}

/** The card's "Shared stretch" line for one direction, where its destinations share the stop and an edge gives words. */
export const SHARED_STRETCH_ROW = '(shared stretch)';

/**
 * One agency's stop-card rows: "<route>|<day>|<period>|<destination>" to each stop's row ("<stop>" to the row). Each side's
 * features are normalized with that side's code first, as the app does when it loads the file.
 */
export function stopCardRows(code: StopCardCode, slug: string, features: readonly Feature[], edges: AgencyStopEdges | null): Map<string, Map<string, StopCardRow>> {
  const all = structuredClone(features) as Feature[];
  code.normalize(all);
  const out = new Map<string, Map<string, StopCardRow>>();
  const byRoute = new Map<string, Feature[]>();
  // CIV-6400: each stop's point (routeIds, routePeriodBits), for the route list's no-number rows.
  const points = new Map<string, Feature[]>();
  for (const f of all) {
    if (f.geometry?.type === 'Point' && f.properties.stopId != null) {
      const id = String(f.properties.stopId);
      (points.get(id) ?? points.set(id, []).get(id)!).push(f);
    }
  }
  for (const f of all) {
    const id = f.properties.routeId;
    if (!id || !f.properties.day || !(DAY_TYPES as readonly string[]).includes(f.properties.day)) continue;
    (byRoute.get(id) ?? byRoute.set(id, []).get(id)!).push(f);
  }
  // CIV-7675: the stops whose own point lists each route: the card lists it there ("Irregular") with no value and on no row's stop list.
  const listedAt = new Map<string, string[]>();
  for (const [id, stopPoints] of points) for (const p of stopPoints) for (const route of (p.properties.routeIds as string[] | undefined) ?? []) (listedAt.get(route) ?? listedAt.set(route, []).get(route)!).push(id);
  for (const [routeId, routeFeatures] of byRoute) {
    for (const day of DAY_TYPES) {
      const dayFeatures = routeFeatures.filter(f => f.properties.day === day);
      if (dayFeatures.length === 0) continue;
      const stops = new Set<string>();
      // CIV-7634: a stop only a joined branch serves has values and is on no row's stop list, so a change there read as none.
      for (const { properties: p } of dayFeatures) for (const s of [...(p.stopOrder ?? []), ...Object.keys(p.stopHeadways ?? {}), ...Object.keys(p.stopPeriodCoverageHeadways ?? {})]) stops.add(s);
      for (const s of listedAt.get(routeId) ?? []) stops.add(s);
      for (const stop of stops) {
        const withEdges = code.attachEdges && edges ? code.attachEdges(dayFeatures, edges, [stop]) : dayFeatures;
        const layer = { type: 'FeatureCollection', features: withEdges } as GeoJSON.FeatureCollection;
        const stopPoints = points.get(stop);
        const bits = code.periodBits && stopPoints ? { routePeriodBitsByAgency: { [slug]: code.periodBits(stopPoints.map(p => p.properties)) } } : {};
        for (const period of STOP_CARD_PERIODS) {
          const routes = code.build({ siblingIdsByAgency: { [slug]: new Set([stop]) }, routesByAgency: { [slug]: new Set([routeId]) }, ...bits, layers: { [slug]: layer }, day, period });
          for (const r of routes) {
            if (r.noNumber) {
              const key = `${r.shortName || routeId}|${day}|${period}|${ROUTE_LIST_ROW}`;
              (out.get(key) ?? out.set(key, new Map()).get(key)!).set(stop, { figure: null, words: r.noNumber.text });
            }
            const seen = new Map<string, number>();
            for (const b of r.branches) {
              const head = b.headsign ?? '(no destination)';
              const nth = (seen.get(head) ?? 0) + 1;
              seen.set(head, nth);
              const key = `${r.shortName || routeId}|${day}|${period}|${head}${nth > 1 ? ` (${nth})` : ''}`;
              const cb = b as CompareBranch;
              (out.get(key) ?? out.set(key, new Map()).get(key)!).set(stop, cardRow(cb, code.rowHeadway(b, period) ?? null, period));
              if (cb.sharedEdge) {
                const sharedKey = `${r.shortName || routeId}|${day}|${period}|${SHARED_STRETCH_ROW}${cb.directionId != null ? ` ${cb.directionId}` : ''}`;
                (out.get(sharedKey) ?? out.set(sharedKey, new Map()).get(sharedKey)!).set(stop, { figure: cb.sharedEdge.every ?? null, words: cb.sharedEdge.text });
              }
            }
          }
        }
      }
    }
  }
  return out;
}

/**
 * A row as the card prints it. CIV-6792: a row the card shows in words is those words alone ("every 10 min until 7:50 AM"); with
 * "no figure" in front, a figure that only gained its hours read as a lost one. "blank" is a row with neither.
 */
const showRow = (r: StopCardRow | undefined) => (!r ? 'no row' : r.figure == null ? r.words || 'blank' : `every ${r.figure}${r.words ? `, ${r.words}` : ''}`);

/** One agency's stop-card rows, base against change: per route, day, period and destination, the stops whose row changed. */
export function diffStopCards(slug: string, base: ReadonlyMap<string, ReadonlyMap<string, StopCardRow>>, change: ReadonlyMap<string, ReadonlyMap<string, StopCardRow>>): { diffs: StopCardDiff[]; rows: number } {
  const diffs: StopCardDiff[] = [];
  let rows = 0;
  for (const key of [...new Set([...base.keys(), ...change.keys()])].sort()) {
    const b = base.get(key) ?? new Map<string, StopCardRow>();
    const c = change.get(key) ?? new Map<string, StopCardRow>();
    let figure = 0;
    let words = 0;
    let figureExample: string | undefined;
    let wordsExample: string | undefined;
    for (const stop of [...new Set([...b.keys(), ...c.keys()])].sort()) {
      const x = b.get(stop);
      const y = c.get(stop);
      if (x && y && x.figure === y.figure && x.words === y.words) continue;
      if (x?.figure !== y?.figure) { figure++; figureExample ??= stop; }
      else { words++; wordsExample ??= stop; }
    }
    if (!figureExample && !wordsExample) continue;
    rows += figure + words;
    const [route, day, period, head] = key.split('|');
    const where = `${route} ${day} to ${head}, ${period}`;
    // CIV-5703: a figure change counts under stop figures, as its rows read; a words-only change stays stop cards.
    if (figureExample) diffs.push({ kind: 'stop figures', slug, where, what: `${figure} stop${figure === 1 ? '' : 's'} figure (e.g. stop ${figureExample})`, base: showRow(b.get(figureExample)), change: showRow(c.get(figureExample)) });
    if (wordsExample) diffs.push({ kind: 'stop cards', slug, where, what: `${words} stop${words === 1 ? '' : 's'} words only (e.g. stop ${wordsExample})`, base: showRow(b.get(wordsExample)), change: showRow(c.get(wordsExample)) });
  }
  return { diffs, rows };
}

/** A checkout's stop-card code: this one's, or (base side) the one under --base-src. */
export async function loadStopCardCode(srcDir?: string): Promise<StopCardCode> {
  const at = (file: string) => pathToFileURL(srcDir ? resolve(srcDir, file) : resolve(import.meta.dirname, '../..', file)).href;
  const cards = await import(at('shared/stopRoutes.ts')) as { buildStopRoutes: StopCardCode['build']; stopRowHeadway: StopCardCode['rowHeadway']; stopRoutePeriodBits?: StopCardCode['periodBits'] };
  // CIV-5643: a base checkout from before the move has it in routeHeadwayFilter.
  const filter = await import(at('shared/routeFilterNormalize.ts')).catch(() => import(at('shared/routeHeadwayFilter.ts'))) as { normalizeRouteFilterFeatures: StopCardCode['normalize'] };
  const edges = await import(at('shared/stopEdges.ts')).catch(() => null) as { attachStopEdges?: StopCardCode['attachEdges'] } | null;
  return { build: cards.buildStopRoutes, rowHeadway: cards.stopRowHeadway, normalize: filter.normalizeRouteFilterFeatures, attachEdges: edges?.attachStopEdges, periodBits: cards.stopRoutePeriodBits };
}
