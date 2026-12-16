/**
 * The row's terminal-stop period, hour and edge values (Step 5 of processStopRow), moved out of
 * process-core.ts in CIV-4121 with no change to any value.
 */
import { MINUTES_PER_DAY, PERIOD_MINUTES as PERIODS, periodKeyForHour, SPARKLINE_HOURS, type PeriodKey, type HeadwayByPeriod, type HeadwayByPeriodMaxGap, type HeadwayByPeriodSustained } from '../shared/config.js';
import { computeHourFigures, computeHourMaxGaps, hourReadingWithNextMorning, countDayDepartures, type DepartureSpan, hasDepartureInClockHour, computePeriodHeadways, computePeriodMaxGaps, computePeriodSustained, computeResearchFrequentService, headsignOverlapMinHeadway, periodHeadwayInWindow, sparseOvernightHeadway, resolveTerminalPeriodHeadway } from './headway-utils.js';
import type { GeoJsonFeature } from './geojson-types.js';
import { computePeriodCoverageHeadways, departuresInWindow } from './headway-utils.js';
import { decidePeriod, type PeriodValue } from './routeGrading.js';
import { periodEdge, periodLongGaps, wordsOnlyEdge } from './periodEdges.js';
import { computePeriodGapSpread, computePeriodTopGaps } from './headway/periods.js';
import { filterValueWithCap } from './stretchPeriods.js';
import { branchReadingsFromEnv } from './pieces.js';
import { totalDepartures } from '../shared/combinedService.js';
import type { HeadwayByHour } from '../shared/routeProperties.js';
import { t2m } from './transit-utils.js';
import type { GtfsData } from '../types/gtfs.js';

export interface RowPeriodContext {
  feature: GeoJsonFeature;
  shortName: string;
  dirId: string;
  day: string;
  onShape: ReadonlyArray<{ stopId: string }>;
  featureHeadsign: string | null | undefined;
  featureMetricHeadsign: (feature: GeoJsonFeature) => string | null;
  stopDepsByHeadsignGroup: Map<string, Map<string, number[]>>;
  shapeMap: Map<string, number[]> | undefined;
  metricStopMap: Map<string, number[]>;
  stopMetricMap: Map<string, number[]>;
  terminalReadsSibling: () => { reads: boolean; terminal: string | null; lastPooled: string | null };
  terminalReadTimes: (stopId: string | undefined | null) => number[] | undefined;
  pooledHeadlineTimes: (terminalId: string | undefined) => number[] | null;
  selectTerminalDepartureTimes: (shapeTimes: number[] | undefined, headsignTimes: number[] | undefined) => number[] | undefined;
  floorStopsOf: (stopIds: readonly string[], readable: (stopId: string) => boolean, overnight?: boolean) => string[];
  servedByFewerTrips: (pool: readonly number[] | null) => string[];
  nextMorningAt: (route: string, dirId: string | number, day: string, stopId: string, own: readonly number[], headsign?: string | null) => readonly number[];
  mergedDepartureSpan: (byHour: Record<number, number>, fromTerminal: Record<number, boolean>, terminalList: readonly number[] | undefined, ownSpan: DepartureSpan | undefined) => DepartureSpan | undefined;
  allStopHw: Record<string, number>;
  allStopPeriodHw: Record<string, Partial<Record<PeriodKey, number>>>;
  ownStopPeriodHw: Record<string, Partial<Record<PeriodKey, number>>>;
  sparseOvernightStopHw: Record<string, number>;
  allStopPeriodCoverageHw: Record<string, HeadwayByPeriod>;
  allStopPeriodMaxGaps: Record<string, HeadwayByPeriodMaxGap>;
  allStopPeriodSustained: Record<string, HeadwayByPeriodSustained>;
  allStopHourHw: Record<string, HeadwayByHour>;
  ownFallbackPeriodHw: Map<string, Set<PeriodKey>>;
  thinPoolFallbackPeriodHw: Map<string, Map<PeriodKey, PeriodValue>>;
  sparseOvernightBranchHw: Map<GeoJsonFeature, number>;
  withheldOvernightFeatures: Set<GeoJsonFeature>;
  rowOwnLists: Map<GeoJsonFeature, string>;
  /** CIV-4465: the row's own trips at its end stop, each trip's time there mapped to its first-stop departure (rowTripFirstDepartures). */
  endStopFirstDepartures: (terminalStopId: string) => ReadonlyMap<number, readonly number[]> | undefined;
  /** CIV-4465: the parts of the day this route reads by first-stop departure (firstStopPeriods.ts); undefined for every route no agency names. */
  firstStopPeriods?: ReadonlySet<PeriodKey>;
}

/** The period a minute falls in, folded across midnight for the overnight window; null between periods. */
function periodAt(t: number): PeriodKey | null {
  for (const [key, { start, end }] of Object.entries(PERIODS) as [PeriodKey, { start: number; end: number }][]) {
    for (const m of [t, t + MINUTES_PER_DAY, t - MINUTES_PER_DAY]) if (m >= start && m < end) return key;
  }
  return null;
}

type StopTimeRow = NonNullable<GtfsData['stopTimes']>[number];

/**
 * CIV-4465: for the row's own trips (its headsign group's trip ids), each trip's time at the end stop mapped to that
 * trip's first-stop departure. Keyed per trip, not per feed: only this row's trips are read, so another route reaching
 * the stop at the same minute never lends its departure (v2 read every trip in the feed: NJT 192X, Pace 395). Every trip
 * calling at the stop counts, whether it ends there or runs on (v2 moved only trips ending there: LA Metro 2). The time
 * at the stop is read as the stop lists read it (departure time, else arrival; first visit per trip; a child stop counts
 * for its parent station), and a chained trip's end, which the headsign list leaves out, is skipped.
 */
export function rowTripFirstDepartures(args: {
  tripIds: readonly string[];
  stopId: string;
  stopTimes: readonly StopTimeRow[];
  stopTimeIdxByTrip: ReadonlyMap<string, readonly number[]>;
  parentOf: (stopId: string) => string | undefined;
  firstDepartureByTripId: ReadonlyMap<string, number>;
  chainedTripEnds: ReadonlyMap<string, boolean>;
}): Map<number, number[]> {
  const { tripIds, stopId, stopTimes, stopTimeIdxByTrip, parentOf, firstDepartureByTripId, chainedTripEnds } = args;
  const out = new Map<number, number[]>();
  for (const tid of tripIds) {
    const first = firstDepartureByTripId.get(tid);
    const idx = stopTimeIdxByTrip.get(tid);
    if (first === undefined || !idx) continue;
    for (const i of idx) {
      const st = stopTimes[i];
      if (st.stop_id !== stopId && parentOf(st.stop_id) !== stopId) continue;
      if (chainedTripEnds.get(`${st.trip_id}|${st.stop_id}|${st.stop_sequence}`) !== true) {
        const at = t2m(st.departure_time || st.arrival_time);
        if (at !== null) {
          const list = out.get(at);
          if (list) list.push(first); else out.set(at, [first]);
        }
      }
      break;
    }
  }
  for (const list of out.values()) list.sort((a, b) => a - b);
  return out;
}

/**
 * CIV-4465: an end stop's list with each trip at its own first-stop departure, so every trip counts in the period it
 * left in, and the periods that touches (v4): each trip that arrives in another period than it left in touches both. Only
 * those periods read the moved list (withPeriods); every other period reads the end-stop list as it is. Null, and the
 * list read as it is everywhere, when no trip crosses a period, or when any time in the list has no trip of the row's own
 * behind it (a stop-wide list, a frequency-generated departure): the list then moves whole or not at all, never mixing
 * two clocks.
 */
export function endStopDepartureList(firstDepartures: ReadonlyMap<number, readonly number[]> | undefined, times: readonly number[]): { list: number[]; touched: Set<PeriodKey> } | null {
  if (!firstDepartures || times.length === 0) return null;
  const used = new Map<number, number>();
  const touched = new Set<PeriodKey>();
  const out: number[] = [];
  for (const t of times) {
    const deps = firstDepartures.get(t);
    const i = used.get(t) ?? 0;
    if (!deps || i >= deps.length) return null;
    used.set(t, i + 1);
    const d = deps[i];
    const left = periodAt(d), arrived = periodAt(t);
    if (left !== arrived) for (const pk of [left, arrived]) if (pk) touched.add(pk);
    out.push(d);
  }
  return touched.size ? { list: out.sort((x, y) => x - y), touched } : null;
}

/**
 * CIV-4465 (v4): a per-period reading with the periods the moved list touches read from it, every other period as the
 * end-stop list reads it. With nothing moved, the end-stop reading itself (the same object, so the row is unchanged).
 */
export function withPeriods<T extends Partial<Record<PeriodKey, unknown>>>(asIs: T, moved: T | undefined, touched: ReadonlySet<PeriodKey> | undefined): T {
  if (!moved || !touched?.size) return asIs;
  const out = { ...asIs } as Record<string, unknown>;
  for (const pk of touched) {
    if (pk in moved) out[pk] = moved[pk]; else delete out[pk];
  }
  return out as T;
}

/**
 * Sets the row's period, hour and edge values from its terminal stop (Step 5). Reads the row's stop values
 * through `ctx` and writes them onto `ctx.feature.properties`, `withheldOvernightFeatures` and `rowOwnLists`.
 */
/**
 * CIV-5487 (#1701): each row's end-stop list as its hour counts and span read it (next morning included), kept beside the
 * row so the lone-row trip count (addOffEndTripsToDayCounts) can add the trips that list misses to the hours and span too.
 */
export const rowEndStopTimes = new WeakMap<GeoJsonFeature, readonly number[]>();

export function applyRowPeriodValues(ctx: RowPeriodContext): void {
  const {
    feature,
    shortName,
    dirId,
    day,
    onShape,
    featureHeadsign,
    featureMetricHeadsign,
    stopDepsByHeadsignGroup,
    shapeMap,
    metricStopMap,
    stopMetricMap,
    terminalReadsSibling,
    terminalReadTimes,
    pooledHeadlineTimes,
    selectTerminalDepartureTimes,
    floorStopsOf,
    servedByFewerTrips,
    nextMorningAt,
    mergedDepartureSpan,
    allStopHw,
    allStopPeriodHw,
    ownStopPeriodHw,
    sparseOvernightStopHw,
    allStopPeriodCoverageHw,
    allStopPeriodMaxGaps,
    allStopPeriodSustained,
    allStopHourHw,
    ownFallbackPeriodHw,
    thinPoolFallbackPeriodHw,
    sparseOvernightBranchHw,
    withheldOvernightFeatures,
    rowOwnLists,
    endStopFirstDepartures,
    firstStopPeriods,
  } = ctx;
    // Step 5: set headwayByPeriod from the terminal stop only.
    // "to Niagara Falls GO every 30 min AM Peak" means trains arrive at Niagara Falls every
    // 30 min — not at a station 75 km away. Using the full-shape median inflates the period
    // headway by borrowing from other headsigns that share the trunk but don't go to the
    // terminal. The terminal stop (highest t in onShape) is the authoritative source.
    //
    // minStopHeadwayByPeriod uses all on-shape stops so the filter correctly shows the route
    // when ANY part of it meets the active threshold (pairs with AI-97 shape clipping).
    // #865: the period values read the last pooled stop where the drawn terminal alone does not
    // pool and a sibling pattern ends at another terminal nearby (terminalReadsSibling).
    const terminalStopId = terminalReadsSibling().reads ? terminalReadsSibling().lastPooled ?? onShape[onShape.length - 1]?.stopId : onShape[onShape.length - 1]?.stopId;
    const terminalPeriodHw = terminalStopId ? allStopPeriodHw[terminalStopId] : undefined;
    const featHeadsign = featureMetricHeadsign(feature);
    const hsStopMap = featHeadsign
      ? stopDepsByHeadsignGroup.get(`${shortName}::${dirId}::${day}::${featHeadsign}`)
      : undefined;
    const headsignTerminalTimes = terminalStopId ? hsStopMap?.get(terminalStopId) : undefined;
    // Terminal-stop raw times are authoritative for the displayed period headway below, but
    // Night Service is a route-level departure test. The route endpoints are used so the window
    // edges are measured from dispatches, not arrivals that are shifted by the route's travel
    // time. Read directly from stop_times rather than result.times because feeds such as TTC
    // Line 1 can lose post-midnight departures during phase 1/2 analysis.
    const terminalRawTimes = (headsignTerminalTimes && headsignTerminalTimes.length > 0)
      ? headsignTerminalTimes
      : terminalReadTimes(terminalStopId);
    // Frequent Network (#294 follow-on): entirely within normal (non-extended-hour) GTFS notation,
    // so unlike Night Service this needs no service_id union across the midnight boundary --
    // terminalRawTimes alone is the right input. Weekday only, per Atlas-Editorial research/frequent-service-research-2026-09/CRITERIA.md.
    feature.properties.researchFrequentService = terminalRawTimes
      ? computeResearchFrequentService(terminalRawTimes)
      : { daytime15: false, daytime30: false, extended15: false, extended30: false };
    // #690: the period values read the same destination pool as the headline when it qualifies.
    const periodPoolTimes = pooledHeadlineTimes(terminalStopId);
    const periodsFromPool = periodPoolTimes != null;
    const scopedTerminalList = periodPoolTimes ?? selectTerminalDepartureTimes(
      terminalStopId ? shapeMap?.get(terminalStopId) : undefined,
      headsignTerminalTimes,
    );
    // The row has a terminal list only when it holds a departure: one definition for the period
    // values, the hour values, their gaps and the departure counts, so an empty list never reads
    // as "a list" to one of them and "no list" to another (CIV-1109 review note).
    const terminalScopedTimes = scopedTerminalList && scopedTerminalList.length > 0 ? scopedTerminalList : undefined;
    // CIV-4465: only for a route an agency names in firstStopPeriods (QM20), the parts of the day it names read the row's
    // own end-stop list with each of its trips at that trip's first-stop departure (endStopDepartureList); every other
    // part of the day, and every other route, reads the end-stop list as it is. The stop's shared values (allStop*) and
    // the hour values are left as they are.
    const endDeps = terminalStopId && firstStopPeriods ? endStopFirstDepartures(terminalStopId) : undefined;
    const named = (m: ReturnType<typeof endStopDepartureList>) => (m && firstStopPeriods ? { list: m.list, touched: new Set(firstStopPeriods) } : null);
    const moved = terminalScopedTimes ? named(endStopDepartureList(endDeps, terminalScopedTimes)) : null;
    const scopedFor = (pk: PeriodKey) => (moved?.touched.has(pk) ? moved.list : terminalScopedTimes);
    const read = <T extends Partial<Record<PeriodKey, unknown>>>(fn: (times: number[]) => T, times: number[]) =>
      withPeriods(fn(times), moved ? fn(moved.list) : undefined, moved?.touched);
    const headsignTerminalPeriodHw = terminalScopedTimes ? read(computePeriodHeadways, terminalScopedTimes) : undefined;
    const headsignTerminalMaxGaps = terminalScopedTimes ? read(computePeriodMaxGaps, terminalScopedTimes) : undefined;
    const headsignTerminalPeriodSustained = terminalScopedTimes ? read(computePeriodSustained, terminalScopedTimes) : undefined;
    const terminalPeriodSustained = terminalStopId ? allStopPeriodSustained[terminalStopId] : undefined;
    const terminalPeriodMaxGaps = terminalStopId ? allStopPeriodMaxGaps[terminalStopId] : undefined;
    const terminalPeriodIsBranchScoped = !!headsignTerminalPeriodHw;
    // Select the time array before looking up a period: a scoped null is real no-service,
    // not permission to borrow departures from another branch at the same stop.
    const coverageTimes = terminalScopedTimes ?? terminalReadTimes(terminalStopId) ?? [];
    const coverageMoved = named(endStopDepartureList(endDeps, coverageTimes));
    const terminalCoverage = withPeriods(
      computePeriodCoverageHeadways(coverageTimes),
      coverageMoved ? computePeriodCoverageHeadways(coverageMoved.list) : undefined,
      coverageMoved?.touched,
    );
    const branchCoverage = feature.properties.periodCoverageHeadway as HeadwayByPeriod;
    // CIV-1959 follow-up (ATLAS_BRANCH_READINGS=1): the row's own late start or early end, read like a stretch's (periodEdge: CIV-1241,
    // CIV-1411, #934) on the same list its coverage wait reads, so a row that starts or stops inside a period can say when.
    const rowEdgeTimes = terminalScopedTimes ?? terminalReadTimes(terminalStopId) ?? [];
    const rowEdges: Partial<Record<PeriodKey, ReturnType<typeof periodEdge>>> = {};
    const rowGaps: Partial<Record<PeriodKey, ReturnType<typeof periodLongGaps>>> = {};
    const periodCoverage: HeadwayByPeriod = {};
    const periodMedians: HeadwayByPeriod = {};
    const periodMaxGaps: HeadwayByPeriodMaxGap = {};
    const periodSustained: HeadwayByPeriodSustained = {};
    const periodMins: Partial<Record<PeriodKey, number>> = {};
    const branchPeriodHw = feature.properties.headwayByPeriod as HeadwayByPeriod | undefined;
    const branchPeriodMaxGaps = feature.properties.maxGapByPeriod as HeadwayByPeriodMaxGap | undefined;
    const branchPeriodSustained = feature.properties.headwayByPeriodSustained as HeadwayByPeriodSustained | undefined;
    // #897: the overnight value decidePeriod withheld; the headsign trunk minimum below still
    // compares against it, so only the period value itself changes.
    let sparseOvernightDecided: number | null = null;
    const noOwnService: PeriodKey[] = [];
    // #2103 (CIV-3800 B): the row's own arrivals at its reading stop, counted on its headsign-scoped list only; a row whose
    // list is the stop's all-headsign list (a loop with no direction or headsign in the feed, Yakima 2) has none of its own.
    const rowOwnArrivals: Partial<Record<PeriodKey, number>> = {};
    const rowHasOwnList = terminalScopedTimes != null;
    for (const pk of Object.keys(PERIODS) as PeriodKey[]) {
      // #897: a sparse overnight window's withheld value still picks the source (decidePeriod).
      const hsSparseH = pk === 'overnight' && headsignTerminalPeriodHw ? sparseOvernightHeadway(scopedFor('overnight') ?? []) : null;
      const stopSparseH = pk === 'overnight' && terminalStopId ? sparseOvernightStopHw[terminalStopId] ?? null : null;
      const hsH = headsignTerminalPeriodHw?.[pk] ?? hsSparseH;
      const termH = hsH ?? terminalPeriodHw?.[pk] ?? stopSparseH ?? null;
      const termSparse = termH != null && (hsH == null ? terminalPeriodHw?.[pk] == null : hsSparseH != null);
      const branchSparseH = pk === 'overnight' ? sparseOvernightBranchHw.get(feature) ?? null : null;
      // #771: the drawn stops some pooled variants skip, read where #690 pools them (see
      // worstDrawnStopHw in Step 4): the one with the worst value this period, with its own
      // companions. A stop with no value this period is left out, as the headline leaves out a
      // stop with no all-day reading (cambus 41 weekday Loop: midday every 20 at 18 departures
      // read no midday at all for one such stop). Null when the periods do not come from the pool.
      let worstDrawnStop: PeriodValue | null = null;
      if (periodsFromPool) {
        const periodReadable = (id: string) => !(ownFallbackPeriodHw.get(id)?.has(pk) && !thinPoolFallbackPeriodHw.get(id)?.get(pk))
          && (allStopPeriodHw[id]?.[pk] != null || thinPoolFallbackPeriodHw.get(id)?.get(pk) != null);
        for (const stopId of floorStopsOf(servedByFewerTrips(periodPoolTimes), periodReadable, pk === 'overnight')) {
          const thin = thinPoolFallbackPeriodHw.get(stopId)?.get(pk);
          if (ownFallbackPeriodHw.get(stopId)?.has(pk) && !thin) continue;
          const stopH = allStopPeriodHw[stopId]?.[pk] ?? (pk === 'overnight' ? sparseOvernightStopHw[stopId] : undefined);
          const candidate: PeriodValue | null = thin ?? (stopH == null ? null : {
            ...(allStopPeriodHw[stopId]?.[pk] == null ? { sparse: true } : {}),
            headway: stopH,
            coverage: allStopPeriodCoverageHw[stopId]?.[pk] ?? null,
            maxGap: allStopPeriodMaxGaps[stopId]?.[pk] ?? null,
            sustained: allStopPeriodSustained[stopId]?.[pk],
          });
          if (candidate?.headway == null) continue;
          if (worstDrawnStop == null || candidate.headway > (worstDrawnStop.headway ?? -Infinity)) worstDrawnStop = candidate;
        }
      }
      // Step 5 (routeGrading.ts): the period's value and its companions.
      const period = decidePeriod({
        termH,
        branchH: branchPeriodHw?.[pk] ?? branchSparseH,
        terminalIsBranchScoped: terminalPeriodIsBranchScoped,
        worstDrawnStop,
        terminalCoverage: terminalCoverage[pk] ?? null,
        branchCoverage: branchCoverage[pk] ?? null,
        hasScopedTimes: terminalScopedTimes != null,
        termMaxGap: headsignTerminalMaxGaps?.[pk] ?? terminalPeriodMaxGaps?.[pk] ?? null,
        branchMaxGap: branchPeriodMaxGaps?.[pk] ?? null,
        termSustained: headsignTerminalPeriodSustained?.[pk] ?? terminalPeriodSustained?.[pk],
        branchSustained: branchPeriodSustained?.[pk],
        termSparse,
        branchSparse: branchSparseH != null,
      });
      // CIV-1069: a headsign with its own terminal list but under three of its own departures in the period
      // shows a value read from other headsigns' trips at the stop (CTA 77 Belmont & Octavia: "every 10" at
      // AM peak with no trip of its own). The value stays (the route filter reads it: a short variant's far
      // end may really be served that rarely); the card row reads Irregular for these periods.
      if (headsignTerminalPeriodHw && period.headway != null && hsSparseH == null) {
        const { start, end } = PERIODS[pk];
        const own = departuresInWindow(scopedFor(pk) ?? [], start, end, true).length;
        if (own < 3) noOwnService.push(pk);
      }
      if (rowHasOwnList) {
        const { start, end } = PERIODS[pk];
        const own = departuresInWindow(scopedFor(pk)!, start, end, true).length;
        if (own > 0) rowOwnArrivals[pk] = own;
      }
      if (period.withheld != null) sparseOvernightDecided = period.withheld;
      if (pk === 'overnight' && period.withheld != null && period.headway == null) withheldOvernightFeatures.add(feature);
      periodMedians[pk] = period.headway;
      periodCoverage[pk] = period.coverage;
      if (branchReadingsFromEnv() && pk !== 'overnight' && period.headway != null && period.coverage != null) {
        // The filter's own value for the row (stretchFilterValue): a steady period within PERIOD_COVERAGE_MAX_HEADWAY reads its spacing, never its wait,
        // so it has no edge; any other period reads its full-window wait, and an edge that sets it is worded.
        // #1715: the steadiness the card reads, after D8's midpoint test (headwayByPeriodSustainedMid, applied to the flag below):
        // a period D8 calls unsteady reads its wait on the card, so its edge is read here (TTC 510 weekday evening to Queens Quay:
        // "every 10 min until 10:03 PM", not a bare 57).
        const steady = period.sustained === true && (feature.properties.headwayByPeriodSustainedMid as HeadwayByPeriodSustained | undefined)?.[pk] !== false;
        const edgeValue = filterValueWithCap({ headway: period.headway, coverage: period.coverage, sustained: steady }, period.coverage) as number;
        const edge = periodEdge(rowEdgeTimes, PERIODS[pk].start, PERIODS[pk].end, edgeValue);
        if (edge) rowEdges[pk] = edge;
        else {
          // D6 (settled): steady service with one gap in it reads "every N min, with one M min gap", the row's own wait being that gap.
          // CIV-5029: up to two long waits, both named ("with gaps of 48 and 58 min"); three or more name none.
          const gap = periodLongGaps(rowEdgeTimes, PERIODS[pk].start, PERIODS[pk].end);
          if (gap && Math.ceil(gap.gap) === edgeValue) rowGaps[pk] = gap;
          else {
            const words = wordsOnlyEdge(rowEdgeTimes, PERIODS[pk].start, PERIODS[pk].end, edgeValue);
            if (words) rowEdges[pk] = words;
          }
        }
      }
      periodMaxGaps[pk] = period.maxGap;
      if (period.headway != null || period.withheld != null) periodSustained[pk] = period.sustained;
      const allVals = onShape
        .map(({ stopId }) => ownStopPeriodHw[stopId]?.[pk])
        .filter((v): v is number => v != null);
      if (allVals.length > 0) periodMins[pk] = Math.min(...allVals);
    }
    feature.properties.headwayByPeriod = periodMedians;
    if (Object.keys(rowEdges).length > 0) {
      feature.properties.rowPeriodEdge = rowEdges;
      // CIV-5194 (#1605): the stop the edge is read at, so an answer can name where "from 6:56 AM" is (Kingston 2 AM peak).
      if (terminalStopId) feature.properties.rowPeriodEdgeStop = terminalStopId;
    }
    if (Object.keys(rowGaps).length > 0) feature.properties.rowPeriodGap = rowGaps;
    // CIV-4731: the row's gap spread on the list its edges and coverage wait read, for the card's range in place of Irregular.
    const gapSpread = computePeriodGapSpread(rowEdgeTimes);
    if (Object.keys(gapSpread).length > 0) feature.properties.periodGapSpread = gapSpread;
    // CIV-4831: the row's three longest gaps per period, clipped as its longest gap reads them, so the card names up to two
    // long waits and none with three or more. The card uses them only where their longest is the gap it would name.
    const topGaps = computePeriodTopGaps(rowEdgeTimes, true);
    if (Object.keys(topGaps).length > 0) feature.properties.periodTopGaps = topGaps;
    feature.properties.periodCoverageHeadway = periodCoverage;
    feature.properties.maxGapByPeriod = periodMaxGaps;
    feature.properties.headwayByPeriodSustained = periodSustained;
    feature.properties.minStopHeadwayByPeriod = periodMins;
    if (noOwnService.length > 0) feature.properties.noOwnServiceByPeriod = noOwnService;
    if (Object.keys(rowOwnArrivals).length > 0 && terminalScopedTimes) {
      feature.properties.rowOwnArrivalsByPeriod = rowOwnArrivals;
      rowOwnLists.set(feature, `${feature.properties.routeId}|${day}|${terminalScopedTimes.join(',')}`);
    }


    // Headsign-scoped trunk minimums for route-card range display. minStopHeadwayByPeriod
    // stays route-wide (combined deps) so map filters still show routes when any section qualifies.
    if (hsStopMap) {
      const hsPeriodHw: Record<string, Partial<Record<PeriodKey, number>>> = {};
      for (const [stopId, times] of hsStopMap) {
        times.sort((a, b) => a - b);
        const byPeriod: Partial<Record<PeriodKey, number>> = {};
        for (const pk of Object.keys(PERIODS) as PeriodKey[]) {
          const ph = periodHeadwayInWindow(times, pk, false);
          if (ph != null) byPeriod[pk] = ph;
        }
        if (Object.keys(byPeriod).length > 0) hsPeriodHw[stopId] = byPeriod;
      }
      const headsignPeriodMins: Partial<Record<PeriodKey, number>> = {};
      for (const pk of Object.keys(PERIODS) as PeriodKey[]) {
        const vals = onShape
          .map(({ stopId }) => hsPeriodHw[stopId]?.[pk])
          .filter((v): v is number => v != null);
        const minHw = headsignOverlapMinHeadway(vals, periodMedians[pk] ?? (pk === 'overnight' ? sparseOvernightDecided : null));
        if (minHw != null) headsignPeriodMins[pk] = minHw;
      }
      if (Object.keys(headsignPeriodMins).length > 0) {
        feature.properties.headsignMinStopHeadwayByPeriod = headsignPeriodMins;
      }
    }

    // Hourly headways from terminal stop for the sparkline.
    const terminalHourHw = terminalStopId ? allStopHourHw[terminalStopId] : undefined;
    // The hourly series is floored like the period values (#771): an hour read from the
    // destination pool is never better than the worst drawn stop some pooled trips skip, so the
    // card's chart and its rows rate the same line. An hourly stop has no hour value (the hour
    // window needs three departures), so its period value stands in (TriMet 35's deviation
    // stops: every 60 under a trunk every 30).
    const hourFloorStops = periodsFromPool ? floorStopsOf(servedByFewerTrips(periodPoolTimes), id => allStopHw[id] != null) : [];
    const overnightHourFloorStops = periodsFromPool ? floorStopsOf(servedByFewerTrips(periodPoolTimes), () => true, true) : [];
    const hourFloor = (h: number): { headway: number; stopId: string; standIn: boolean } | null => {
      const pk = periodKeyForHour(h);
      let floor: { headway: number; stopId: string; standIn: boolean } | null = null;
      for (const stopId of pk === 'overnight' ? overnightHourFloorStops : hourFloorStops) {
        // A stop the period floor skips this period (its pooled reading published nothing and
        // the own pattern's value stood in) is skipped here too, hour value or stand-in, so the
        // chart never shows a floor the row beside it does not.
        if (pk != null && ownFallbackPeriodHw.get(stopId)?.has(pk)) continue;
        let v = allStopHourHw[stopId]?.[h] ?? null;
        let standIn = false;
        if (v == null && pk != null) {
          // The period value stands in only where the stop really has a departure this hour.
          const own = stopMetricMap.get(stopId) ?? [];
          // #897: a withheld sparse overnight value still stands in, so the hour chart keeps its floor.
          if (own.some(t => t >= h * 60 && t < h * 60 + 60)) { v = allStopPeriodHw[stopId]?.[pk] ?? (pk === 'overnight' ? sparseOvernightStopHw[stopId] ?? null : null); standIn = v != null; }
        }
        if (v != null && (floor == null || v > floor.headway)) floor = { headway: v, stopId, standIn };
      }
      return floor;
    };
    // The hours the floor raised, with the floor stop's longest gap in that hour, so
    // maxGapByHour follows the value; under a stand-in the clock hour alone can read a gap
    // shorter than the period value it stands in for, so the gap is the larger of the two.
    const flooredHourGap: Record<number, number | null> = {};
    const terminalHours = terminalScopedTimes ? computeHourFigures(terminalScopedTimes, SPARKLINE_HOURS) : null;
    const headsignTerminalHourHw = terminalScopedTimes
      ? Object.fromEntries(
          SPARKLINE_HOURS.map(h => {
            const v = terminalHours![h] ?? null;
            const floor = hourFloor(h);
            if (v != null && floor != null && floor.headway > v) {
              const pk = periodKeyForHour(h);
              const hourGap = computeHourMaxGaps(stopMetricMap.get(floor.stopId) ?? [], [h])[h] ?? null;
              const periodGap = pk ? allStopPeriodMaxGaps[floor.stopId]?.[pk] ?? null : null;
              flooredHourGap[h] = floor.standIn
                ? (hourGap == null ? periodGap : periodGap == null ? hourGap : Math.max(hourGap, periodGap))
                : (hourGap ?? periodGap);
              return [h, floor.headway];
            }
            return [h, v];
          }),
        ) as HeadwayByHour
      : undefined;
    const terminalHourGaps = terminalStopId
      ? computeHourMaxGaps(terminalReadTimes(terminalStopId) ?? [], SPARKLINE_HOURS)
      : undefined;
    const headsignTerminalHourGaps = terminalScopedTimes
      ? computeHourMaxGaps(terminalScopedTimes, SPARKLINE_HOURS)
      : undefined;
    // CIV-1010: departures per hour from the same list as the hour's gap, so the two always agree on the source.
    // CIV-1611: the list the terminal counts read, so the span's ends come from the same departures as the counts.
    const terminalDepartureList = terminalScopedTimes ?? (terminalStopId ? terminalReadTimes(terminalStopId) ?? [] : undefined);
    // CIV-3934 (#2147): the counts and the span run on into the next morning's night trips (withNextMorning); the day
    // total (departuresInDay) stays the day's own list.
    const terminalNight = terminalDepartureList
      ? hourReadingWithNextMorning(terminalDepartureList, terminalStopId ? nextMorningAt(shortName, dirId, day, terminalStopId, terminalDepartureList, featureHeadsign) : [])
      : undefined;
    const terminalHourDepartures = terminalNight?.byHour;
    const terminalHourIsBranchScoped = !!headsignTerminalHourHw;
    const branchHourHw = feature.properties.headwayByHour as HeadwayByHour | undefined;
    if (branchHourHw) {
      const mergedHourHw: HeadwayByHour = {};
      const branchHourGaps = feature.properties.maxGapByHour as Record<number, number | null> | undefined;
      const mergedHourGaps: Record<number, number | null> = {};
      const branchHourDepartures = feature.properties.departuresByHour as Record<number, number> | undefined;
      const mergedHourDepartures: Record<number, number> = {};
      const hourFromTerminal: Record<number, boolean> = {};
      // CIV-1109 (#1214): an hour with no departure on the row's terminal list (the list the
      // departure counts above read) shows no value. The fallbacks, the stop's all-headsign list
      // and then the row's own list, only ever borrowed other service into it: Madison 80 via
      // Eagle Heights read the plain Memorial Union trips, every 4-5, at 2-4 PM.
      const terminalHourList = terminalScopedTimes?.length ? terminalScopedTimes : (terminalStopId ? metricStopMap.get(terminalStopId) : undefined);
      for (const h of SPARKLINE_HOURS) {
        const terminalEmpty = terminalHourList != null && terminalHourList.length > 0 && !hasDepartureInClockHour(terminalHourList, h * 60);
        const termH = terminalEmpty ? null : (headsignTerminalHourHw?.[h] ?? terminalHourHw?.[h] ?? null);
        const bH = branchHourHw[h] ?? null;
        const resolvedH = terminalEmpty ? null : resolveTerminalPeriodHeadway(termH, bH, terminalHourIsBranchScoped);
        mergedHourHw[h] = resolvedH;
        mergedHourGaps[h] = resolvedH === termH
          ? (h in flooredHourGap ? flooredHourGap[h] : (headsignTerminalHourGaps?.[h] ?? terminalHourGaps?.[h] ?? null))
          : (branchHourGaps?.[h] ?? null);
        const departures = resolvedH === termH ? terminalHourDepartures?.[h] : branchHourDepartures?.[h];
        if (departures) { mergedHourDepartures[h] = departures; hourFromTerminal[h] = resolvedH === termH; }
      }
      feature.properties.headwayByHour = mergedHourHw;
      feature.properties.maxGapByHour = mergedHourGaps;
      if (terminalHourDepartures && terminalDepartureList?.length) {
        // #1770 (CIV-2227 option 1): the counts and the span read one list for the whole day, the row's end-stop list.
        // Picking each hour from whichever list set its headway counted a trip near the hour line twice (Kingston 10: 34
        // trips each way against the feed's 33): the end-stop list and the row's own list read it about 30 min apart.
        feature.properties.departuresByHour = terminalHourDepartures;
        feature.properties.departuresInDay = countDayDepartures(terminalDepartureList);
        feature.properties.departureSpan = terminalNight!.span;
        rowEndStopTimes.set(feature, terminalNight!.times);
      } else {
        // #1873: the merged hours, plus the row's own trips outside them (a night trip written before 5 AM).
        const hourTotal = (byHour: Record<number, number> | undefined) => totalDepartures(Object.values(byHour ?? {}));
        const ownOutside = typeof feature.properties.departuresInDay === 'number' ? feature.properties.departuresInDay - hourTotal(branchHourDepartures) : 0;
        feature.properties.departuresInDay = hourTotal(mergedHourDepartures) + Math.max(0, ownOutside);
        feature.properties.departuresByHour = mergedHourDepartures;
        feature.properties.departureSpan = mergedDepartureSpan(mergedHourDepartures, hourFromTerminal, terminalDepartureList, feature.properties.departureSpan as DepartureSpan | undefined);
      }
    } else if (terminalHourHw) {
      feature.properties.headwayByHour = terminalHourHw;
      feature.properties.maxGapByHour = headsignTerminalHourGaps ?? terminalHourGaps;
      if (terminalHourDepartures) {
        feature.properties.departuresByHour = terminalHourDepartures;
        feature.properties.departuresInDay = terminalDepartureList ? countDayDepartures(terminalDepartureList) : undefined;
        feature.properties.departureSpan = terminalNight?.span;
        if (terminalNight) rowEndStopTimes.set(feature, terminalNight.times);
      }
    }
}
