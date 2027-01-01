/**
 * Shared processing core: GTFS zip buffer → GeoJSON string + computed center.
 * Used by process-gtfs.ts (local zip) and refresh.ts (downloaded feeds).
 */
import type { AnalysisResult } from '../types/gtfs.js';
import { type GtfsPreprocess, type GtfsPreprocessSetting } from './preprocess/run.js';
import { readPreparedFeed, stopCoordinates } from './preparedFeed.js';
import { runStopRowPass, type StopRowContext } from './stopRowPass.js';
import { applySlotTripStartEdges, stopStationIndex } from './stopStations.js';
import { type HeadwayByPeriod } from '../shared/config.js';
import { buildStopRoutePeriodBits } from './stopRoutePeriods.js';
import { buildStopFeatures } from './stopFeatures.js';
import { buildStopHeadsignBits } from './stopHeadsignBits.js';
import { createNightReaders } from './nightReaders.js';
import { type FrequencyWindow } from './transit-utils.js';
import { headwayToTier } from './headway-utils.js';
import { computeRouteBaseFares } from './route-metadata.js';
import type { GeoJsonFeature, StopEntry } from './geojson-types.js';
import { isPoolablePattern } from './sharedStretch.js';
import { readServiceWeek } from './serviceWeek.js';
import { applyFewBuses } from './fewBuses.js';
import { applyLoneTripStops, addOffListDepartures, loneByDestination, loneStopDepartures, markOffListCounted } from './loneTripStops.js';
import { runFeatureDedupe, type AbsorbedPatterns, type HeadlineStretch } from './featureDedupe.js';
import { createSharedPools } from './sharedPools.js';
import { createStopDepIndex, runFrequencyExpansion, runStopTimesPass } from './stopDepartureIndex.js';
import { applyFullRouteBoardings } from './fullRouteBoardings.js';
import { createStopDeparturesToward } from './stopDeparturesToward.js';
import { nextMorningVisits } from './nextMorningVisits.js';
import { createSameSignDepartures } from './unevenStops.js';
import { shortTurnShapes } from './shape-selection.js';
import { dropShortTurnStopsOthersServe } from './absorbedStopValues.js';
import { createBranchPools } from './branchPools.js';
import { assembleResult } from './resultAssembly.js';
import { markBranchLinesUnderNoNumberTrunk } from '../shared/branchLinesUnderNoNumberTrunk.js';

export type { GtfsPreprocess, GtfsPreprocessSetting };
export type { HeadwayByPeriod };
export type HeadwayByHour = Partial<Record<number, number | null>>;
export type { GeoJsonFeature, StopEntry };

/**
 * NRT publishes scheduled evening/night route variants separately from its daytime routes.
 * Those variants are valid scheduled service, but their shorter operating window previously
 * made phase 2 classify them as span/limited service. Keep their period-specific headways while
 * giving them the normal frequency tier used by the map and route cards.
 */
export function normalizeNrtAnalysisResult(result: AnalysisResult): AnalysisResult {
  if (result.tier !== 'span' || !Number.isFinite(result.medianHeadway) || result.medianHeadway <= 0) {
    return result;
  }
  return { ...result, tier: headwayToTier(result.medianHeadway) };
}

// The one-trip-per-window rule (#702, #706) lives in transit-utils so route-level
// (transit-phase1) and stop-level expansion share it.
export type { FrequencyWindow };

export { selectPeriodCoverageHeadway } from './routeGrading.js';


export type { ProcessOptions, ProcessResult } from './processTypes.js';
import type { ProcessOptions, ProcessResult } from './processTypes.js';

export { GtfsValidationError } from './preparedFeed.js';
export { MIN_POOLED_TIER_DEPARTURES, SIBLING_TERMINAL_MAX_METERS, SIBLING_TERMINAL_MIN_STOPS } from './stopRowPass.js';



export { MIN_THIN_REPLACING_DEPARTURES } from './featureDedupe.js';


export async function processGtfsBuffer(
  buf: Buffer,
  onStatus?: (msg: string) => void,
  options?: ProcessOptions,
): Promise<ProcessResult> {
  // CIV-5609: the feed read and readied (preparedFeed.ts); its stops' positions below.
  const prepared = await readPreparedFeed(buf, onStatus, options);
  const { validation, directionSplit } = prepared;
  let gtfs = prepared.gtfs;

  const routeBaseFares = computeRouteBaseFares(gtfs, options?.manualBaseFare);

  const routeById = new Map((gtfs.routes ?? []).map(r => [r.route_id, r]));

  const stopsById = stopCoordinates(gtfs);

  const week = readServiceWeek(gtfs, options, onStatus, routeById);
  gtfs = week.gtfs;
  const { activeServiceIdsByCalendarDay, activeServiceIdsByDay, shapes, weekdayServiceDays, analyzed } = week;
  const {
    shapeById,
    headsignDisplayShape,
    headsignDisplayShapeByDay,
    routeDirToHeadsign,
    routeDirToDisplayShape,
    shapeFilterForPhase1,
    dayPickShapes,
    lastStopByTrip,
    stopNameById,
  } = shapes;

  const results = analyzed.map(result =>
    options?.slug === 'niagara' ? normalizeNrtAnalysisResult(result) : result,
  );

  // Stop departure index (stopDepartureIndex.ts): each trip's stop groups on the representative weekday, the stop
  // departure lists and their departure twins (departuresOf), the night, Monday-morning, stretch and pool lists, and
  // stop_times by trip. Every list is created empty there and filled in place by the stop_times pass below.
  const stopDepIndex = createStopDepIndex({
    gtfs, options, routeById, lastStopByTrip, stopNameById, activeServiceIdsByDay, activeServiceIdsByCalendarDay, weekdayServiceDays,
  });
  const {
    serviceIdToDayTypes, railRouteIds, metricHeadsign, featureMetricHeadsign, weekdayCounts, representativeWeekday, tripGroupByTripId,
    stopDepsByGroup, stopPatternsByKey, stopDepsByHeadsignGroup, stopDepsByShapeGroup, stopDepsByShapeRoute, departuresOf, leavesFromOf, endingsOf, boardableStopsByShape, stopDepsByGroupNight,
    mondayMorningByGroup, mondayNightVisitsByGroup, stretchVisitsByGroup, stretchTripHeadsign, stopDepsBySharedMember, stopDepsByRushMember, stopDepsByReadOnlyMember,
    firstDepartureByTripId, lastDepartureByTripId, stopTimesByTripId, chainedTripEnds, estimatedDeps,
  } = stopDepIndex;
  // #2109 (CIV-3852): per stop and period, the departures that go to a row's destination (stopDeparturesToward.ts).
  let patternCounts: Map<string, number> | null = null;
  // How many features draw one route direction, day and metric headsign, keyed `${shortName}::${dirId}::${day}|${headsign}`.
  const featuresUnderHeadsign = (key: string): number => {
    if (!patternCounts) {
      patternCounts = new Map();
      for (const [feature, { shortName, dirId, day }] of featureStopHeadwaySlots) {
        const k = `${shortName}::${dirId}::${day}|${featureMetricHeadsign(feature)}`;
        patternCounts.set(k, (patternCounts.get(k) ?? 0) + 1);
      }
    }
    return patternCounts.get(key) ?? 0;
  };
  const stopDeparturesToward = createStopDeparturesToward(stretchVisitsByGroup, stretchTripHeadsign, (gKey, headsign) => featuresUnderHeadsign(`${gKey}|${headsign}`));
  // CIV-7566: a frequency trip's key is its template's id and the minutes after it.
  let morningVisits: ReturnType<typeof nextMorningVisits> | undefined;
  const sameSignDepartures = createSameSignDepartures(stretchVisitsByGroup, key => (tripGroupByTripId.get(key) ?? tripGroupByTripId.get(key.replace(/@[^@]*$/, '')))?.[0]?.displayHeadsign, () => childToParent,
    () => (morningVisits ??= nextMorningVisits(stopDepIndex, activeServiceIdsByCalendarDay, new Set((gtfs.frequencies ?? []).map(f => f.trip_id)))));
  // The headsigns each route direction and day draws, `${routeId}|${headsign}`. A sibling under a
  // headsign that never became a shared member (its headsign was not shared-eligible, so it is
  // in no stopDepsBySharedMember entry) still counts as the line's midday service when its
  // headsign group has a midday reading: middayMembers alone could not see it.
  let drawnHeadsignsByPool: Map<string, Set<string>> | null = null;
  const drawnHeadsigns = (poolKey: string): ReadonlySet<string> => {
    if (!drawnHeadsignsByPool) {
      drawnHeadsignsByPool = new Map();
      for (const [feature, { shortName, dirId, day }] of featureStopHeadwaySlots) {
        if (feature.geometry.type !== 'LineString' || partialWeekdayFeatures.has(feature) || !feature.properties.headsign || !keepsHeadline(feature)) continue;
        const pool = `${shortName}::${dirId}::${day}`;
        let set = drawnHeadsignsByPool.get(pool);
        if (!set) { set = new Set(); drawnHeadsignsByPool.set(pool, set); }
        set.add(`${feature.properties.routeId}|${featureMetricHeadsign(feature)}`);
      }
    }
    return drawnHeadsignsByPool.get(poolKey) ?? new Set();
  };
  // Trips pool only under a headsign that an eligible feature draws (regular or time-limited,
  // not span, partial-weekday or drop-off-only): `${shortName}::${dir}::${day}::${routeId}::${headsign}`.
  // Filled from the built features before the stop_times pass reads it.
  const sharedEligibleHeadsigns = new Set<string>();
  // CIV-850: headsigns of rush-hour-only bus features (readsRushPool), keyed like sharedEligibleHeadsigns.
  const rushEligibleHeadsigns = new Set<string>();
  // CIV-3928: headsigns of irregular and span features that read the pool read-only, keyed like sharedEligibleHeadsigns.
  const readOnlyEligibleHeadsigns = new Set<string>();

  const maplessStopSequence = new Map<GeoJsonFeature, string[]>();

  // Feature → the shapeId it was built from, so the per-stop headway loop below pools departures on that exact path.
  const featureShapeId = new Map<GeoJsonFeature, string>();
  // CIV-3943: each row's absorbed patterns' shapes (filled by runFeatureDedupe), and a row's own stops before those patterns'
  // stops join its stop values: the stretch stamp reads a row's stops from stopPeriodCoverageHeadways, and the absorbed stops
  // must not move a row's stretch role, piece reading or route values.
  const absorbedShapesOf = new Map<GeoJsonFeature, AbsorbedPatterns>();
  const headlineStretchEndOf = new Map<GeoJsonFeature, HeadlineStretch>();
  const ownCoverageStopsOf = new Map<GeoJsonFeature, string[]>();
  const shortTurnStopsOf = new Map<GeoJsonFeature, Set<string>>();
  // #897: a feature's own overnight value withheld as a sparse window (Step 5 still weighs it).
  const sparseOvernightBranchHw = new Map<GeoJsonFeature, number>();
  // Feature → its stop-map group name (routeGroupName), which differs from the displayed
  // routeShortName when the feed's short name is empty (#717).
  const featureGroupName = new Map<GeoJsonFeature, string>();
  // Feature → how many departures backed its own (branch-level) headway, so Step 4 below can
  // tell a real branch frequency from a noisy one before trusting it over the terminal-computed
  // value. Not serialized to the GeoJSON output — pipeline-internal only. See issue #263.
  // Weekday features of routes that skip the representative weekday (#710), and days whose only
  // service is the previous night's after-midnight tail (#718): no stop metrics.
  const partialWeekdayFeatures = new Set<GeoJsonFeature>();
  // #720: steady rush-hour-only patterns. They are rated now, but pool and stand as siblings as
  // they did when they were one-off, so their peak trips never lift another line's readings
  // (lacmta 105 to Marlton/King read 10, the trunk's peak, for a weekday PM pattern every ~20).
  const rushHourOnlyFeatures = new Set<GeoJsonFeature>();
  /**
   * CIV-1011 #6: which patterns pool, written once. A pattern adds its trips to the shared stretch
   * pool unless it is partial-weekday or previous-night-tail, rush-hour only, or not a poolable
   * pattern (span, irregular, drop-off only: isPoolablePattern). A feature reads the pool on its own
   * stops only when its own pattern is in the pool: readsSharedPool lets a rush-hour-only pattern
   * through, but it is never a pool member, so that read finds nothing (CIV-850). A rush-hour-only
   * bus pattern reads the pool through its own narrower path instead (readsRushPool, rushPeriodOverlay
   * below): its rush-period stop values only, never adding its trips to what others read.
   */
  const addsToSharedPool = (feature: GeoJsonFeature): boolean => !partialWeekdayFeatures.has(feature) && !rushHourOnlyFeatures.has(feature) && isPoolablePattern(feature);
  // Shared, rush and read-only pools (sharedPools.ts): member keys, sibling sets and stop sharers, read from the live
  // maps and sets above; featureStopHeadwaySlots and childToParent are created below, so they are passed as getters.
  const {
    sharedPatternKey, sharedMemberKey, rushMemberKey, readOnlyMemberKey, middayMembers, keepsHeadline, drawnMembers,
    readsSharedPool, readsRushPool, sharedPatternsOf, stopSharersFor, rushPatternKeys, rushSharersFor, readOnlySharersFor, readOnlyDepsOf,
  } = createSharedPools({
    gtfs, railRouteIds, featureMetricHeadsign, stopsById, stopTimesByTripId, tripGroupByTripId,
    stopDepsBySharedMember, stopDepsByReadOnlyMember, sharedEligibleHeadsigns, rushEligibleHeadsigns, readOnlyEligibleHeadsigns,
    partialWeekdayFeatures, rushHourOnlyFeatures, featureShapeId,
    featureStopHeadwaySlots: () => featureStopHeadwaySlots,
    childToParent: () => childToParent,
  });
  // #961: rows whose own overnight value #897 withheld as a sparse window.
  const withheldOvernightFeatures = new Set<GeoJsonFeature>();
  const rowOwnLists = new Map<GeoJsonFeature, string>();
  const featureBranchTripCount = new Map<GeoJsonFeature, number>();
  // Attach per-stop headways — populated once stop_times are scanned below.
  // We store a reference to the pending map so the loop below can fill it.
  const featureStopHeadwaySlots = new Map<GeoJsonFeature, { shortName: string; dirId: string; day: string }>();
  // Feature dedupe (featureDedupe.ts): one feature per slot, its branch ID and full line, then the pool headsign sets.
  // It fills the feature maps and sets above, and the eligible-headsign sets, in place.
  const features = runFeatureDedupe({
    results, gtfs, options, routeById, stopsById, stopTimesByTripId, shapeById, headsignDisplayShape,
    headsignDisplayShapeByDay, routeDirToHeadsign, routeDirToDisplayShape, dayPickShapes, representativeWeekday,
    weekdayCounts, metricHeadsign, featureMetricHeadsign, routeBaseFares, addsToSharedPool, readsRushPool,
    maplessStopSequence, featureShapeId, absorbedShapesOf, headlineStretchEndOf, sparseOvernightBranchHw, featureGroupName,
    shortTurnShapesOf: key => shortTurnShapes(shapes, key, options?.unratedPatternStopRoutes?.includes(routeById.get(key.split('::')[0])?.route_short_name ?? '')),
    featureBranchTripCount, partialWeekdayFeatures, rushHourOnlyFeatures, featureStopHeadwaySlots,
    sharedEligibleHeadsigns, rushEligibleHeadsigns, readOnlyEligibleHeadsigns,
  });

  // Clickable stops' metadata and the child→parent station map (stopStations.ts, CIV-6459).
  const { stopsMeta, stopDirections, childToParent } = stopStationIndex(gtfs, onStatus);
  const routesByStop = new Map<string, Set<string>>();
  const tripById = new Map((gtfs.trips ?? []).map(t => [t.trip_id, t]));
  /** CIV-4916: the stretch a row's headline reads, to the short turn's last boardable stop; its stops less the last. */
  const readStretchOf = (stretch: HeadlineStretch | undefined, day: string): HeadlineStretch | undefined => {
    if (!stretch) return undefined;
    const boardable = stretch.shortShape ? boardableStopsByShape.get(`${stretch.shortShape}::${day}`) : undefined;
    const before = stretch.stops.at(-2);
    const end = boardable && !boardable.has(stretch.end) && before != null ? before : stretch.end;
    return { ...stretch, end, stops: stretch.stops.slice(0, -1) };
  };

  // The stop_times pass (stopDepartureIndex.ts): routes by stop, every stop departure list and twin, and each trip's start.
  // It runs after the feature dedupe has filled the eligible-headsign sets the pool member keys read.
  const { frequencyTemplateTripIds, tripStartsByGroup, lastStartsByGroup, tripStartEntriesByGroup, addTripStart } = runStopTimesPass({
    ...stopDepIndex, gtfs, tripById, routesByStop, childToParent, sharedMemberKey, rushMemberKey, readOnlyMemberKey,
  });

  const { branchIndex, otherWeekdayPools, branchPoolTrips, branchPoolTimesAt, branchTerminalTimes, addOffEndTripsToDayCounts } = createBranchPools({
    gtfs, frequencyTemplateTripIds, tripGroupByTripId, childToParent, activeServiceIdsByCalendarDay, featureStopHeadwaySlots,
  });

  // frequencies.txt expansion (stopDepartureIndex.ts): each template's generated departures, after the stop_times pass.
  const { frequencyRowsByTripId } = runFrequencyExpansion({
    ...stopDepIndex, gtfs, tripById, childToParent, sharedMemberKey, rushMemberKey, readOnlyMemberKey, addTripStart,
  });

  // CIV-2229, #1791: each row's first and last boarding where its slot's trips start (stopStations.ts, CIV-6459).
  applySlotTripStartEdges(featureStopHeadwaySlots, tripStartsByGroup, lastStartsByGroup);

  // CIV-1052: the periods each route visits each stop in, per day type, so the stop card can say a route
  // has no trips there in a period only where the schedule proves it.
  const leavingBits = new Map<string, Map<string, number>>(), uncountedBits = new Map<string, Map<string, number>>();
  const stopRoutePeriodBits = buildStopRoutePeriodBits({
    trips: gtfs.trips ?? [],
    stopTimesByTripId,
    serviceIdToDayTypes,
    childToParent,
    frequencyRowsByTripId,
    firstDepartureByTripId,
    lastDepartureByTripId,
    leavingBits,
    uncountedBits,
  });
  // CIV-5670: each stop's destinations per route and period, for a stop card row with no number.
  const stopHeadsignBits = buildStopHeadsignBits(stretchVisitsByGroup, stretchTripHeadsign, childToParent);
  const stopFeatures = buildStopFeatures({ gtfs, routesByStop, routeById, stopRoutePeriodBits, stopHeadsignBits, stopDirections });

  // Resolve per-stop headways + stopOrder onto route features.
  // Use headsign-scoped departures for a feature whenever available. The route-level map is
  // still the fallback for feeds without usable headsigns, but combining branches at shared
  // stops can make a 30-minute route appear to run every 10–15 minutes (NRT 306/318).
  // We project stops onto the specific feature shape and filter by proximity to exclude stops that
  // belong to a different headsign's extension (e.g. Newmarket stops projected onto Bernard Terminal
  // shape would land far off — ~1 km — and get filtered out).
  //
  // MAX_STOP_DEV_DEG: ~500 m tolerance. Covers legitimate stop offsets from simplified shapes
  // (especially GO rail) while excluding stops on a different branch entirely.
  const MAX_STOP_DEV = 0.0045; // degrees; approx 500 m
  const MAX_STOP_DEV2 = MAX_STOP_DEV * MAX_STOP_DEV;


  const { headsignTripStarts, directionMiddayWait, directionMidday899, nightHandoverAt, nextDaysAt, nextMorningAt, nextDayGroups } = createNightReaders({
    chainedTripEnds, tripById, stopTimesByTripId, tripGroupByTripId, firstDepartureByTripId, frequencyTemplateTripIds,
    stopDepsByGroup, stopDepsByHeadsignGroup, mondayMorningByGroup, stopsById,
  });

  // CIV-4659: each row's lone trips by stop. They join the row's published per-stop figures (rowStopValues.ts), never a route figure.
  // CIV-5483: the routes with no direction_id in the feed, where a lone trip may sit in the other inferred direction.
  const noDirectionIdRouteIds = new Set([...(gtfs.inferredDirectionRouteIds ?? []), ...(gtfs.synthesizedDirectionRouteIds ?? [])]);
  const loneByRow = loneStopDepartures(featureStopHeadwaySlots, week.loneGroups, stopTimesByTripId, noDirectionIdRouteIds);
  const loneOfDestination = loneByDestination(loneByRow);
  const rowRunsAtNight = new Map<GeoJsonFeature, boolean>();
  const rowNightStops = new Map<GeoJsonFeature, string[]>();
  const rowShapeStops: StopRowContext['rowShapeStops'] = new Map();
  // CIV-5726: what the row pass reads (stopRowPass.ts), gathered once; processStopRow runs each row.
  const stopRowContext: StopRowContext = {
    MAX_STOP_DEV2, absorbedShapesOf, boardableStopsByShape, branchIndex, branchPoolTimesAt, branchPoolTrips,
    branchTerminalTimes, chainedTripEnds, childToParent, departuresOf, directionMiddayWait, drawnHeadsigns,
    drawnMembers, featureBranchTripCount, featureMetricHeadsign, featureShapeId, featuresUnderHeadsign, firstDepartureByTripId, gtfs,
    headlineStretchEndOf, headsignTripStarts, leavesFromOf, endingsOf, loneByRow, loneOfDestination, maplessStopSequence, middayMembers,
    nextDaysAt, nextMorningAt, nightHandoverAt, options, otherWeekdayPools, ownCoverageStopsOf,
    partialWeekdayFeatures, railRouteIds, readOnlyDepsOf, readOnlySharersFor, readStretchOf, readsRushPool,
    readsSharedPool, representativeWeekday, routeById, rowNightStops, rowOwnLists, rowRunsAtNight, rowShapeStops,
    rushHourOnlyFeatures, rushPatternKeys, rushSharersFor, sharedPatternKey, shortTurnStopsOf,
    sparseOvernightBranchHw, stopDeparturesToward, sameSignDepartures, stopDepsByGroup, stopDepsByGroupNight, stopDepsByHeadsignGroup,
    stopDepsByReadOnlyMember, stopDepsByRushMember, stopDepsByShapeGroup, stopDepsByShapeRoute,
    stopDepsBySharedMember, stopPatternsByKey, stopSharersFor, stopsById, weekdayCounts, withheldOvernightFeatures
  };
  // The row pass, each row once, an irregular or span row read-only from its pool first (stopRowPass.ts, CIV-6459).
  runStopRowPass(stopRowContext, featureStopHeadwaySlots);
  // CIV-4165: each row's first/last boarding over only the trips running its whole line (needs the stopOrder set above).
  applyFullRouteBoardings(featureStopHeadwaySlots, tripStartEntriesByGroup, stopTimesByTripId, { coords: stopsById, parentOf: childToParent });
  // CIV-4537: a trip alone on its pattern that day, at the stops it serves (loneTripStops.ts): the field the lone-only stop row reads.
  applyLoneTripStops(featureStopHeadwaySlots, week.loneGroups, stopTimesByTripId, noDirectionIdRouteIds);
  // CIV-5720: at a stop no row lists, every departure the route makes there that day, not only its lone trips.
  addOffListDepartures(featureStopHeadwaySlots, tripGroupByTripId, stopTimesByTripId, frequencyTemplateTripIds);
  // CIV-7834: the ones a row counts there itself are marked, so the stop card never adds them twice.
  markOffListCounted(featureStopHeadwaySlots, (row, slot) => {
    const served = stopDepsByHeadsignGroup.get(`${slot.shortName}::${slot.dirId}::${slot.day}::${featureMetricHeadsign(row)}`);
    return served && departuresOf.get(served);
  });

  // CIV-4215: short-turn stop values stay only where no other row of the route already reads the stop (absorbedStopValues.ts).
  dropShortTurnStopsOthersServe(features, shortTurnStopsOf);
  // CIV-7593: where only 1 or 2 of a line's buses leave a stop in a part of the day, those buses, so its card shows no wait there.
  // After every step that gives or takes a row's stops: a bus going to a place with no line at the stop counts with the lines there.
  applyFewBuses({ slots: featureStopHeadwaySlots, destinationOf: featureMetricHeadsign, tripGroupByTripId, stopTimesByTripId, templateTripIds: frequencyTemplateTripIds, childToParent });

  // CIV-3777 (Brampton and TransLink 314 only, CIV-4956; agency config branchLinesUnderNoNumberTrunk): mark the listed routes so the card gives branches their own lines under a no-number trunk.
  markBranchLinesUnderNoNumberTrunk(features, options?.branchLinesUnderNoNumberTrunk);

  // Everything after the row pass (resultAssembly.ts): the closing row steps, the stretch shadow pass, corridors, centre,
  // stops index, running times, feed quality and the result.
  return assembleResult({
    onStatus, gtfs, options, features, routeById, featureStopHeadwaySlots, stretchVisitsByGroup, stretchTripHeadsign, stopsById, stopDepsByGroup,
    stopDepsByHeadsignGroup, stopDepsBySharedMember, directionMidday899, nightHandoverAt, nextDaysAt, nextMorningAt, nextDayGroups, mondayNightVisitsByGroup, featureMetricHeadsign,
    branchIndex, firstDepartureByTripId, lastDepartureByTripId, frequencyTemplateTripIds, rowOwnLists, withheldOvernightFeatures,
    partialWeekdayFeatures, rowNightStops, rowRunsAtNight, rowShapeStops, sharedPatternKey, featureShapeId, sharedPatternsOf, childToParent, ownCoverageStopsOf,
    shapeFilterForPhase1, week, validation, directionSplit, stopFeatures, stopsMeta, stopTimesByTripId, addOffEndTripsToDayCounts, leavingBits, uncountedBits, tripGroupByTripId, absorbedShapesOf, estimatedDeps,
  });
}
