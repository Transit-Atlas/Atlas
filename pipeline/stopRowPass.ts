/**
 * CIV-5726: one route row's stop values and row figures (processStopRow), moved out of processGtfsBuffer unchanged. It
 * read some sixty of processGtfsBuffer's locals by closure; they now arrive as one StopRowContext, built once before the
 * row pass, and the body reads each as ctx.<name>.
 */
import { stopReading } from './drawnStops.js';
import { TIER_MAXES } from '../shared/rules/frequency.js';
import { chooseStopMap } from './stopMapChoice.js';
import { type DayType, type GtfsData, type GtfsRoute } from '../types/gtfs.js';
import { headwayToTierOn, nightServiceDepartureTimes, TIER_RANK } from './headway-utils.js';
import { projectStopsOntoShape } from './geometry.js';
import type { GeoJsonFeature } from './geojson-types.js';
import type { EndingArrivals } from './endingArrivals.js';
import { READ_ONLY_POOL_STOP_FIELDS, readsPoolReadOnly } from './sharedStretch.js';
import { runsAcrossNightMidpoint } from './stretchNight.js';
import { buildPooledStopMap } from './stopPools.js';
import { nightOnlyLine as isNightOnlyLine, publishStopData as publishStopDataFor, stopListHw as stopListHwFor } from './stopDataPublish.js';
import { NIGHT_GRADES } from '../shared/nightService.js';
import { hasNightServiceAtShapeEndpoints, mergedDepartureSpan, runsNightOnly, scopedTerminalHeadline, selectTerminalDepartureTimes } from './terminalReadings.js';
import { firstStopPeriodsFor } from './firstStopPeriods.js';
import { applyRowPeriodValues, rowTripFirstDepartures } from './rowPeriodValues.js';
import type { DayName } from '../shared/rules/days.js';
import type { AbsorbedPatterns, HeadlineStretch } from './featureDedupe.js';
import type { ProcessOptions } from './processTypes.js';
import type { StopSharers } from './stopPools.js';
import type { NextMorning, NightHandover } from './tripSets.js';
import { makeAbsorbedStopValues } from './absorbedStopValues.js';
import type { createSameSignDepartures } from './unevenStops.js';
import { computeRowStopValues } from './rowStopValues.js';
import { applyRowHeadline, makeRowLineReaders } from './rowHeadline.js';

/** #728: the destination pool at a line's terminal must have this many unique departures (and more than the drawn shape) before its every-gap grade can lift the line's tier. */
export const MIN_POOLED_TIER_DEPARTURES = 8;
/** #865: a sibling pattern's terminal this close to the drawn terminal is the same destination for the line's period values. */
export const SIBLING_TERMINAL_MAX_METERS = 250;
/** CIV-3680: a drawn pattern needs at least this many stops (a terminal and a pooled stop before it) to read a sibling's terminal. */
export const SIBLING_TERMINAL_MIN_STOPS = 3;

/** Everything processStopRow reads from processGtfsBuffer: the feed, its indexes and pools, and the row pass's side tables. */
export interface StopRowContext {
  MAX_STOP_DEV2: number;
  absorbedShapesOf: Map<GeoJsonFeature, AbsorbedPatterns>;
  boardableStopsByShape: Map<string, Set<string>>;
  branchIndex: () => { stopTimeIdxByTrip: Map<string, number[]>; tripsByHsKey: Map<string, string[]>; weekdayTripsByHsKey: Map<string, [string, string][]>; };
  branchPoolTimesAt: (hsKey: string, shapeStopIds: readonly string[], stopId: string, fullOuterThird?: boolean, weekday?: { name: DayName; tripIds: Set<string>; } | undefined, skippable?: ReadonlySet<string> | undefined) => number[];
  branchPoolTrips: (hsKey: string, shapeStopIds: readonly string[], fullOuterThird?: boolean, weekday?: { name: DayName; tripIds: Set<string>; } | undefined, skippable?: ReadonlySet<string> | undefined) => Map<string, Map<string, number>>;
  branchTerminalTimes: (hsKey: string, shapeStopIds: readonly string[], terminalId: string, fullOuterThird?: boolean, skippable?: ReadonlySet<string> | undefined) => number[];
  chainedTripEnds: Map<string, boolean>;
  childToParent: Map<string, string>;
  departuresOf: WeakMap<Map<string, number[]>, Map<string, number[]>>;
  directionMiddayWait: (key: string) => number | null;
  drawnHeadsigns: (poolKey: string) => ReadonlySet<string>;
  drawnMembers: (poolKey: string) => ReadonlySet<string>;
  featureBranchTripCount: Map<GeoJsonFeature, number>;
  featureMetricHeadsign: (feature: GeoJsonFeature) => string | null;
  featureShapeId: Map<GeoJsonFeature, string>;
  featuresUnderHeadsign: (key: string) => number;
  firstDepartureByTripId: Map<string, number>;
  gtfs: GtfsData;
  headlineStretchEndOf: Map<GeoJsonFeature, HeadlineStretch>;
  headsignTripStarts: (key: string) => number[] | undefined;
  leavesFromOf: WeakMap<Map<string, number[]>, Set<string>>;
  /** CIV-7591: when trips end at a stop, by departure twin (endingArrivals.ts). */
  endingsOf: WeakMap<Map<string, number[]>, EndingArrivals>;
  loneByRow: Map<GeoJsonFeature, Record<string, number[]>>;
  loneOfDestination: (feature: GeoJsonFeature) => Record<string, number[]> | undefined;
  maplessStopSequence: Map<GeoJsonFeature, string[]>;
  middayMembers: (poolKey: string) => ReadonlySet<string>;
  nextDaysAt: (route: string, dirId: string | number, day: string, stopId: string) => NextMorning[];
  nextMorningAt: (route: string, dirId: string | number, day: string, stopId: string, own: readonly number[], headsign?: string | null | undefined) => readonly number[];
  nightHandoverAt: (day: string, stopId: string, route: string) => NightHandover | undefined;
  options: ProcessOptions | undefined;
  otherWeekdayPools: (hsKey: string) => { name: DayName; tripIds: Set<string>; }[];
  ownCoverageStopsOf: Map<GeoJsonFeature, string[]>;
  partialWeekdayFeatures: Set<GeoJsonFeature>;
  railRouteIds: Set<string>;
  readOnlyDepsOf: (poolKey: string) => (key: string) => Map<string, number[]> | undefined;
  readOnlySharersFor: (poolKey: string, member: string) => StopSharers | undefined;
  readStretchOf: (stretch: HeadlineStretch | undefined, day: string) => HeadlineStretch | undefined;
  readsRushPool: (feature: GeoJsonFeature) => boolean;
  readsSharedPool: (feature: GeoJsonFeature) => boolean;
  representativeWeekday: { group: Map<string, DayName>; headsign: Map<string, DayName>; shape: Map<string, DayName>; };
  routeById: Map<string, GtfsRoute>;
  rowNightStops: Map<GeoJsonFeature, string[]>;
  rowOwnLists: Map<GeoJsonFeature, string>;
  rowRunsAtNight: Map<GeoJsonFeature, boolean>;
  /** CIV-7356: the row's own stops with departures, in travel order, and how far along its line each is. */
  rowShapeStops: Map<GeoJsonFeature, ReadonlyArray<{ stopId: string; t: number }>>;
  rushHourOnlyFeatures: Set<GeoJsonFeature>;
  rushPatternKeys: () => MapIterator<string>;
  rushSharersFor: (poolKey: string, rushMember: string) => StopSharers | undefined;
  sharedPatternKey: (routeId: string, headsign: string | null, shapeId: string | null | undefined) => string | null;
  shortTurnStopsOf: Map<GeoJsonFeature, Set<string>>;
  sparseOvernightBranchHw: Map<GeoJsonFeature, number>;
  /** CIV-7566 (unevenStops.ts). */
  sameSignDepartures: ReturnType<typeof createSameSignDepartures>;
  stopDeparturesToward: (gKey: string, headsign: string | null, stopIds: readonly string[], published: Record<string, Partial<Record<"amPeak" | "midday" | "pmPeak" | "evening" | "late" | "overnight", number>>>, onToward?: (stopId: string, departures: readonly number[]) => void) => Record<string, Partial<Record<"amPeak" | "midday" | "pmPeak" | "evening" | "late" | "overnight", number>>> | null;
  stopDepsByGroup: Map<string, Map<string, number[]>>;
  stopDepsByGroupNight: Map<string, Map<string, number[]>>;
  stopDepsByHeadsignGroup: Map<string, Map<string, number[]>>;
  stopDepsByReadOnlyMember: Map<string, Map<string, number[]>>;
  stopDepsByRushMember: Map<string, Map<string, number[]>>;
  stopDepsByShapeGroup: Map<string, Map<string, number[]>>;
  stopDepsByShapeRoute: Map<string, Map<string, number[]>>;
  stopDepsBySharedMember: Map<string, Map<string, number[]>>;
  stopPatternsByKey: Map<string, Map<string, Set<string>>>;
  stopSharersFor: (poolKey: string) => ReadonlyMap<string, StopSharers>;
  stopsById: Map<string, { lat: number; lon: number; }>;
  weekdayCounts: { group: Map<string, number[]>; headsign: Map<string, number[]>; shape: Map<string, number[]>; };
  withheldOvernightFeatures: Set<GeoJsonFeature>;
}

// CIV-3928: one row's stop values and row figures. readOnlyPool lets an irregular or span row read the per-stop pool at
// its own stops (the driver below keeps only that pass's stop values).
export function processStopRow(ctx: StopRowContext, feature: GeoJsonFeature, shortName: string, dirId: string, day: string, readOnlyPool: boolean): void {
  feature.properties.researchFrequentService = { daytime15: false, daytime30: false, extended15: false, extended30: false };
  feature.properties.nightService30 = false;
  feature.properties.nightService60 = false;
  feature.properties.nightService90 = false;
  const gKey = `${shortName}::${dirId}::${day}`;
  // No value, so no cap, without stop data for the direction or when the feed gave the route no
  // direction_id: a synthesized "direction" can be an early and late variant of a one-way loop
  // (Kingston 32: every 30 all day one way, the 04:29-06:17 and 20:15-22:15 trips the other).
  if (ctx.stopDepsByGroup.has(gKey) && !ctx.gtfs.synthesizedDirectionRouteIds?.has(feature.properties.routeId as string)) {
    feature.properties.directionMiddayWait = ctx.directionMiddayWait(gKey);
  }
  const stopMap = ctx.stopDepsByGroup.get(gKey);
  if (!stopMap || ctx.partialWeekdayFeatures.has(feature)) {
    feature.properties.nightService = false;
    return;
  }
  const featureHeadsign = ctx.featureMetricHeadsign(feature);
  const featureRoute = ctx.routeById.get(feature.properties.routeId as string);
  const { railFeature, headsignMap, featureShape, shapeMap, ownMetricStopMap } = chooseStopMap({
    feature, shortName, dirId, day, stopMap, featureHeadsign, railRouteIds: ctx.railRouteIds, stopDepsByHeadsignGroup: ctx.stopDepsByHeadsignGroup, stopDepsByShapeGroup: ctx.stopDepsByShapeGroup,
    featureShapeId: ctx.featureShapeId, representativeWeekday: ctx.representativeWeekday, weekdayCounts: ctx.weekdayCounts,
  });
  // CIV-226: remapped below (platformsAsStation) once the stop values say which platforms are drawn.
  let metricStopMap: Map<string, number[]> = ownMetricStopMap;
  // #690: the stop values below read what serves each stop, not only the drawn pattern. At
  // every stop where another pattern of this route direction pools with the feature's own
  // (computeStopSharers: an aligned shared run, or a same-destination variant), the stop's
  // departures are the merged lists. Only when the feature reads its own pattern's map (its
  // shape, or its headsign for a train line): a feature that fell back to the headsign or group
  // map already pools, and would double-count. Night service, the headline and the tier keep
  // reading the own map or the branch-scoped destination pool (pooledHeadlineTimes).
  const poolKey = `${shortName}::${dirId}::${day}`;
  const ownMember = ctx.readsSharedPool(feature)
    ? ctx.sharedPatternKey(feature.properties.routeId as string, featureHeadsign, featureShape)
    : null;
  const ownIsPattern = railFeature ? (headsignMap != null && ownMetricStopMap === headsignMap) : (shapeMap != null && ownMetricStopMap === shapeMap);
  // CIV-3928: an irregular or span row whose headsign is in no shared pool reads the pool read-only at its own stops.
  const readOnlyMember = readOnlyPool && !ownMember && ownIsPattern && !ctx.partialWeekdayFeatures.has(feature) && !ctx.rushHourOnlyFeatures.has(feature) && readsPoolReadOnly(feature)
    ? ctx.sharedPatternKey(feature.properties.routeId as string, featureHeadsign, featureShape)
    : null;
  const readOnlyOwnDeps = readOnlyMember ? ctx.stopDepsByReadOnlyMember.get(`${poolKey}::${readOnlyMember}`) : undefined;
  const readOnlySharers = readOnlyMember && readOnlyOwnDeps ? ctx.readOnlySharersFor(poolKey, readOnlyMember) : undefined;
  const poolFor = (map: Map<string, number[]>) => ownMember && ownIsPattern && ctx.stopDepsBySharedMember.has(`${poolKey}::${ownMember}`)
    ? buildPooledStopMap(map, ctx.stopSharersFor(poolKey).get(ownMember), key => ctx.stopDepsBySharedMember.get(`${poolKey}::${key}`), ctx.childToParent,
      ctx.stopDepsBySharedMember.get(`${poolKey}::${ownMember}`))
    : readOnlySharers
      ? buildPooledStopMap(map, readOnlySharers, ctx.readOnlyDepsOf(poolKey), ctx.childToParent, readOnlyOwnDeps)
      : null;
  let pooled = poolFor(metricStopMap);
  let stopMetricMap: Map<string, number[]> = pooled?.map ?? metricStopMap;
  // Drop-off-only stops of the drawn shape (#879): own stop times all pickup_type 1. Only
  // when the feature reads its own shape map; a headsign or group fallback already pools.
  const dropOffOnlyStops: ReadonlySet<string> = !railFeature && featureShape && shapeMap != null && ownMetricStopMap === shapeMap
    ? new Set([...shapeMap.keys()].filter(stopId => !(ctx.boardableStopsByShape.get(`${featureShape}::${day}`)?.has(stopId))))
    : new Set();
  // CIV-209: a drawn stop's per-stop answers (boards, has a reading, grades) come from stopReading (drawnStops.ts). It reads
  // stopMetricMap live, so a stop's reading follows the list the line reads once pooling settles.
  const readStop = (stopId: string) => stopReading(stopId, { times: stopMetricMap.get(stopId), dropOffOnly: dropOffOnlyStops });
  // A drawn stop's map grade (stopTiers), one function: riders can board there (stopReading's gradeable) and its
  // departures pass the every-gap grade. The worst-stop floors read stopReading's countsInFloor (floorStop below), the
  // same boarding and burst tests. Memoised per stop list: it reads stopMetricMap and allStopHw live, which pooling
  // replaces once.
  let stopGradeMemo: { list: Map<string, number[]>; hw: Record<string, number>; grades: Map<string, string | null> } | null = null;
  const stopGrade = (stopId: string): string | null => {
    if (!stopGradeMemo || stopGradeMemo.list !== stopMetricMap || stopGradeMemo.hw !== allStopHw) stopGradeMemo = { list: stopMetricMap, hw: allStopHw, grades: new Map() };
    const memo = stopGradeMemo.grades;
    if (!memo.has(stopId)) memo.set(stopId, gradeStop(stopId));
    return memo.get(stopId)!;
  };
  function gradeStop(stopId: string): string | null {
    // A drop-off-only stop has arrivals, not departures: its value stays on the stop
    // card, but it is not graded (#879: RFTA L's terminal read the drawn shape's hourly
    // arrivals while all 37 trips of the destination end there every 30).
    if (!readStop(stopId).gradeable) return null;
    const times = stopMetricMap.get(stopId);
    if (!times || times.length === 0) return null;
    const headway = allStopHw[stopId];
    if (headway == null) return null;
    const graded = scopedTerminalHeadline(times, day as DayType, featureRoute?.route_type ?? '');
    // More service never lowers a grade: the own pattern's list is graded too and the
    // better grade stands. Own every 15 from 07:00 to 19:00 plus a sibling every 15 from
    // 20:00 to 22:00 merged to a list with a 19:00-20:00 hole and graded 60; that hole is
    // the edge of the own service, not a gap in it.
    const ownTimes = metricStopMap.get(stopId);
    const ownGraded = ownTimes && ownTimes !== times ? scopedTerminalHeadline(ownTimes, day as DayType, featureRoute?.route_type ?? '') : null;
    const best = [graded?.tier, ownGraded?.tier].filter((t): t is string => t != null)
      .sort((a, b) => (TIER_RANK[a] ?? 99) - (TIER_RANK[b] ?? 99))[0];
    // No every-gap grade (a hole breaks the sustained sample): no stop grade. The
    // headway's own tier never stands in for it, so a stop with a 100-minute hole is not
    // graded 20 on its usual wait.
    if (best == null) return null;
    // The headway cap reads the grading scale, 5 and 8 included: a 4-minute people mover
    // graded 5 at every stop was capped to the public scale's 10 and the worst-stop rule
    // took the line from 5 to 10.
    const byHeadway = headwayToTierOn(headway, TIER_MAXES);
    return (TIER_RANK[best] ?? 99) > (TIER_RANK[byHeadway] ?? 99) ? best : byHeadway;
  }

  // Night Service must be evaluated before the daytime stop-headway bail-outs below: a
  // genuinely overnight-only route has no 9am–7pm data, so allStopHw would otherwise be empty
  // and the feature would exit before ever receiving a true flag. Use the same shape/headsign-
  // scoped map selected for the feature's other metrics. Using the route-level map here can
  // pool departures from a different branch/pattern and make a route appear to cover the
  // whole 2am–6am window when this rendered pattern does not (#518).
  const isMapless = feature.geometry.type !== 'LineString';
  // Mapless: order stops by the representative trip's stop_sequence. Stops that trip does not
  // serve (other patterns pooled into the same metric map) follow in first-seen order.
  const representativeSequence = isMapless ? (ctx.maplessStopSequence.get(feature) ?? []) : [];
  const representativeStopIds = new Set(representativeSequence);
  const metricStopIdSet = new Set([...metricStopMap.keys()].filter(stopId => ctx.stopsById.has(stopId)));
  const metricStopIds = isMapless
    ? [
        ...representativeSequence.filter(stopId => metricStopIdSet.has(stopId)),
        ...[...metricStopIdSet].filter(stopId => !representativeStopIds.has(stopId)),
      ]
    : [];
  const maplessStopProjection = metricStopIds.map((stopId, index) => ({
    stopId,
    t: metricStopIds.length <= 1 ? 0 : index / (metricStopIds.length - 1),
    dev2: 0,
  }));
  const shapePts: [number, number][] = feature.geometry.type === 'LineString'
    ? feature.geometry.coordinates.map(([lon, lat]) => [lat, lon])
    : [];
  // The row's own end stops: stops with departures in its own metric map, projected onto its
  // shape. Projecting every stop the direction serves picked stops of other patterns that have
  // no times in this map, so the check failed automatically (TTC 301 westbound to Long Branch
  // ended on stop 13944, never on its own 6523).
  const nightShapeStops = isMapless
    ? maplessStopProjection
    : projectStopsOntoShape([...metricStopMap.keys()], ctx.stopsById, shapePts).filter(p => p.dev2 <= ctx.MAX_STOP_DEV2);
  const nightEndpointStopIds = [...new Set([
    nightShapeStops[0]?.stopId,
    nightShapeStops.at(-1)?.stopId,
  ].filter((id): id is string => id != null))];
  const handoverAt = (stopId: string) => ctx.nightHandoverAt(day, stopId, shortName);
  const nextAt = (stopId: string) => ctx.nextDaysAt(shortName, dirId, day, stopId);
  feature.properties.nightService30 = hasNightServiceAtShapeEndpoints(
    nightEndpointStopIds,
    metricStopMap,
    ctx.stopDepsByGroupNight.get(gKey),
    30,
    handoverAt,
    nextAt,
  );
  feature.properties.nightService60 = hasNightServiceAtShapeEndpoints(
    nightEndpointStopIds,
    metricStopMap,
    ctx.stopDepsByGroupNight.get(gKey),
    60,
    handoverAt,
    nextAt,
  );
  // CIV-1329: the 90 tier from the same call as 30 and 60, never a separate count.
  feature.properties.nightService90 = hasNightServiceAtShapeEndpoints(
    nightEndpointStopIds,
    metricStopMap,
    ctx.stopDepsByGroupNight.get(gKey),
    NIGHT_GRADES[NIGHT_GRADES.length - 1],
    handoverAt,
    nextAt,
  );
  feature.properties.nightService = feature.properties.nightService60;
  // Frequency focus step 4: whether this row itself runs at night: more than half of its own
  // stops get departures across the 2-5am window's midpoint, from any trip of the direction
  // (CTA 77's westbound owl runs on a pattern that is not drawn and turns short of the rows' end
  // stops). The route verdict comes from the stretches after the loop; only rows that run at
  // night are lit, so a row that is mostly a branch whose owl ends at 2:17 is not drawn as
  // all-night service.
  {
    const own = nightShapeStops.map(({ stopId }) => stopId);
    const atNight = own.filter(stopId => runsAcrossNightMidpoint(
      nightServiceDepartureTimes(stopMap.get(stopId) ?? [], ctx.stopDepsByGroupNight.get(gKey)?.get(stopId) ?? []),
    ));
    ctx.rowRunsAtNight.set(feature, own.length > 0 && atNight.length * 2 > own.length);
    ctx.rowNightStops.set(feature, atNight);
    ctx.rowShapeStops.set(feature, nightShapeStops);
  }

  // Step 1 to the coverage stops: the row's stop values (rowStopValues.ts, CIV-4155). The remapped stop maps go back
  // into this row's own lets, which readStop, stopGrade and the steps below read.
  const rowStopValues = computeRowStopValues({
    feature, shortName, dirId, day, gKey, poolKey, stopMap, featureHeadsign, headsignMap, featureShape, ownMetricStopMap,
    metricStopMap, pooled, stopMetricMap, poolFor, ownMember, ownIsPattern, readOnlySharers, readOnlyOwnDeps, isMapless,
    maplessStopProjection, shapePts, MAX_STOP_DEV2: ctx.MAX_STOP_DEV2, stopsById: ctx.stopsById, childToParent: ctx.childToParent, rushHourOnlyFeatures: ctx.rushHourOnlyFeatures, departuresOf: ctx.departuresOf, leavesFromOf: ctx.leavesFromOf, endingsOf: ctx.endingsOf,
    stopPatternsByKey: ctx.stopPatternsByKey, stopDepsByGroup: ctx.stopDepsByGroup, stopDepsBySharedMember: ctx.stopDepsBySharedMember, stopDepsByRushMember: ctx.stopDepsByRushMember, sharedPatternKey: ctx.sharedPatternKey, readsRushPool: ctx.readsRushPool,
    stopSharersFor: ctx.stopSharersFor, rushPatternKeys: ctx.rushPatternKeys, rushSharersFor: ctx.rushSharersFor, readOnlyDepsOf: ctx.readOnlyDepsOf, loneDepartures: ctx.loneByRow.get(feature),
  });
  ({ metricStopMap, pooled, stopMetricMap } = rowStopValues);
  const {
    allStopHw, allStopHwPlain, allStopMiddayHwPlain, allStopPeriodHw, sparseOvernightStopHw, allStopPeriodCoverageHw,
    allStopPeriodMaxGaps, allStopPeriodSustained, allStopHourHw, ownFallbackHw, ownFallbackPeriodHw, thinPoolFallbackPeriodHw,
    platformStations, departureMetricMap, pieceReading, departurePooled, departureValues, loneDepartureValues, leavingValues, ownLeavingAt, ownStopHw, ownStopPeriodHw,
    rushPeriodOverlay, siblingRushOverlay, coverageStops, computeStopValues, arrivalOnlyStops,
  } = rowStopValues;
  // The line readers, the stop-grade tier settle and the published stop grades (rowHeadline.ts, CIV-4156). The stop data
  // publish below writes the grades through the readers' setter, so terminalReadsSibling reads the same value.
  // CIV-4916: on a full line drawn over its short turn, the destination pool is scoped to the stretch both serve, so the
  // short turn's trips join it (OC Transpo 86 weekday to Antares: 38 trips at the short turn's end, not the full line's 11).
  // The stretch is read to the short turn's last stop riders can board: where its trips only drop off there (RTC 82
  // weekday to Lac-Saint-Charles: stop 2772, pickup_type 1), the departures read at that stop are the full line's alone
  // (every 117, not the stretch's 59), so it ends a stop earlier. That last stop is never graded for the tier either.
  const headlineStretch = ctx.readStretchOf(ctx.headlineStretchEndOf.get(feature), day);
  const stretchEndAt = headlineStretch ? coverageStops.findIndex(p => p.stopId === headlineStretch.end) : -1;
  const lineReaders = makeRowLineReaders({
    feature, shortName, dirId, day, poolKey, featureHeadsign, headsignMap, featureRoute, metricStopMap, ownMetricStopMap,
    stopMetricMap, pooled, platformStations, coverageStops: stretchEndAt >= 0 ? coverageStops.slice(0, stretchEndAt + 1) : coverageStops, allStopHw, allStopPeriodHw, ownFallbackHw, ownFallbackPeriodHw,
    thinPoolFallbackPeriodHw, dropOffOnlyStops, isMapless, maplessStopProjection, stopsById: ctx.stopsById, shapePts, MAX_STOP_DEV2: ctx.MAX_STOP_DEV2, readStop,
    branchTerminalTimes: ctx.branchTerminalTimes, branchPoolTrips: ctx.branchPoolTrips, getStopTimeIdxByTrip: () => ctx.branchIndex().stopTimeIdxByTrip, getTripsByHsKey: () => ctx.branchIndex().tripsByHsKey,
    buildBranchIndex: () => { ctx.branchIndex(); }, gtfs: ctx.gtfs, childToParent: ctx.childToParent, ownMember, middayMembers: ctx.middayMembers, drawnMembers: ctx.drawnMembers, drawnHeadsigns: ctx.drawnHeadsigns, stopDepsByHeadsignGroup: ctx.stopDepsByHeadsignGroup,
    MIN_POOLED_TIER_DEPARTURES, SIBLING_TERMINAL_MAX_METERS, SIBLING_TERMINAL_MIN_STOPS,
  });
  const { terminalReadTimes, pooledHeadlineTimes, drawnPatternStops, terminalReadsSibling, floorStopsOf } = lineReaders;
  // CIV-3920 (#2138): the night-only test and the published stop data live in stopDataPublish.ts (CIV-4116).
  const nightOnlyLine = isNightOnlyLine({ allStopHw, stopMap, runsNightOnly });
  const stopListHw = stopListHwFor(nightOnlyLine, allStopPeriodHw, allStopHw);
  const sameSignAt = (stopId: string, own: readonly number[]) => ctx.sameSignDepartures(gKey, feature.properties.headsign as string | null, stopId, own);
  // CIV-3943: stop values at the stops only the slot's absorbed patterns serve (absorbedStopValues.ts).
  const absorbedStopValues = makeAbsorbedStopValues({
    feature, day, shortName, isMapless, absorbedShapesOf: ctx.absorbedShapesOf, featureShapeId: ctx.featureShapeId, stopDepsByShapeRoute: ctx.stopDepsByShapeRoute, departuresOf: ctx.departuresOf, leavesFromOf: ctx.leavesFromOf, endingsOf: ctx.endingsOf, headsignMap, childToParent: ctx.childToParent,
    ownCoverageStopsOf: ctx.ownCoverageStopsOf, shortTurnStopsOf: ctx.shortTurnStopsOf, computeStopValues, sameSignAt,
  });
  const publishStopData = () => publishStopDataFor({
    feature, isMapless, maplessStopProjection, stopListHw, allStopPeriodHw, stopsById: ctx.stopsById, shapePts, MAX_STOP_DEV2: ctx.MAX_STOP_DEV2, options: ctx.options, allStopHw, nightOnlyLine,
    departureValues, loneDepartureValues, leavingValues, ownLeavingAt, arrivalOnlyStops, rushPeriodOverlay, siblingRushOverlay, pieceReading, departurePooled, ownMember, childToParent: ctx.childToParent, stopSharersFor: ctx.stopSharersFor,
    poolKey, departureMetricMap, stopDepsBySharedMember: ctx.stopDepsBySharedMember, drawnPatternStops, stopGrade, readStop, absorbedStopValues, headsignMap, sameSignAt,
    stopDeparturesToward: (stopIds, published, onToward) => ctx.stopDeparturesToward(gKey, ctx.featureMetricHeadsign(feature), stopIds, published, onToward),
    setPublishedStopTiers: lineReaders.setPublishedStopTiers, loneDepartures: ctx.loneOfDestination(feature),
  });

  // Steps 2-4: the headline and tier, the no-own-stop-values path included (rowHeadline.ts, CIV-4156). Publish runs
  // inside, then Step 4; null where the row ends there (no own stop values, or no stop data published).
  const headline = applyRowHeadline({
    lineReaders, feature, shortName, dirId, day, featureHeadsign, featureRoute, coverageStops, ownStopHw, metricStopMap,
    stopMetricMap, featureBranchTripCount: ctx.featureBranchTripCount, shapeMap, headsignMap, stopMap, stopDepsByHeadsignGroup: ctx.stopDepsByHeadsignGroup, headsignTripStarts: ctx.headsignTripStarts,
    withheldOvernightFeatures: ctx.withheldOvernightFeatures, publishStopData, isMapless, allStopHw, allStopHwPlain, allStopMiddayHwPlain, ownFallbackHw,
    dropOffOnlyStops, readStop, branchTerminalTimes: ctx.branchTerminalTimes, branchPoolTimesAt: ctx.branchPoolTimesAt, otherWeekdayPools: ctx.otherWeekdayPools, nextMorningAt: ctx.nextMorningAt, MIN_POOLED_TIER_DEPARTURES,
    headlineStretch, headsignHasSiblingFeature: ctx.featuresUnderHeadsign(`${gKey}|${ctx.featureMetricHeadsign(feature)}`) > 1,
  });
  if (!headline) return;
  const { onShape } = headline;

  // Step 5: the row's terminal-stop period, hour and edge values (rowPeriodValues.ts, CIV-4121).
  applyRowPeriodValues({
    feature, shortName, dirId, day, onShape, featureHeadsign, featureMetricHeadsign: ctx.featureMetricHeadsign, stopDepsByHeadsignGroup: ctx.stopDepsByHeadsignGroup,
    shapeMap, metricStopMap, stopMetricMap, terminalReadsSibling, terminalReadTimes, pooledHeadlineTimes,
    selectTerminalDepartureTimes, floorStopsOf, servedByFewerTrips: headline.servedByFewerTrips, nextMorningAt: ctx.nextMorningAt, mergedDepartureSpan, allStopHw,
    allStopPeriodHw, ownStopPeriodHw, sparseOvernightStopHw, allStopPeriodCoverageHw, allStopPeriodMaxGaps,
    allStopPeriodSustained, allStopHourHw, ownFallbackPeriodHw, thinPoolFallbackPeriodHw, sparseOvernightBranchHw: ctx.sparseOvernightBranchHw,
    withheldOvernightFeatures: ctx.withheldOvernightFeatures, rowOwnLists: ctx.rowOwnLists,
    firstStopPeriods: firstStopPeriodsFor(ctx.options?.firstStopPeriods, shortName),
    // CIV-4465: the row's own trips only (its headsign groups' trip ids), never the feed's.
    endStopFirstDepartures: (terminalStopId) => {
      const tripsByHsKey = ctx.branchIndex().tripsByHsKey;
      const keys = new Set([featureHeadsign, ctx.featureMetricHeadsign(feature)].filter((h): h is string => !!h)
        .map(h => `${shortName}::${dirId}::${day}::${h}`));
      const tripIds = [...new Set([...keys].flatMap(k => tripsByHsKey.get(k) ?? []))];
      if (tripIds.length === 0) return undefined;
      return rowTripFirstDepartures({
        tripIds, stopId: terminalStopId, stopTimes: ctx.gtfs.stopTimes ?? [], stopTimeIdxByTrip: ctx.branchIndex().stopTimeIdxByTrip,
        parentOf: id => ctx.childToParent.get(id), firstDepartureByTripId: ctx.firstDepartureByTripId, chainedTripEnds: ctx.chainedTripEnds,
      });
    },
  });
}

/**
 * The stop values a row read twice takes from its pooled pass. CIV-7591: with them, the stops where its buses only arrive: a stop only
 * that pass reads was given its wait and not that (CTtransit 82/84 to Buckland Hills/Rockville at 7579: "every 65 min", and all 4 buses end there).
 */
export function takePooledStopValues(props: Record<string, unknown>, pooled: Readonly<Record<string, unknown>>): void {
  for (const k of READ_ONLY_POOL_STOP_FIELDS) {
    if (k in pooled) props[k] = pooled[k];
    else if (k === 'stopLeavingValues') delete props[k];
  }
  const arriveOnly = [...new Set([props.arriveOnlyStops, pooled.arriveOnlyStops].flatMap(stops => (stops as string[] | undefined) ?? []))];
  if (arriveOnly.length > 0) props.arriveOnlyStops = arriveOnly;
}

/**
 * CIV-6459 (moved from processGtfsBuffer): the row pass over every row. CIV-3928: an irregular or span row in no shared
 * pool runs twice. The pass reading the pool keeps only its stop values (READ_ONLY_POOL_STOP_FIELDS); every other figure
 * (trip counts, row headways, coverage, night, filter values) and every side table comes from the pass on the row's own
 * trips, which runs last. Bee-Line 40 to WCC: 2 own weekday trips, not the 12 its stops' merged lists hold.
 */
export function runStopRowPass(ctx: StopRowContext, slots: ReadonlyMap<GeoJsonFeature, { shortName: string; dirId: string; day: string }>): void {
  for (const [feature, { shortName, dirId, day }] of slots) {
    if (!readsPoolReadOnly(feature) || ctx.readsSharedPool(feature)) { processStopRow(ctx, feature, shortName, dirId, day, false); continue; }
    const props = feature.properties as Record<string, unknown>;
    const before = structuredClone(props);
    processStopRow(ctx, feature, shortName, dirId, day, true);
    const pooled = { ...props };
    for (const k of Object.keys(props)) delete props[k];
    Object.assign(props, before);
    processStopRow(ctx, feature, shortName, dirId, day, false);
    takePooledStopValues(props, pooled);
    if (ctx.options?.stopValuesOwnDestination) props.stopValuesOwnDestination = true;
  }
}
