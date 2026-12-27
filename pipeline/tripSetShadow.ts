/**
 * Stretch shadow stamping (CIV-4128, moved out of tripSets.ts): writes the trip-set selector's
 * results onto route features as JSON-only fields. Tiles leave them out (prepareAgencyRoutesForTiles).
 */
// tripSets first: the same module order as before the move (pieces.ts and tripSets.ts import each other).
import { stopPeriodValues, type DirectionStretches, type Stretch } from './tripSets.js';
import { rollupDirection, rollupRoute, type DirectionRollup, type RouteRollup } from './tripSetRollups.js';
import { SHARED_STOP_READING, type SharedStopReading } from './splitPathWords.js';
import {
  CHART_WINDOWS,
  PERIOD_WINDOWS,
  encodeStopRuns,
  featureStretchMeta,
  rowSteadyByPeriod,
  stretchFilterValue,
  stretchPeriods,
  stretchRowPeriods,
  stretchRowValues,
  type ChartWindowKey,
  type StretchPeriod,
} from './stretchPeriods.js';
import { PERIOD_KEYS, type PeriodKey } from '../shared/config.js';
import type { StretchRowValues } from '../shared/routeProperties.js';
import { MAIN_STRETCH_FIRST_FIELD, MAIN_STRETCH_HOURLY_FIELD, MAIN_STRETCH_LAST_FIELD, mainStretchHourlyValue, mainStretchSpanValues, type WithHours } from '../shared/routeReadingFields.js';
import { NO_PERIOD_SERVICE_TILE_VALUE } from '../shared/pmtilesProps.js';
import { MIN_OWN_DEPARTURES } from '../shared/ownDepartures.js';
import { originLabelOf } from './convergingOrigins.js';
import { endSectionSlot, withEndSections, type EndSectionTrips } from './endSectionRows.js';
import { branchReadingsFromEnv, directionPieceReadings, pieceReadingsForFeature, nameUnnamedPiece, piecePeriodTreatments, busiestStop } from './pieces.js';

/** Shadow keys stamped by stampStretchShadow. JSON only: tiles leave them out (prepareAgencyRoutesForTiles). */
export const STRETCH_SHADOW_KEYS = [
  'stretchRouteLimited',
  'stretchPeriodHeadway',
  'stretchPeriodCoverage',
  'stretchPeriodSustained',
  'stretchPeriodSustainedMid',
  'stretchPeriodOneGap',
  'stretchPeriodTypical',
  'stretchPeriodEdge',
  'stretchPeriodGap',
  'stretchPeriodTwoGaps',
  'stretchPeriodWaitAcross',
  'stretchRoutePeriodHeadway',
  'stretchPeriodRange',
  'stretchNight30',
  'stretchNight60',
  'stretchNight90',
  'stretchNightPartial30',
  'stretchNightPartial60',
  'stretchNightPartial90',
  'stretchAllDayHeadway',
  'stretchMiddayWait',
  'stretchFrequentService',
  'stretchResearchFrequentService',
  'stretchMeta',
  'stretchRowPeriods',
  'splitPathStop',
  'sharedStopLine',
  'sharedStopRow',
  'rowSteadyByPeriod',
  'routeNoFigureReason',
  'stretchMainConsistent',
  'stretchRole',
  'stretchIndex',
  'stretchCovers',
  'pieceReadings',
  'rowPeriodEdge',
  'rowPeriodEdgeStop',
  'rowPeriodGap',
  'periodGapSpread',
  'periodTopGaps',
  'rowMeasuringStopEdge',
  'rowSubstituteEdge',
  'stopPeriodEdges',
  'headwayByPeriodSustainedMid',
  'routeChartWindowHeadway',
  'routeChartWindowTrunkHeadway',
  'routeChartWindowEdgeWaitFail',
] as const;

type ShadowFeature = { properties: Record<string, unknown> };

/** CIV-3802: a feature's own stops in travel order (stopOrder), else as the caller lists them. */
const travelOrderOf = (feature: ShadowFeature, stopsOf: (feature: ShadowFeature) => readonly string[]): readonly string[] =>
  (feature.properties.stopOrder as readonly string[] | undefined) ?? stopsOf(feature);

/** CIV-3802: the stretches with end sections added in the named direction-days, from the patterns their features draw. */
function endSectionStretches(
  byKey: ReadonlyMap<string, DirectionStretches>,
  features: readonly ShadowFeature[],
  slotOf: (feature: ShadowFeature) => { group: string; dirId: string; day: string } | null,
  stopsOf: (feature: ShadowFeature) => readonly string[],
  keys: ReadonlySet<string>,
  tripsByKey?: ReadonlyMap<string, EndSectionTrips>,
): Map<string, DirectionStretches> {
  const out = new Map(byKey);
  const drawn = new Map<string, (readonly string[])[]>();
  for (const feature of features) {
    const slot = slotOf(feature);
    if (!slot) continue;
    const key = `${slot.group}::${slot.dirId}::${slot.day}`;
    if (keys.has(key)) (drawn.get(key) ?? drawn.set(key, []).get(key)!).push(travelOrderOf(feature, stopsOf));
  }
  for (const [key, patterns] of drawn) {
    const d = byKey.get(key);
    if (d) out.set(key, withEndSections(d, patterns, tripsByKey?.get(key)));
  }
  return out;
}

/**
 * CIV-6520: whether these paths take turns over the day: between any two, each runs at least MIN_OWN_DEPARTURES buses in a row before the
 * other's next one (MiWay 90 swaps at 4 PM and back at 8). Paths that alternate, singly or in pairs, don't. A path whose trips are
 * all another's isn't a second path.
 */
export function pathsTakeTurns(paths: ReadonlyArray<ReadonlySet<string>>, timesOf: (ids: Set<string>) => readonly number[]): boolean {
  return paths.every((a, i) => paths.slice(i + 1).every(b => {
    const onlyIn = (x: ReadonlySet<string>, y: ReadonlySet<string>) => timesOf(new Set([...x].filter(id => !y.has(id))));
    const [onlyA, onlyB] = [onlyIn(a, b), onlyIn(b, a)];
    if (onlyA.length === 0 || onlyB.length === 0) return true;
    const order = [...onlyA.map(at => ({ at, path: 0 })), ...onlyB.map(at => ({ at, path: 1 }))].sort((x, y) => x.at - y.at);
    let run = 0;
    return order.every((bus, k) => {
      run = k > 0 && order[k - 1].path === bus.path ? run + 1 : 1;
      return run >= MIN_OWN_DEPARTURES || order[k + 1]?.path === bus.path;
    });
  }));
}

/**
 * Stamps the stretch shadow fields (spec section 4) on every feature whose route direction day has
 * stretch data. `slotOf` gives a feature's stop-group key parts (the stopDepsByGroup key), null to
 * skip it. Nothing reads these fields yet.
 */
export function stampStretchShadow(
  features: readonly ShadowFeature[],
  byKeyIn: ReadonlyMap<string, DirectionStretches>,
  slotOf: (feature: ShadowFeature) => { group: string; dirId: string; day: string } | null,
  /** A feature's own drawn stops, for its stretch role (5b card rows). */
  stopsOf: (feature: ShadowFeature) => readonly string[] = () => [],
  /** CIV-995 (b): the row's own trips (its headsign's trip ids) and each trip's first departure; null when unknown. */
  rowTripsOf: (feature: ShadowFeature) => { ids: readonly string[]; span: (id: string) => [number, number] | undefined; frequencyTrip: (id: string) => boolean } | null = () => null,
  /** CIV-1959 #1636 (ATLAS_BRANCH_READINGS=1 only): a stop's name, for a branch no headsign names. */
  stopNameOf?: (stopId: string) => string | undefined,
  /** CIV-1959 #1636: told about every branch piece no feature stands for, with its name or why it has none (the log of what was named). */
  onUnnamedPiece?: (info: { key: string; index: number; stops: number; first: string; last: string; tailStops: readonly string[]; refTrips?: number; busiest?: string; busiestTrips?: number; ref: string; to?: string; from?: string; why?: string }) => void,
  /** CIV-3804: direction keys (`route::dir::day`) from an agency's endTailRows, whose rows stand for the tail they end on. */
  endTailKeys?: ReadonlySet<string>,
  /** CIV-3802: direction keys (`route::dir::day`) from an agency's endSectionRows, whose rows each stand for the section their pattern ends on. */
  endSectionKeys?: ReadonlySet<string>,
  /** CIV-4198: of those, the direction-days whose rows choose which trips a section reads (endSectionRows `trips`). */
  endSectionTrips?: ReadonlyMap<string, EndSectionTrips>,
  /** CIV-4514 (#2316): the morning after a day at a stop (the row pass's nextMorningAt), so a stretch's hour counts and span run on into the night as its rows' do. */
  nextMorningAt?: (route: string, dirId: string | number, day: string, stopId: string, own: readonly number[], headsign?: string | null) => readonly number[],
  /** CIV-7670: whether a named stretch stands for no row, so the row that covers it reads the main stretch (stretchWithNoRow). */
  noRowFor: (key: string, stops: readonly string[]) => boolean = () => false,
): ReadonlyMap<ShadowFeature, (stopId: string) => boolean> {
  /** CIV-7587: the rows that read several paths together (mergedTailOf), and whether a stop is on only some of those paths. */
  const onlySomePaths = new Map<ShadowFeature, (stopId: string) => boolean>();
  // CIV-3802: a named direction-day gets an end section for each pattern that runs on past its main stretch.
  const byKey = endSectionKeys && endSectionKeys.size > 0 ? endSectionStretches(byKeyIn, features, slotOf, stopsOf, endSectionKeys, endSectionTrips) : byKeyIn;
  // CIV-995: each stretch's row values once, for the features whose own slot it is.
  const rowValues = new Map<Stretch, StretchRowValues>();
  const rowsOf = (s: Stretch): StretchRowValues => {
    let v = rowValues.get(s);
    if (!v) { v = stretchRowValues(s); rowValues.set(s, v); }
    return v;
  };
  const rollups = new Map<string, DirectionRollup | null>();
  const rollupOf = (key: string): DirectionRollup | null => {
    if (!rollups.has(key)) {
      const d = byKey.get(key);
      rollups.set(key, d ? rollupDirection(d) : null);
    }
    return rollups.get(key)!;
  };
  // Route day → its directions (every direction drawn that day counts as run by day).
  const routeDirs = new Map<string, Set<string>>();
  for (const feature of features) {
    const slot = slotOf(feature);
    if (!slot) continue;
    const routeKey = `${slot.group}::${slot.day}`;
    let dirs = routeDirs.get(routeKey);
    if (!dirs) { dirs = new Set(); routeDirs.set(routeKey, dirs); }
    dirs.add(slot.dirId);
  }
  const routeRollups = new Map<string, RouteRollup | null>();
  const routeRollupOf = (group: string, day: string): RouteRollup | null => {
    const routeKey = `${group}::${day}`;
    if (!routeRollups.has(routeKey)) {
      const dirIds = [...(routeDirs.get(routeKey) ?? [])];
      const dirs = dirIds.map(dirId => rollupOf(`${group}::${dirId}::${day}`));
      routeRollups.set(routeKey, dirs.some(d => d != null) ? rollupRoute(dirs) : null);
    }
    return routeRollups.get(routeKey)!;
  };
  const byPeriod = <T>(pick: (key: PeriodKey) => T) =>
    Object.fromEntries(PERIOD_WINDOWS.map(({ key }) => [key, pick(key)])) as Record<PeriodKey, T>;
  const branchReadings = branchReadingsFromEnv();
  const pieceReadingsByKey = new Map<string, ReturnType<typeof directionPieceReadings>>();
  const periodsByStretch = new Map<Stretch, Record<PeriodKey, StretchPeriod>>();
  const stretchPeriodsOf = (st: Stretch) => {
    let v = periodsByStretch.get(st);
    if (!v) { v = stretchPeriods(st); periodsByStretch.set(st, v); }
    return v;
  };
  // The tails a feature's own stops cover, best first: the one whose stops reach furthest along the row's own stop order, in a
  // direction-day an agency names in endTailRows (CIV-3804; a tail's end stop can be arrival-only and left out of it, #1425),
  // then the longest.
  const tailsCovered = (stretches: DirectionStretches, feature: ShadowFeature, key: string): number[] => {
    const own = new Set(stopsOf(feature));
    const ownOrder = endTailKeys?.has(key) ? new Map(((feature.properties.stopOrder as readonly string[] | undefined) ?? []).map((st, i) => [st, i])) : null;
    const reach = (t: { stops: readonly string[] }) => (ownOrder ? Math.max(-1, ...t.stops.map(st => ownOrder.get(st) ?? -1)) : 0);
    return stretches.tails
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => t.stops.length > 0 && t.stops.every(stop => own.has(stop)) && !noRowFor(key, t.stops))
      .sort((a, b) => reach(b.t) - reach(a.t) || b.t.stops.length - a.t.stops.length)
      .map(({ i }) => i);
  };
  // CIV-4511: the "from <origin>" rows of one slot (route, direction, day, headsign) each stand for their own tail, so the card draws
  // one row per origin. Two origins that meet partway both cover the stretch they share (TTC 52 eastbound: Westwood's own run is
  // tail 0, the stretch both run is tail 1), and the longest covered tail gave both tail 1, so one row hid the other. A row takes
  // the covered tail no other origin row covers; with none of its own it takes the best covered tail no earlier row claimed.
  const originTailOf = new Map<ShadowFeature, number | undefined>();
  {
    const groups = new Map<string, Array<{ feature: ShadowFeature; covered: number[] }>>();
    for (const feature of features) {
      const slot = slotOf(feature);
      if (!slot || originLabelOf(feature.properties.routeVariant) == null || endSectionKeys?.has(`${slot.group}::${slot.dirId}::${slot.day}`)) continue;
      const key = `${slot.group}::${slot.dirId}::${slot.day}`;
      const stretches = byKey.get(key);
      if (!stretches) continue;
      const gKey = `${key}::${String(feature.properties.headsign ?? '')}`;
      (groups.get(gKey) ?? groups.set(gKey, []).get(gKey)!).push({ feature, covered: tailsCovered(stretches, feature, key) });
    }
    for (const rows of groups.values()) {
      if (rows.length < 2) continue;
      const claimed = new Set<number>();
      for (const row of [...rows].sort((a, b) => a.covered.length - b.covered.length)) {
        const others = rows.filter(r => r !== row);
        const own = row.covered.find(i => !others.some(o => o.covered.includes(i)));
        const pick = own ?? row.covered.find(i => !claimed.has(i)) ?? row.covered[0];
        if (pick != null) claimed.add(pick);
        originTailOf.set(row.feature, pick);
      }
    }
  }
  // CIV-6520: the tails some feature of a direction-day covers (its stretchRole 'tail' or tailsCovered); a tail no feature covers
  // has no row of its own. Where it ends at the same last stop as the tail a feature does draw, that row reads both (below).
  const coveredTails = new Map<string, Set<number>>();
  for (const feature of features) {
    const slot = slotOf(feature);
    if (!slot) continue;
    const key = `${slot.group}::${slot.dirId}::${slot.day}`;
    const stretches = byKey.get(key);
    if (!stretches) continue;
    const set = coveredTails.get(key) ?? coveredTails.set(key, new Set()).get(key)!;
    for (const i of tailsCovered(stretches, feature, key)) set.add(i);
    const idx = originTailOf.get(feature);
    if (idx != null) set.add(idx);
  }
  const mergedTails = new Map<string, Stretch | null>();
  // The same tail read at the stop its path shares with the others, for keepSharedStopWords to choose between.
  const sharedReadings = new Map<string, Stretch>();
  // CIV-6520: the stop both paths share, for a tail that keeps its own path (splitPathsHaveMore reads the row's buses there).
  const splitStops = new Map<string, string>();
  // The tail's trips end at one stop (a trip's last stop), when every one of them does.
  const endStopOf = (stretches: DirectionStretches, tail: Stretch): string | null => {
    const at = stretches.timesAtStop;
    const ids = tail.countedTrips;
    if (!at || !ids || ids.size === 0) return null;
    const candidates = [stretches.main?.stops[stretches.main.stops.length - 1], tail.stops[tail.stops.length - 1]];
    for (const stop of candidates) {
      if (stop == null) continue;
      const ending = at(stop, true).countedTrips;
      if (ending && [...ids].every(id => ending.has(id))) return stop;
    }
    return null;
  };
  const mergedTailOf = (key: string, stretches: DirectionStretches, index: number): Stretch | null => {
    const memo = `${key}::${index}`;
    if (mergedTails.has(memo)) return mergedTails.get(memo)!;
    let out: Stretch | null = null;
    const tail = stretches.tails[index];
    const covered = coveredTails.get(key);
    const at = stretches.timesAtStop;
    // An origin tail (before the main stretch) ends where every trip of the direction ends, so it never pools: its row stands
    // for its start, not the terminus (Metra ME inbound, CTA 67). Only tails after or between read every trip to their terminus.
    const end = tail && tail.position !== 'before' && covered && at && !endSectionKeys?.has(key) ? endStopOf(stretches, tail) : null;
    if (tail && end != null && at) {
      const same = stretches.tails.filter((t, j) => j !== index && !covered!.has(j) && !t.coveredByEndSection && t.position !== 'before' && t.stops.length > 0 && endStopOf(stretches, t) === end);
      if (same.length > 0) {
        const ids = new Set<string>([...(tail.countedTrips ?? []), ...same.flatMap(t => [...(t.countedTrips ?? [])])]);
        // Read at a stop every one of those trips leaves from: the tail's own stops when they all pass one, else the main stretch's.
        const passAll = (stop: string) => stop !== end && at(stop, false, ids).departingTrips?.size === ids.size;
        const own = tail.stops.filter(passAll);
        const pool = own.length > 0 ? own : (stretches.main?.stops ?? []).filter(passAll);
        // Two paths whose buses alternate are each slower than the two together (HRT 26: every 60 on each, every 30 where they meet), so
        // the row keeps its own stop. Only paths that take turns over the day (OC Transpo 62) are read as one.
        const best = pool[Math.floor(pool.length / 2)];
        if (pool.length > 0) {
          const shared: Stretch = { ...tail, refStop: best, ...at(best, false, ids) };
          if (pathsTakeTurns([tail, ...same].map(t => t.countedTrips ?? new Set<string>()), ids => at(best, false, ids).times)) out = shared;
          else {
            splitStops.set(memo, best);
            sharedReadings.set(memo, shared);
          }
        }
      }
    }
    mergedTails.set(memo, out);
    return out;
  };
  // CIV-6520: a direction's stretches with each drawn tail read as its row reads it (mergedTailOf), and the tails pooled into one.
  const pooledInto = new Map<string, Set<number>>();
  const pieceStretchCache = new Map<string, Pick<DirectionStretches, 'main' | 'tails'>>();
  const pieceStretchesOf = (key: string, stretches: DirectionStretches): Pick<DirectionStretches, 'main' | 'tails'> => {
    const hit = pieceStretchCache.get(key);
    if (hit) return hit;
    const covered = coveredTails.get(key) ?? new Set<number>();
    const pooled = pooledInto.get(key) ?? pooledInto.set(key, new Set()).get(key)!;
    const tails = stretches.tails.map((t, i) => {
      const merged = covered.has(i) ? mergedTailOf(key, stretches, i) : null;
      if (!merged) return t;
      const ids = merged.countedTrips;
      stretches.tails.forEach((o, j) => { if (j !== i && !covered.has(j) && ids && o.countedTrips && o.countedTrips.size > 0 && [...o.countedTrips].every(id => ids.has(id))) pooled.add(j); });
      return merged;
    });
    const out = { main: stretches.main, tails };
    pieceStretchCache.set(key, out);
    return out;
  };
  const namedTails = new Map<string, Set<number>>();
  const readingFeatures = new Map<string, ShadowFeature[]>();
  for (const feature of features) {
    const slot = slotOf(feature);
    if (!slot) continue;
    const key = `${slot.group}::${slot.dirId}::${slot.day}`;
    const stretches = byKey.get(key);
    const dir = rollupOf(key);
    const route = routeRollupOf(slot.group, slot.day);
    if (!stretches || !dir || !route) continue;
    const p = feature.properties;
    p.stretchPeriodHeadway = byPeriod(k => dir.period[k].value);
    p.stretchPeriodCoverage = byPeriod(k => dir.period[k].coverage);
    p.stretchPeriodSustained = byPeriod(k => dir.period[k].sustained);
    p.stretchPeriodSustainedMid = byPeriod(k => dir.period[k].sustainedMid);
    // #1267: Overnight is one number from the night verdict, so its old 2-6 AM wording inputs (one gap, typical-worst
    // range, late start or early end, one gap inside) are not stamped.
    p.stretchPeriodOneGap = byPeriod(k => k === 'overnight' ? false : dir.period[k].oneGap);
    p.stretchPeriodTypical = byPeriod(k => k === 'overnight' ? null : dir.period[k].typical);
    // #934: only periods with an edge reading, so most features carry an empty object at most.
    {
      const edges = Object.fromEntries(PERIOD_WINDOWS.flatMap(({ key }) => (key !== 'overnight' && dir.period[key].edge ? [[key, dir.period[key].edge]] : [])));
      if (Object.keys(edges).length > 0) p.stretchPeriodEdge = edges;
      else delete p.stretchPeriodEdge;
      const gaps = Object.fromEntries(PERIOD_WINDOWS.flatMap(({ key }) => (key !== 'overnight' && dir.period[key].gap ? [[key, dir.period[key].gap]] : [])));
      if (Object.keys(gaps).length > 0) p.stretchPeriodGap = gaps;
      else delete p.stretchPeriodGap;
      // CIV-5037: the main stretch's two long waits, for the card's words only.
      const twoGaps = Object.fromEntries(PERIOD_WINDOWS.flatMap(({ key }) => (key !== 'overnight' && dir.period[key].twoGaps ? [[key, dir.period[key].twoGaps]] : [])));
      if (Object.keys(twoGaps).length > 0) p.stretchPeriodTwoGaps = twoGaps;
      else delete p.stretchPeriodTwoGaps;
      // CIV-6261: the main stretch's one long wait across the period's end, for the words only.
      const across = Object.fromEntries(PERIOD_WINDOWS.flatMap(({ key }) => (key !== 'overnight' && dir.period[key].waitAcross ? [[key, dir.period[key].waitAcross]] : [])));
      if (Object.keys(across).length > 0) p.stretchPeriodWaitAcross = across;
      else delete p.stretchPeriodWaitAcross;
    }
    p.stretchRoutePeriodHeadway = byPeriod(k => route.period[k].value);
    p.stretchPeriodRange = byPeriod(k => k === 'overnight' ? null : route.period[k].range);
    p.stretchNight30 = route.night30;
    p.stretchNight60 = route.night60;
    p.stretchNight90 = route.night90;
    p.stretchNightPartial30 = route.nightPartial30;
    p.stretchNightPartial60 = route.nightPartial60;
    p.stretchNightPartial90 = route.nightPartial90;
    // Step 6 shadow: nothing reads these yet.
    p.stretchAllDayHeadway = route.allDay;
    p.stretchRouteLimited = route.limited;
    // Step 6: the all-day filter value and the #899 cap from the stretches (tiles: scalars; a
    // missing value or no midday service is the no-service sentinel, no cap is 0, so an MVT tile
    // never drops them and falls back to today's fields).
    p.routeAllDayHeadway = route.allDay ?? NO_PERIOD_SERVICE_TILE_VALUE;
    p.routeMiddayCap = route.middayCap == null ? 0 : Number.isFinite(route.middayCap) ? route.middayCap : NO_PERIOD_SERVICE_TILE_VALUE;
    p.stretchMiddayWait = route.middayWait;
    p.stretchFrequentService = slot.day === 'Weekday' ? route.frequent : false;
    p.stretchResearchFrequentService = route.research;
    // #1267: Overnight reads the night verdict's value (directionNightValue), as Night Service does.
    p.routeFilterHeadwayByPeriod = byPeriod(k => k === 'overnight' ? route.nightValue : route.period[k].filterValue);
    p.directionFilterHeadwayByPeriod = byPeriod(k => k === 'overnight' ? dir.nightDirectionValue : dir.period[k].filterValue);
    // CIV-1579 shadow (nothing reads it yet): the route value read on the main stretch alone (the trunk), every
    // direction passing, the worst deciding. Where the trunk has no value but the route has (a trunk under the branch
    // minimum), it is the route's own value, so a short-trunk route keeps today's D1 reading and the app can read this
    // alone. Overnight is unchanged: it reads the night verdict, as above.
    {
      const ewf: Partial<Record<PeriodKey, number>> = {};
      for (const { key } of PERIOD_WINDOWS) if (route.period[key].edgeWaitFail) ewf[key] = route.period[key].edgeWaitFail;
      if (Object.keys(ewf).length) p.routeEdgeWaitFailByPeriod = ewf; else delete p.routeEdgeWaitFailByPeriod;
    }
    // CIV-2013: the route's filter value, trunk value and CIV-238 edge mask over each chart window, weekdays only, for
    // the coverage study's window rules. JSON only (tiles never carry it); nothing on screen reads it.
    if (slot.day === 'Weekday' && CHART_WINDOWS.every(({ key }) => route.period[key] != null)) {
      const pick = <T>(f: (k: ChartWindowKey) => T) => Object.fromEntries(CHART_WINDOWS.map(({ key }) => [key, f(key)])) as Record<ChartWindowKey, T>;
      p.routeChartWindowHeadway = pick(k => route.period[k].filterValue);
      p.routeChartWindowTrunkHeadway = pick(k => route.period[k].trunkFilterValue ?? route.period[k].filterValue);
      p.routeChartWindowEdgeWaitFail = pick(k => route.period[k].edgeWaitFail);
    } else {
      delete p.routeChartWindowHeadway;
      delete p.routeChartWindowTrunkHeadway;
      delete p.routeChartWindowEdgeWaitFail;
    }
    p.routeTrunkHeadwayByPeriod = byPeriod(k => k === 'overnight' ? route.nightValue : route.period[k].trunkFilterValue ?? route.period[k].filterValue);
    // CIV-1579: which of the row's stops are on its direction's main stretch (1, else empty), run-length encoded
    // (encodeStopRuns), so coverage can count a trunk's stops without its branches. Aligned to the row's stopOrder,
    // never fullStopOrder: the full line lives in the sections file, and coverage reads the route file.
    const ownStops = p.stopOrder as readonly string[] | undefined;
    if (stretches.main && Array.isArray(ownStops) && ownStops.length > 0) {
      const onMain = new Set(stretches.main.stops);
      p.trunkStopMask = encodeStopRuns(ownStops.map(stop => (onMain.has(stop) ? 1 : null)));
    } else delete p.trunkStopMask;
    // CIV-321: per drawn stop and period, every trip of the direction running through the stop, along
    // the display-only full line where the row has one (S4), else the row's own stops.
    const stopOrder = (p.fullStopOrder ?? p.stopOrder) as readonly string[] | undefined;
    if (stretches.throughTimesAlong && Array.isArray(stopOrder) && stopOrder.length > 0) p.stretchStopPeriodValues = stopPeriodValues(stopOrder, stretches.throughTimesAlong, stretches.handoverAt, stretches.nextDaysAt);
    else delete p.stretchStopPeriodValues;
    // #1322: Overnight runs where the night verdict passes at 60 (the 90 grade is the Night Service page's only,
    // CIV-1329), not by the 2-6 AM midpoint test, which a first trip at 3 AM passes (RTD A Line).
    p.routeRunsByPeriod = byPeriod(k => k === 'overnight' ? route.night60 : route.period[k].runs);
    // Card rows (5b): which stretch this row stands for. A row whose own stops cover a whole tail
    // stands for it (the longest such tail); else one covering the whole main stretch stands for
    // the main stretch; else it is a variant (a short turn, a positioning trip, a pattern that only
    // touches a branch) and names no destination row.
    {
      const own = new Set(stopsOf(feature));
      const covers = (stops: readonly string[]) => stops.length > 0 && stops.every(stop => own.has(stop));
      const tailIdx = originTailOf.has(feature) ? originTailOf.get(feature) : tailsCovered(stretches, feature, key)[0];
      // CIV-3802: in a direction-day an agency names in endSectionRows, a row stands for the section its pattern ends on.
      const endSlot = endSectionKeys?.has(key) ? endSectionSlot(stretches, travelOrderOf(feature, stopsOf), endSectionTrips?.get(key)) : null;
      if (endSlot) { p.stretchRole = endSlot.role; p.stretchIndex = endSlot.index; }
      else if (tailIdx != null) { p.stretchRole = 'tail'; p.stretchIndex = tailIdx; }
      else if (stretches.main && covers(stretches.main.stops)) { p.stretchRole = 'main'; p.stretchIndex = 0; }
      else { p.stretchRole = 'variant'; delete p.stretchIndex; }
      // #1276: every stretch the row's stops cover, so a period edge (stretchPeriodEdge[k].stretch)
      // finds its rows where no row stands for that stretch (TTC 110 Weekday PM: tail 3).
      const coversAll: ('main' | number)[] = [
        ...(stretches.main && covers(stretches.main.stops) ? ['main' as const] : []),
        ...stretches.tails.flatMap((t, i) => (covers(t.stops) ? [i] : [])),
      ];
      // CIV-3802: a named row stands for its own section only, so another row's section never reads as run by others (#1823)
      // and the main row reads its own stretch.
      if (endSlot) { p.stretchCovers = [endSlot.role === 'main' ? 'main' : endSlot.index]; p.stretchNamedRow = true; }
      else if (coversAll.length > 0) p.stretchCovers = coversAll;
      else delete p.stretchCovers;
      if (!endSlot) delete p.stretchNamedRow;
    }
    // CIV-6520: the drawn tail's row reads every trip to its terminus (the tails no feature covers that end where it ends).
    const rowTail = p.stretchRole === 'tail' ? mergedTailOf(key, stretches, p.stretchIndex as number) : null;
    if (rowTail?.countedTrips && stretches.timesAtStop) {
      const ids = rowTail.countedTrips, at = stretches.timesAtStop;
      onlySomePaths.set(feature, stopId => { const here = at(stopId, false, ids).departingTrips?.size ?? 0; return here > 0 && here < ids.size; });
    }
    const rowStretches = rowTail ? { main: stretches.main, tails: stretches.tails.map((t, i) => (i === p.stretchIndex ? rowTail : t)) } : stretches;
    const metaOf = (s: typeof rowStretches) => featureStretchMeta(s, p.stretchRole as 'main' | 'tail' | 'variant' | undefined, p.stretchIndex as number | undefined, rowsOf,
      nextMorningAt ? (stopId, own) => nextMorningAt(slot.group, slot.dirId, slot.day, stopId, own) : undefined, stretches.timesAtStop);
    const meta = metaOf(rowStretches);
    p.stretchMeta = meta;
    const sharedReading = p.stretchRole === 'tail' ? sharedReadings.get(`${key}::${p.stretchIndex as number}`) : undefined;
    if (sharedReading) {
      const index = p.stretchIndex as number;
      p[SHARED_STOP_READING] = {
        tail: metaOf({ main: stretches.main, tails: stretches.tails.map((t, i) => (i === index ? sharedReading : t)) }).tails[index] as never,
        rowPeriods: stretchRowPeriods(sharedReading, rowTripsOf(feature)),
        ...(branchReadings ? { piece: piecePeriodTreatments(sharedReading, (st, k) => stretchFilterValue(stretchPeriodsOf(st)[k])) } : {}),
      } satisfies SharedStopReading;
    } else delete p[SHARED_STOP_READING];
    const splitStop = p.stretchRole === 'tail' ? splitStops.get(`${key}::${p.stretchIndex as number}`) : undefined;
    if (splitStop != null) p.splitPathStop = splitStop;
    else delete p.splitPathStop;
    // CIV-4561 (CIV-3534 Phase 4): the main stretch's hourly series as its own field, added beside the others; nothing reads it yet.
    const mainHourly = mainStretchHourlyValue(p as WithHours);
    if (mainHourly) p[MAIN_STRETCH_HOURLY_FIELD] = mainHourly;
    else delete p[MAIN_STRETCH_HOURLY_FIELD];
    // CIV-4562 (CIV-3534 Phase 4): the main stretch's first and last departure as their own fields, added the same way.
    const mainSpan = mainStretchSpanValues(p as Parameters<typeof mainStretchSpanValues>[0]);
    if (mainSpan) { p[MAIN_STRETCH_FIRST_FIELD] = mainSpan.first; p[MAIN_STRETCH_LAST_FIELD] = mainSpan.last; }
    else { delete p[MAIN_STRETCH_FIRST_FIELD]; delete p[MAIN_STRETCH_LAST_FIELD]; }
    // CIV-1959 B3 (ATLAS_BRANCH_READINGS=1, off by default): the direction's pieces and what each shows per period. A new field
    // only; nothing above or below changes with it set.
    if (branchReadings) {
      // CIV-6520: the pieces read each drawn tail as its row does (every trip to its terminus), so a branch line never keeps the
      // drawn path's own until/from words beside the row's figure (OC Transpo 62 midday: "every 31 until 11:59 AM").
      const pieceStretches = pieceStretchesOf(key, stretches);
      if (!pieceReadingsByKey.has(key)) {
        pieceReadingsByKey.set(key, directionPieceReadings(pieceStretches, (st, k) => stretchFilterValue(stretchPeriodsOf(st)[k])));
      }
      const readings = pieceReadingsByKey.get(key);
      if (readings) {
        p.pieceReadings = pieceReadingsForFeature(readings, pieceStretches, p.stretchRole as 'main' | 'tail' | 'variant' | undefined, p.stretchIndex as number | undefined);
        (readingFeatures.get(key) ?? readingFeatures.set(key, []).get(key)!).push(feature);
        if (p.stretchRole === 'tail' && p.stretchIndex != null) (namedTails.get(key) ?? namedTails.set(key, new Set()).get(key)!).add(p.stretchIndex as number);
      }
    }
    // CIV-995 (b): the periods in which every one of the row's own trips is counted at its stretch's reference stop, from
    // the trip ids (not counts). Only there may the card read the stretch's values for the row; elsewhere, its own trips.
    const ownSlot = p.stretchRole === 'main' ? stretches.main : p.stretchRole === 'tail' ? rowTail ?? stretches.tails[p.stretchIndex as number] : null;
    // CIV-3802: a named row stands for its section by the setting, so it reads the section's figure in every period the
    // section publishes one (its own trips are not checked against the section's, as the section is defined by them).
    const rowPeriods = ownSlot && endSectionKeys?.has(key) && endSectionSlot(stretches, travelOrderOf(feature, stopsOf), endSectionTrips?.get(key))
      ? PERIOD_KEYS.filter(k => rowsOf(ownSlot).cadence[k] != null)
      : ownSlot ? stretchRowPeriods(ownSlot, rowTripsOf(feature)) : [];
    if (rowPeriods.length > 0) p.stretchRowPeriods = rowPeriods;
    else delete p.stretchRowPeriods;
    // CIV-3748 (shadow, no reader): the row's own trips judged by the selector's own tests, per period.
    const rowSteady = rowSteadyByPeriod(rowTripsOf(feature));
    if (rowSteady && Object.keys(rowSteady).length > 0) p.rowSteadyByPeriod = rowSteady;
    else delete p.rowSteadyByPeriod;
    // CIV-1588 (#728 follow-up): a variant (short turn) whose own trips all run the main stretch in a period reads the
    // main stretch's steadiness there, not its own far-terminal flag. No new threshold: the main stretch's own verdict.
    const mainPeriods = p.stretchRole === 'variant' && stretches.main ? stretchRowPeriods(stretches.main, rowTripsOf(feature)) : [];
    if (mainPeriods.length > 0) {
      const consistent = rowsOf(stretches.main!).consistent;
      p.stretchMainConsistent = Object.fromEntries(mainPeriods.map(k => [k, consistent.includes(k)]));
    } else delete p.stretchMainConsistent;
  }
  // CIV-1959 #1636 (ATLAS_BRANCH_READINGS=1): each branch piece no feature stands for gets its name (nameUnnamedPiece) on its entry, on every
  // feature of the direction, where the card finds it. Nothing runs, and nothing is written, with the switch off.
  if (branchReadings) {
    for (const [key, fs] of readingFeatures) {
      const stretches = byKey.get(key);
      if (!stretches) continue;
      const named = namedTails.get(key) ?? new Set<number>();
      const own = fs.map(f => ({ headsign: String(f.properties.headsign ?? ''), stopOrder: ((f.properties.stopOrder as string[] | undefined) ?? []) }));
      stretches.tails.forEach((tail, index) => {
        // CIV-6520: a tail whose trips a drawn row already reads (pooled at their shared terminus) is no unnamed piece.
        if (named.has(index) || tail.coveredByEndSection || pooledInto.get(key)?.has(index)) return;
        const result = nameUnnamedPiece(tail.stops, tail.position, stretches.main?.stops ?? null, own, stopNameOf, tail.originStarts);
        // Read where most of its trips pass, not at the middle of a stretch only some of them run (see busiestStop); only where that stop has more trips than the reference stop.
        const tripsAt = (stop: string) => stretches.timesAtStop?.(stop).tripCount ?? 0;
        const busiest = stretches.timesAtStop ? busiestStop(tail.stops, tripsAt, tail.refStop) : tail.refStop;
        const best = tripsAt(busiest) > tripsAt(tail.refStop) ? busiest : tail.refStop;
        onUnnamedPiece?.({ key, index, stops: tail.stops.length, first: tail.stops[0], last: tail.stops[tail.stops.length - 1], tailStops: tail.stops, refTrips: tripsAt(tail.refStop), busiest: best, busiestTrips: tripsAt(best), ref: tail.refStop, ...result });
        if (!('to' in result || 'from' in result)) return;
        const alt = best !== tail.refStop ? { ...tail, refStop: best, ...stretches.timesAtStop!(best) } : null;
        const altPeriods = alt ? piecePeriodTreatments(alt, (st, k) => stretchFilterValue(stretchPeriodsOf(st)[k])) : null;
        for (const f of fs) {
          const readings = f.properties.pieceReadings as { pieces: Array<{ kind: string; index: number; to?: string; from?: string; refStop?: string; periods?: object }> } | undefined;
          const entry = readings?.pieces.find(piece => piece.kind === 'branch' && piece.index === index);
          if (!entry) continue;
          Object.assign(entry, 'to' in result ? { to: result.to } : { from: result.from });
          if (altPeriods && Object.keys(altPeriods).length > 0) Object.assign(entry, { refStop: best, periods: altPeriods });
        }
      });
    }
  }
  // The filter fields sit on every feature of a route-day or on none (no mixing with today's pools).
  const complete = new Map<string, boolean>();
  const anyStretch = new Set<string>();
  for (const feature of features) {
    const slot = slotOf(feature);
    if (!slot) continue;
    const routeKey = `${slot.group}::${slot.day}`;
    complete.set(routeKey, (complete.get(routeKey) ?? true) && feature.properties.routeFilterHeadwayByPeriod !== undefined);
    if (feature.properties.routeFilterHeadwayByPeriod !== undefined) anyStretch.add(routeKey);
  }
  for (const feature of features) {
    const slot = slotOf(feature);
    const routeKey = slot ? `${slot.group}::${slot.day}` : null;
    // CIV-3748 (shadow, no reader): why a route-day has no stretch figure.
    if (routeKey && !complete.get(routeKey)) feature.properties.routeNoFigureReason = anyStretch.has(routeKey) ? 'directionWithoutStretch' : 'noStretch';
    else delete feature.properties.routeNoFigureReason;
    if (routeKey && complete.get(routeKey)) continue;
    clearRouteStretchFigures(feature.properties);
  }
  return onlySomePaths;
}

/** The route-level stretch figures a route-day without a stretch reading drops (also stretchShadowPass.ts's partial weekdays). */
export function clearRouteStretchFigures(properties: Record<string, unknown>): void {
  delete properties.routeFilterHeadwayByPeriod;
  delete properties.routeRunsByPeriod;
  delete properties.directionFilterHeadwayByPeriod;
  delete properties.routeAllDayHeadway;
  delete properties.routeMiddayCap;
  delete properties.routeTrunkHeadwayByPeriod;
  delete properties.trunkStopMask;
}
