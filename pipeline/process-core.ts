/**
 * Shared processing core: GTFS zip buffer → GeoJSON string + computed center.
 * Used by process-gtfs.ts (local zip) and refresh.ts (downloaded feeds).
 */
import { stopReading } from './drawnStops.js';
import { parseGtfsZip } from './parseGtfs.js';
import type { AnalysisResult } from '../types/gtfs.js';
import { borrowShapes, readBorrowedArchive } from './borrowedShapes.js';
import { r2GetArchiveBuffer, r2ListArchive } from './r2.js';
import { prefixGtfsIds } from './supplementalIds.js';
import { mergeDirectionSplitRoutes } from './directionSplitRoutes.js';
import { TIER_MAXES } from '../shared/rules/frequency.js';
import { applyStopTimeFixes, normalizeGtfs, type GtfsPreprocess, type GtfsPreprocessSetting } from './preprocess/run.js';
import { chooseStopMap } from './stopMapChoice.js';
import { validateGtfs, type ValidationReport } from './validation.js';
import { type HeadwayByPeriod } from '../shared/config.js';
import { type DayType } from '../types/gtfs.js';
import { buildStopRoutePeriodBits } from './stopRoutePeriods.js';
import { buildStopFeatures } from './stopFeatures.js';
import { createNightReaders } from './nightReaders.js';
import { type FrequencyWindow } from './transit-utils.js';
import { computeTripStartFirst, computeTripStartLast, headwayToTier, headwayToTierOn, nightServiceDepartureTimes, TIER_RANK } from './headway-utils.js';
import { computeRouteBaseFares } from './route-metadata.js';
import { buildStopsMeta } from './stopsMeta.js';
import { projectStopsOntoShape } from './geometry.js';
import type { GeoJsonFeature, StopEntry } from './geojson-types.js';
import { isPoolablePattern, READ_ONLY_POOL_STOP_FIELDS, readsPoolReadOnly } from './sharedStretch.js';
import { readServiceWeek } from './serviceWeek.js';
import { dropNoLocationStopTimes } from './noLocationStops.js';
import { applyLoneTripStops, loneStopDepartures } from './loneTripStops.js';
import { runFeatureDedupe, type AbsorbedPatterns, type HeadlineStretch } from './featureDedupe.js';
import { createSharedPools } from './sharedPools.js';
import { createStopDepIndex, runFrequencyExpansion, runStopTimesPass } from './stopDepartureIndex.js';
import { applyFullRouteBoardings } from './fullRouteBoardings.js';
import { runsAcrossNightMidpoint } from './stretchNight.js';
import { buildPooledStopMap } from './stopPools.js';
import { createStopDeparturesToward } from './stopDeparturesToward.js';
import { shortTurnShapes } from './shape-selection.js';
import { nightOnlyLine as isNightOnlyLine, publishStopData as publishStopDataFor, stopListHw as stopListHwFor } from './stopDataPublish.js';
import { NIGHT_GRADES } from '../shared/nightService.js';
import { hasNightServiceAtShapeEndpoints, mergedDepartureSpan, runsNightOnly, scopedTerminalHeadline, selectTerminalDepartureTimes } from './terminalReadings.js';
import { firstStopPeriodsFor } from './firstStopPeriods.js';
import { applyRowPeriodValues, rowTripFirstDepartures } from './rowPeriodValues.js';
import { dropShortTurnStopsOthersServe, makeAbsorbedStopValues } from './absorbedStopValues.js';
import { computeRowStopValues } from './rowStopValues.js';
import { applyRowHeadline, makeRowLineReaders } from './rowHeadline.js';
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

/** Thrown when validateGtfs reports errors and options.force is not set. */
export class GtfsValidationError extends Error {
  readonly report: ValidationReport;
  constructor(report: ValidationReport) {
    super(`GTFS validation failed with ${report.errors} error(s)`);
    this.name = 'GtfsValidationError';
    this.report = report;
  }
}



export { MIN_THIN_REPLACING_DEPARTURES } from './featureDedupe.js';

/** #728: the destination pool at a line's terminal must have this many unique departures (and more than the drawn shape) before its every-gap grade can lift the line's tier. */
export const MIN_POOLED_TIER_DEPARTURES = 8;
/** #865: a sibling pattern's terminal this close to the drawn terminal is the same destination for the line's period values. */
export const SIBLING_TERMINAL_MAX_METERS = 250;
/** CIV-3680: a drawn pattern needs at least this many stops (a terminal and a pooled stop before it) to read a sibling's terminal. */
export const SIBLING_TERMINAL_MIN_STOPS = 3;

export async function processGtfsBuffer(
  buf: Buffer,
  onStatus?: (msg: string) => void,
  options?: ProcessOptions,
): Promise<ProcessResult> {
  let gtfs = await parseGtfsZip(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, onStatus, { keepLongShapeJumps: options?.keepLongShapeJumps, skipClusteredJumpRepair: options?.skipClusteredJumpRepair, agencySlug: options?.slug, secondsRoutes: options?.secondsRoutes });
  // CIV-4194: a feed with no shapes.txt keeps the lines of the older feed its config names, trip by matching trip.
  if (options?.borrowedShapesArchive) {
    if (gtfs.shapes.length) {
      onStatus?.(`The feed has its own route lines now; borrowedShapesArchive (${options.borrowedShapesArchive}) is no longer needed (CIV-4194).`);
    } else {
      const archive = options.readArchive ?? { get: r2GetArchiveBuffer, list: r2ListArchive };
      const { key: olderKey, buf: older } = await readBorrowedArchive(options.borrowedShapesArchive, archive.get, archive.list);
      const fromGtfs = await parseGtfsZip(older.buffer.slice(older.byteOffset, older.byteOffset + older.byteLength) as ArrayBuffer, undefined, { keepLongShapeJumps: options.keepLongShapeJumps, skipClusteredJumpRepair: options.skipClusteredJumpRepair, agencySlug: options.slug });
      const borrowed = borrowShapes(gtfs, fromGtfs);
      onStatus?.(`Kept the route lines of ${olderKey}: ${borrowed.matched} trips matched an older trip's route and stops; ${borrowed.droppedTrips.length} left out with no match${borrowed.droppedTrips.length ? ` (${borrowed.droppedTrips.slice(0, 5).join(', ')}${borrowed.droppedTrips.length > 5 ? ', ...' : ''})` : ''} (CIV-4194).`);
      gtfs = borrowed.gtfs;
    }
  }
  // A supplemental feed whose ids would collide with the main feed's (NJ Transit rail): see supplementalIds.ts.
  if (options?.idPrefix) gtfs = prefixGtfsIds(gtfs, options.idPrefix);
  // CIV-4521: the agency's stop time fixes once, here, so the 0,0 step below and everything after read the same fixed times.
  gtfs = applyStopTimeFixes(gtfs, options?.stopTimeFixes, onStatus);
  // CIV-3558: stop times at a stop placed at 0,0 are left out before anything reads them (headsigns from the last stop, directions, shapes, counts) (noLocationStops.ts).
  const noLocation = dropNoLocationStopTimes(gtfs);
  if (noLocation.dropped > 0) {
    onStatus?.(`Left out ${noLocation.dropped} stop time(s) at ${noLocation.stopIds.length} stop(s) placed at 0,0; ${noLocation.oneTripWindows} frequency window(s) kept at one trip (CIV-3558), ${noLocation.movedWindows} moved to the first stop left (#2140).`);
    gtfs = noLocation.gtfs;
  }
  gtfs = normalizeGtfs(gtfs, options && { ...options, stopTimeFixes: undefined }, onStatus);

  const validation = validateGtfs(gtfs, options?.slug ?? 'feed');
  if (validation.errors > 0) {
    const errorIssues = validation.issues.filter(i => i.severity === 'error');
    onStatus?.(`Validation: ${validation.errors} error(s), ${validation.warnings} warning(s)`);
    for (const issue of errorIssues.slice(0, 12)) {
      onStatus?.(`  [${issue.code}] ${issue.file}: ${issue.message}`);
    }
    if (!options?.force) {
      throw new GtfsValidationError(validation);
    }
    onStatus?.('  continuing despite validation errors (--force)');
  } else if (validation.warnings > 0) {
    onStatus?.(`Validation: ${validation.warnings} warning(s)`);
  }

  // #1285: a line the feed splits into one route per direction (BART "Yellow-S" and "Yellow-N") is
  // one route with two directions. See directionSplitRoutes.ts.
  const directionSplit = mergeDirectionSplitRoutes(gtfs);
  if (directionSplit.merged.length > 0) {
    gtfs = directionSplit.gtfs;
    onStatus?.(`Direction-split routes merged: ${directionSplit.merged.map(m => `${m.base} (${m.keptRouteId} + ${m.mergedRouteId})`).join(', ')}`);
  }

  const routeBaseFares = computeRouteBaseFares(gtfs, options?.manualBaseFare);

  const routeById = new Map((gtfs.routes ?? []).map(r => [r.route_id, r]));

  const stopsById = new Map<string, { lat: number; lon: number }>();
  for (const stop of gtfs.stops ?? []) {
    const lat = parseFloat(stop.stop_lat);
    const lon = parseFloat(stop.stop_lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      stopsById.set(stop.stop_id, { lat, lon });
    }
  }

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
    stopDepsByGroup, stopPatternsByKey, stopDepsByHeadsignGroup, stopDepsByShapeGroup, stopDepsByShapeRoute, departuresOf, leavesFromOf, boardableStopsByShape, stopDepsByGroupNight,
    mondayMorningByGroup, stretchVisitsByGroup, stretchTripHeadsign, stopDepsBySharedMember, stopDepsByRushMember, stopDepsByReadOnlyMember,
    firstDepartureByTripId, lastDepartureByTripId, stopTimesByTripId, chainedTripEnds,
  } = stopDepIndex;
  // #2109 (CIV-3852): per stop and period, the departures that go to a row's destination (stopDeparturesToward.ts).
  let patternCounts: Map<string, number> | null = null;
  const stopDeparturesToward = createStopDeparturesToward(stretchVisitsByGroup, stretchTripHeadsign, (gKey, headsign) => {
    if (!patternCounts) {
      patternCounts = new Map();
      for (const [feature, { shortName, dirId, day }] of featureStopHeadwaySlots) {
        const key = `${shortName}::${dirId}::${day}|${featureMetricHeadsign(feature)}`;
        patternCounts.set(key, (patternCounts.get(key) ?? 0) + 1);
      }
    }
    return patternCounts.get(`${gKey}|${headsign}`) ?? 0;
  });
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
    shortTurnShapesOf: key => shortTurnShapes(shapes, key),
    featureBranchTripCount, partialWeekdayFeatures, rushHourOnlyFeatures, featureStopHeadwaySlots,
    sharedEligibleHeadsigns, rushEligibleHeadsigns, readOnlyEligibleHeadsigns,
  });

  // Extract stops for clickable stations
  onStatus?.('Deriving per-stop metadata (routes, direction)...');
  const stopsMeta = buildStopsMeta(gtfs);
  const stopDirections = new Map<string, string>();
  for (const s of stopsMeta.stops) {
    if (s.direction) stopDirections.set(s.id, s.direction);
  }

  const routesByStop = new Map<string, Set<string>>();
  const tripById = new Map((gtfs.trips ?? []).map(t => [t.trip_id, t]));

  // Build child→parent map for GTFS parent_station hierarchy (AI-117).
  // Some agencies (e.g. OC Transpo) reference only child platform IDs in stop_times;
  // parent station IDs are never referenced directly. We propagate child routes and
  // departures up to the parent so parent stations appear on the map with correct badges.
  const childToParent = new Map<string, string>();
  for (const stop of gtfs.stops ?? []) {
    if (stop.parent_station) childToParent.set(stop.stop_id, stop.parent_station);
  }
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

  // CIV-2229: every row of a route direction's day carries that slot's first boarding (none when a trip leaves before the
  // day window, as the hours bar reads it).
  for (const [feature, slot] of featureStopHeadwaySlots) {
    const starts = tripStartsByGroup.get(`${slot.shortName}::${slot.dirId}::${slot.day}`);
    if (!starts?.length) continue;
    const first = computeTripStartFirst(starts);
    feature.properties.tripStartFirst = first ?? null;
    // #1791: and its last boarding where trips start, over the same trips.
    const lastStarts = lastStartsByGroup.get(`${slot.shortName}::${slot.dirId}::${slot.day}`) ?? starts;
    feature.properties.tripStartLast = computeTripStartLast(lastStarts) ?? null;
  }

  // CIV-1052: the periods each route visits each stop in, per day type, so the stop card can say a route
  // has no trips there in a period only where the schedule proves it.
  const stopRoutePeriodBits = buildStopRoutePeriodBits({
    trips: gtfs.trips ?? [],
    stopTimesByTripId,
    serviceIdToDayTypes,
    childToParent,
    frequencyRowsByTripId,
    firstDepartureByTripId,
    lastDepartureByTripId,
  });
  const stopFeatures = buildStopFeatures({ gtfs, routesByStop, routeById, stopRoutePeriodBits, stopDirections });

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


  const { headsignTripStarts, directionMiddayWait, directionMidday899, nightHandoverAt, nextDaysAt, nextMorningAt } = createNightReaders({
    chainedTripEnds, tripById, stopTimesByTripId, tripGroupByTripId, firstDepartureByTripId, frequencyTemplateTripIds,
    stopDepsByGroup, stopDepsByHeadsignGroup, mondayMorningByGroup, stopsById,
  });

  // CIV-4659: each row's lone trips by stop. They join the row's published per-stop figures (rowStopValues.ts), never a route figure.
  // CIV-5483: the routes with no direction_id in the feed, where a lone trip may sit in the other inferred direction.
  const noDirectionIdRouteIds = new Set([...(gtfs.inferredDirectionRouteIds ?? []), ...(gtfs.synthesizedDirectionRouteIds ?? [])]);
  const loneByRow = loneStopDepartures(featureStopHeadwaySlots, week.loneGroups, stopTimesByTripId, noDirectionIdRouteIds);
  const rowRunsAtNight = new Map<GeoJsonFeature, boolean>();
  const rowNightStops = new Map<GeoJsonFeature, string[]>();
  // CIV-3928: one row's stop values and row figures. readOnlyPool lets an irregular or span row read the per-stop pool at
  // its own stops (the driver below keeps only that pass's stop values).
  const processStopRow = (feature: GeoJsonFeature, shortName: string, dirId: string, day: string, readOnlyPool: boolean): void => {
    feature.properties.researchFrequentService = { daytime15: false, daytime30: false, extended15: false, extended30: false };
    feature.properties.nightService30 = false;
    feature.properties.nightService60 = false;
    feature.properties.nightService90 = false;
    const gKey = `${shortName}::${dirId}::${day}`;
    // No value, so no cap, without stop data for the direction or when the feed gave the route no
    // direction_id: a synthesized "direction" can be an early and late variant of a one-way loop
    // (Kingston 32: every 30 all day one way, the 04:29-06:17 and 20:15-22:15 trips the other).
    if (stopDepsByGroup.has(gKey) && !gtfs.synthesizedDirectionRouteIds?.has(feature.properties.routeId as string)) {
      feature.properties.directionMiddayWait = directionMiddayWait(gKey);
    }
    const stopMap = stopDepsByGroup.get(gKey);
    if (!stopMap || partialWeekdayFeatures.has(feature)) {
      feature.properties.nightService = false;
      return;
    }
    const featureHeadsign = featureMetricHeadsign(feature);
    const featureRoute = routeById.get(feature.properties.routeId as string);
    const { railFeature, headsignMap, featureShape, shapeMap, ownMetricStopMap } = chooseStopMap({
      feature, shortName, dirId, day, stopMap, featureHeadsign, railRouteIds, stopDepsByHeadsignGroup, stopDepsByShapeGroup,
      featureShapeId, representativeWeekday, weekdayCounts,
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
    const ownMember = readsSharedPool(feature)
      ? sharedPatternKey(feature.properties.routeId as string, featureHeadsign, featureShape)
      : null;
    const ownIsPattern = railFeature ? (headsignMap != null && ownMetricStopMap === headsignMap) : (shapeMap != null && ownMetricStopMap === shapeMap);
    // CIV-3928: an irregular or span row whose headsign is in no shared pool reads the pool read-only at its own stops.
    const readOnlyMember = readOnlyPool && !ownMember && ownIsPattern && !partialWeekdayFeatures.has(feature) && !rushHourOnlyFeatures.has(feature) && readsPoolReadOnly(feature)
      ? sharedPatternKey(feature.properties.routeId as string, featureHeadsign, featureShape)
      : null;
    const readOnlyOwnDeps = readOnlyMember ? stopDepsByReadOnlyMember.get(`${poolKey}::${readOnlyMember}`) : undefined;
    const readOnlySharers = readOnlyMember && readOnlyOwnDeps ? readOnlySharersFor(poolKey, readOnlyMember) : undefined;
    const poolFor = (map: Map<string, number[]>) => ownMember && ownIsPattern && stopDepsBySharedMember.has(`${poolKey}::${ownMember}`)
      ? buildPooledStopMap(map, stopSharersFor(poolKey).get(ownMember), key => stopDepsBySharedMember.get(`${poolKey}::${key}`), childToParent,
        stopDepsBySharedMember.get(`${poolKey}::${ownMember}`))
      : readOnlySharers
        ? buildPooledStopMap(map, readOnlySharers, readOnlyDepsOf(poolKey), childToParent, readOnlyOwnDeps)
        : null;
    let pooled = poolFor(metricStopMap);
    let stopMetricMap: Map<string, number[]> = pooled?.map ?? metricStopMap;
    // Drop-off-only stops of the drawn shape (#879): own stop times all pickup_type 1. Only
    // when the feature reads its own shape map; a headsign or group fallback already pools.
    const dropOffOnlyStops: ReadonlySet<string> = !railFeature && featureShape && shapeMap != null && ownMetricStopMap === shapeMap
      ? new Set([...shapeMap.keys()].filter(stopId => !(boardableStopsByShape.get(`${featureShape}::${day}`)?.has(stopId))))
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
      // CIV-5566 option 2: nor a stop a joined run (CIV-4682, CIV-5205) gained past its old split, where the row's trips only arrive. Only
      // there: every other terminal is graded as before (bay pooling CIV-4675, shared stretches, sibling terminals #865).
      const added = gtfs.joinedPastSplit?.[feature.properties.routeId as string];
      // The row's other bay at that station counts as the same stop (the terminal bays the row's trips are pooled across, CIV-4675).
      if (added && arrivalOnlyStops.has(stopId) && added.some(s => s === stopId || (childToParent.get(s) ?? s) === (childToParent.get(stopId) ?? stopId))) return null;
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
    const representativeSequence = isMapless ? (maplessStopSequence.get(feature) ?? []) : [];
    const representativeStopIds = new Set(representativeSequence);
    const metricStopIdSet = new Set([...metricStopMap.keys()].filter(stopId => stopsById.has(stopId)));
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
      : projectStopsOntoShape([...metricStopMap.keys()], stopsById, shapePts).filter(p => p.dev2 <= MAX_STOP_DEV2);
    const nightEndpointStopIds = [...new Set([
      nightShapeStops[0]?.stopId,
      nightShapeStops.at(-1)?.stopId,
    ].filter((id): id is string => id != null))];
    const handoverAt = (stopId: string) => nightHandoverAt(day, stopId, shortName);
    const nextAt = (stopId: string) => nextDaysAt(shortName, dirId, day, stopId);
    feature.properties.nightService30 = hasNightServiceAtShapeEndpoints(
      nightEndpointStopIds,
      metricStopMap,
      stopDepsByGroupNight.get(gKey),
      30,
      handoverAt,
      nextAt,
    );
    feature.properties.nightService60 = hasNightServiceAtShapeEndpoints(
      nightEndpointStopIds,
      metricStopMap,
      stopDepsByGroupNight.get(gKey),
      60,
      handoverAt,
      nextAt,
    );
    // CIV-1329: the 90 tier from the same call as 30 and 60, never a separate count.
    feature.properties.nightService90 = hasNightServiceAtShapeEndpoints(
      nightEndpointStopIds,
      metricStopMap,
      stopDepsByGroupNight.get(gKey),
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
        nightServiceDepartureTimes(stopMap.get(stopId) ?? [], stopDepsByGroupNight.get(gKey)?.get(stopId) ?? []),
      ));
      rowRunsAtNight.set(feature, own.length > 0 && atNight.length * 2 > own.length);
      rowNightStops.set(feature, atNight);
    }

    // Step 1 to the coverage stops: the row's stop values (rowStopValues.ts, CIV-4155). The remapped stop maps go back
    // into this row's own lets, which readStop, stopGrade and the steps below read.
    const rowStopValues = computeRowStopValues({
      feature, shortName, dirId, day, gKey, poolKey, stopMap, featureHeadsign, headsignMap, featureShape, ownMetricStopMap,
      metricStopMap, pooled, stopMetricMap, poolFor, ownMember, ownIsPattern, readOnlySharers, readOnlyOwnDeps, isMapless,
      maplessStopProjection, shapePts, MAX_STOP_DEV2, stopsById, childToParent, rushHourOnlyFeatures, departuresOf, leavesFromOf,
      stopPatternsByKey, stopDepsByGroup, stopDepsBySharedMember, stopDepsByRushMember, sharedPatternKey, readsRushPool,
      stopSharersFor, rushPatternKeys, rushSharersFor, readOnlyDepsOf, loneDepartures: loneByRow.get(feature),
    });
    ({ metricStopMap, pooled, stopMetricMap } = rowStopValues);
    const {
      allStopHw, allStopHwPlain, allStopMiddayHwPlain, allStopPeriodHw, sparseOvernightStopHw, allStopPeriodCoverageHw,
      allStopPeriodMaxGaps, allStopPeriodSustained, allStopHourHw, ownFallbackHw, ownFallbackPeriodHw, thinPoolFallbackPeriodHw,
      platformStations, departureMetricMap, pieceReading, departurePooled, departureValues, loneDepartureValues, ownStopHw, ownStopPeriodHw,
      rushPeriodOverlay, siblingRushOverlay, coverageStops, computeStopValues, arrivalOnlyStops,
    } = rowStopValues;
    // The line readers, the stop-grade tier settle and the published stop grades (rowHeadline.ts, CIV-4156). The stop data
    // publish below writes the grades through the readers' setter, so terminalReadsSibling reads the same value.
    // CIV-4916: on a full line drawn over its short turn, the destination pool is scoped to the stretch both serve, so the
    // short turn's trips join it (OC Transpo 86 weekday to Antares: 38 trips at the short turn's end, not the full line's 11).
    // The stretch is read to the short turn's last stop riders can board: where its trips only drop off there (RTC 82
    // weekday to Lac-Saint-Charles: stop 2772, pickup_type 1), the departures read at that stop are the full line's alone
    // (every 117, not the stretch's 59), so it ends a stop earlier. That last stop is never graded for the tier either.
    const headlineStretch = readStretchOf(headlineStretchEndOf.get(feature), day);
    const stretchEndAt = headlineStretch ? coverageStops.findIndex(p => p.stopId === headlineStretch.end) : -1;
    const lineReaders = makeRowLineReaders({
      feature, shortName, dirId, day, poolKey, featureHeadsign, headsignMap, featureRoute, metricStopMap, ownMetricStopMap,
      stopMetricMap, pooled, platformStations, coverageStops: stretchEndAt >= 0 ? coverageStops.slice(0, stretchEndAt + 1) : coverageStops, allStopHw, allStopPeriodHw, ownFallbackHw, ownFallbackPeriodHw,
      thinPoolFallbackPeriodHw, dropOffOnlyStops, isMapless, maplessStopProjection, stopsById, shapePts, MAX_STOP_DEV2, readStop,
      branchTerminalTimes, branchPoolTrips, getStopTimeIdxByTrip: () => branchIndex().stopTimeIdxByTrip, getTripsByHsKey: () => branchIndex().tripsByHsKey,
      buildBranchIndex: () => { branchIndex(); }, gtfs, childToParent, ownMember, middayMembers, drawnMembers, drawnHeadsigns, stopDepsByHeadsignGroup,
      MIN_POOLED_TIER_DEPARTURES, SIBLING_TERMINAL_MAX_METERS, SIBLING_TERMINAL_MIN_STOPS,
    });
    const { terminalReadTimes, pooledHeadlineTimes, drawnPatternStops, terminalReadsSibling, floorStopsOf } = lineReaders;
    // CIV-3920 (#2138): the night-only test and the published stop data live in stopDataPublish.ts (CIV-4116).
    const nightOnlyLine = isNightOnlyLine({ allStopHw, stopMap, runsNightOnly });
    const stopListHw = stopListHwFor(nightOnlyLine, allStopPeriodHw, allStopHw);
    // CIV-3943: stop values at the stops only the slot's absorbed patterns serve (absorbedStopValues.ts).
    const absorbedStopValues = makeAbsorbedStopValues({
      feature, day, shortName, isMapless, absorbedShapesOf, featureShapeId, stopDepsByShapeRoute, departuresOf, childToParent,
      ownCoverageStopsOf, shortTurnStopsOf, computeStopValues,
    });
    const publishStopData = () => publishStopDataFor({
      feature, isMapless, maplessStopProjection, stopListHw, allStopPeriodHw, stopsById, shapePts, MAX_STOP_DEV2, options, allStopHw, nightOnlyLine,
      departureValues, loneDepartureValues, arrivalOnlyStops, rushPeriodOverlay, siblingRushOverlay, pieceReading, departurePooled, ownMember, childToParent, stopSharersFor,
      poolKey, departureMetricMap, stopDepsBySharedMember, drawnPatternStops, stopGrade, readStop, absorbedStopValues, headsignMap,
      stopDeparturesToward: (stopIds, published) => stopDeparturesToward(gKey, featureMetricHeadsign(feature), stopIds, published),
      setPublishedStopTiers: lineReaders.setPublishedStopTiers,
    });

    // Steps 2-4: the headline and tier, the no-own-stop-values path included (rowHeadline.ts, CIV-4156). Publish runs
    // inside, then Step 4; null where the row ends there (no own stop values, or no stop data published).
    const headline = applyRowHeadline({
      lineReaders, feature, shortName, dirId, day, featureHeadsign, featureRoute, coverageStops, ownStopHw, metricStopMap,
      stopMetricMap, featureBranchTripCount, shapeMap, headsignMap, stopMap, stopDepsByHeadsignGroup, headsignTripStarts,
      withheldOvernightFeatures, publishStopData, isMapless, allStopHw, allStopHwPlain, allStopMiddayHwPlain, ownFallbackHw,
      dropOffOnlyStops, readStop, branchTerminalTimes, branchPoolTimesAt, otherWeekdayPools, nextMorningAt, MIN_POOLED_TIER_DEPARTURES,
      headlineStretch,
    });
    if (!headline) return;
    const { onShape } = headline;

    // Step 5: the row's terminal-stop period, hour and edge values (rowPeriodValues.ts, CIV-4121).
    applyRowPeriodValues({
      feature, shortName, dirId, day, onShape, featureHeadsign, featureMetricHeadsign, stopDepsByHeadsignGroup,
      shapeMap, metricStopMap, stopMetricMap, terminalReadsSibling, terminalReadTimes, pooledHeadlineTimes,
      selectTerminalDepartureTimes, floorStopsOf, servedByFewerTrips: headline.servedByFewerTrips, nextMorningAt, mergedDepartureSpan, allStopHw,
      allStopPeriodHw, ownStopPeriodHw, sparseOvernightStopHw, allStopPeriodCoverageHw, allStopPeriodMaxGaps,
      allStopPeriodSustained, allStopHourHw, ownFallbackPeriodHw, thinPoolFallbackPeriodHw, sparseOvernightBranchHw,
      withheldOvernightFeatures, rowOwnLists,
      firstStopPeriods: firstStopPeriodsFor(options?.firstStopPeriods, shortName),
      // CIV-4465: the row's own trips only (its headsign groups' trip ids), never the feed's.
      endStopFirstDepartures: (terminalStopId) => {
        const tripsByHsKey = branchIndex().tripsByHsKey;
        const keys = new Set([featureHeadsign, featureMetricHeadsign(feature)].filter((h): h is string => !!h)
          .map(h => `${shortName}::${dirId}::${day}::${h}`));
        const tripIds = [...new Set([...keys].flatMap(k => tripsByHsKey.get(k) ?? []))];
        if (tripIds.length === 0) return undefined;
        return rowTripFirstDepartures({
          tripIds, stopId: terminalStopId, stopTimes: gtfs.stopTimes ?? [], stopTimeIdxByTrip: branchIndex().stopTimeIdxByTrip,
          parentOf: id => childToParent.get(id), firstDepartureByTripId, chainedTripEnds,
        });
      },
    });
  };
  // CIV-3928: an irregular or span row in no shared pool runs twice. The pass reading the pool keeps only its stop values
  // (READ_ONLY_POOL_STOP_FIELDS); every other figure (trip counts, row headways, coverage, night, filter values) and every
  // side table comes from the pass on the row's own trips, which runs last. Bee-Line 40 to WCC: 2 own weekday trips, not
  // the 12 its stops' merged lists hold.
  for (const [feature, { shortName, dirId, day }] of featureStopHeadwaySlots) {
    if (!readsPoolReadOnly(feature) || readsSharedPool(feature)) { processStopRow(feature, shortName, dirId, day, false); continue; }
    const props = feature.properties as Record<string, unknown>;
    const before = structuredClone(props);
    processStopRow(feature, shortName, dirId, day, true);
    const pooledStopValues = Object.fromEntries(READ_ONLY_POOL_STOP_FIELDS.filter(k => k in props).map(k => [k, props[k]]));
    for (const k of Object.keys(props)) delete props[k];
    Object.assign(props, before);
    processStopRow(feature, shortName, dirId, day, false);
    for (const k of READ_ONLY_POOL_STOP_FIELDS) {
      if (k in pooledStopValues) props[k] = pooledStopValues[k];
    }
    if (options?.stopValuesOwnDestination) props.stopValuesOwnDestination = true;
  }
  // CIV-4165: each row's first/last boarding over only the trips running its whole line (needs the stopOrder set above).
  applyFullRouteBoardings(featureStopHeadwaySlots, tripStartEntriesByGroup, stopTimesByTripId, childToParent);
  // CIV-4537: a trip alone on its pattern that day, at the stops it serves (loneTripStops.ts): the field the lone-only stop row reads.
  applyLoneTripStops(featureStopHeadwaySlots, week.loneGroups, stopTimesByTripId, noDirectionIdRouteIds);

  // CIV-4215: short-turn stop values stay only where no other row of the route already reads the stop (absorbedStopValues.ts).
  dropShortTurnStopsOthersServe(features, shortTurnStopsOf);

  // CIV-3777 (Brampton and TransLink 314 only, CIV-4956; agency config branchLinesUnderNoNumberTrunk): mark the listed routes so the card gives branches their own lines under a no-number trunk.
  markBranchLinesUnderNoNumberTrunk(features, options?.branchLinesUnderNoNumberTrunk);

  // Everything after the row pass (resultAssembly.ts): the closing row steps, the stretch shadow pass, corridors, centre,
  // stops index, running times, feed quality and the result.
  return assembleResult({
    onStatus, gtfs, options, features, routeById, featureStopHeadwaySlots, stretchVisitsByGroup, stopsById, stopDepsByGroup,
    stopDepsByHeadsignGroup, stopDepsBySharedMember, directionMidday899, nightHandoverAt, nextDaysAt, nextMorningAt, featureMetricHeadsign,
    branchIndex, firstDepartureByTripId, lastDepartureByTripId, frequencyTemplateTripIds, rowOwnLists, withheldOvernightFeatures,
    partialWeekdayFeatures, rowNightStops, rowRunsAtNight, sharedPatternKey, featureShapeId, sharedPatternsOf, childToParent, ownCoverageStopsOf,
    shapeFilterForPhase1, week, validation, directionSplit, stopFeatures, stopsMeta, stopTimesByTripId, addOffEndTripsToDayCounts,
  });
}
