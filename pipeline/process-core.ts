/**
 * Shared processing core: GTFS zip buffer → GeoJSON string + computed center.
 * Used by process-gtfs.ts (local zip) and refresh.ts (downloaded feeds).
 */
import { type BranchEndOverride } from './branchEnds.js';
import { stopReading } from './drawnStops.js';
import { parseGtfsZip } from './parseGtfs.js';
import { type NoTripPeriodsByRoute } from './noTripPeriods.js';
import type { GtfsData, AnalysisResult, RawRouteDepartures } from '../types/gtfs.js';
import { prefixGtfsIds } from './supplementalIds.js';
import { mergeDirectionSplitRoutes, type DirectionSplit } from './directionSplitRoutes.js';
import { TIER_MAXES } from '../shared/rules/frequency.js';
import { normalizeGtfs, type GtfsPreprocess, type GtfsPreprocessSetting, type GtfsTransformOptions } from './preprocess/run.js';
import { type ConvergingOriginRow, type OriginOwnTripRow } from './convergingOrigins.js';
import { chooseStopMap } from './stopMapChoice.js';
import { validateGtfs, type ValidationReport } from './validation.js';
import { type HeadwayByPeriod } from '../shared/config.js';
import { type DayName, type DayType } from '../types/gtfs.js';
import { buildStopRoutePeriodBits } from './stopRoutePeriods.js';
import { buildStopFeatures } from './stopFeatures.js';
import { createNightReaders } from './nightReaders.js';
import { type FrequencyWindow } from './transit-utils.js';
import { computeTripStartFirst, computeTripStartLast, headwayToTier, headwayToTierOn, nightServiceDepartureTimes, TIER_RANK } from './headway-utils.js';
import { computeRouteBaseFares } from './route-metadata.js';
import { buildStopsMeta } from './stopsMeta.js';
import { projectStopsOntoShape } from './geometry.js';
import type { GeoJsonFeature, StopEntry } from './geojson-types.js';
import { type FeedQuality } from '../shared/feedQuality.js';
import { isPoolablePattern, READ_ONLY_POOL_STOP_FIELDS, readsPoolReadOnly } from './sharedStretch.js';
import { readServiceWeek } from './serviceWeek.js';
import { dropNoLocationStopTimes } from './noLocationStops.js';
import { runFeatureDedupe } from './featureDedupe.js';
import { createSharedPools } from './sharedPools.js';
import { createStopDepIndex, runFrequencyExpansion, runStopTimesPass } from './stopDepartureIndex.js';
import { type BranchReadCorrection } from './branchReadCorrections.js';
import { type EndTailRow } from './endTailRows.js';
import { type QuietTailRow } from './quietTails.js';
import { type MainStretchByVisits } from './mainStretchByVisits.js';
import { type EndSectionRow } from './endSectionRows.js';
import { type DirectionStretches } from './tripSets.js';
import { runsAcrossNightMidpoint } from './stretchNight.js';
import { buildPooledStopMap } from './stopPools.js';
import { nightOnlyLine as isNightOnlyLine, publishStopData as publishStopDataFor, stopListHw as stopListHwFor } from './stopDataPublish.js';
import { NIGHT_GRADES } from '../shared/nightService.js';
import { hasNightServiceAtShapeEndpoints, mergedDepartureSpan, runsNightOnly, scopedTerminalHeadline, selectTerminalDepartureTimes } from './terminalReadings.js';
import { applyRowPeriodValues } from './rowPeriodValues.js';
import { computeRowStopValues } from './rowStopValues.js';
import { applyRowHeadline, makeRowLineReaders } from './rowHeadline.js';
import { createBranchPools } from './branchPools.js';
import { assembleResult } from './resultAssembly.js';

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


export interface ProcessOptions extends GtfsTransformOptions {
  slug?: string;
  /** #1292: per route and direction, the main stretch's reference stop where the middle stop is skipped by the route's own trips. */
  refStopOverrides?: Array<{ routeShortName: string; directionId: number; stopId: string }>;
  /** #1514: named route-periods whose slower branch is read by branch pooling (pipeline/branchReadCorrections.ts). */
  branchReadCorrections?: BranchReadCorrection[];
  /** CIV-3804: route-direction-days whose rows stand for the tail they end on (pipeline/endTailRows.ts). */
  endTailRows?: EndTailRow[];
  /** CIV-4083: side stretches that never count for their route's figure (pipeline/quietTails.ts). */
  quietTails?: QuietTailRow[];
  /** CIV-3808: route directions whose converging origins are judged without the stop-share floor (pipeline/convergingOrigins.ts). */
  convergingOriginRows?: ConvergingOriginRow[];
  /** CIV-3964: route directions whose origin rows each read their own trips in every period, night included (pipeline/convergingOrigins.ts). */
  originOwnTripRows?: OriginOwnTripRow[];
  /** CIV-3812: route-directions whose main stretch is the regular pattern with the most stop visits (pipeline/mainStretchByVisits.ts). */
  mainStretchByVisits?: MainStretchByVisits[];
  /** CIV-3802: route-direction-days whose rows each stand for the section their pattern ends on (pipeline/endSectionRows.ts). */
  endSectionRows?: EndSectionRow[];
  /** Prefix for this feed's route, trip and shape ids (a supplemental feed's `supplementalIdPrefixes` entry). */
  idPrefix?: string;
  /** CIV-1006: force a route's booking-required status by short name, over the pickup_type share rule. */
  bookingRequiredRoutes?: Record<string, boolean>;
  /** #1824: routes (short names) whose timetable runs to the second; their times keep seconds (parseGtfs.ts dropFeedSeconds). */
  secondsRoutes?: string[];
  /** #1719: hand-checked branch ends where a row's stop list stops short of its trips' real end (branchEnds.ts). */
  branchEnds?: BranchEndOverride[];
  /** #2121: publish each row's own departures per period at each of its stops (stopOwnDepartures). */
  ownDeparturesAtStop?: boolean;
  manualBaseFare?: number;
  /**
   * When true, continue after GTFS validation errors (log only).
   * Default false: throw GtfsValidationError so process CLI fails closed.
   * Refresh catches the error and soft-skips the agency.
   */
  force?: boolean;
  /**
   * Analysis-only override used by local comparison audits. Production callers
   * omit this and continue to use the default analysis criteria.
   */
  analysisCriteriaFn?: (raw: RawRouteDepartures[]) => AnalysisResult[];
  /**
   * Explicit reference date (YYYYMMDD) in place of the detected one. Only the History v2 backfill
   * sets it (flag-gated), to re-read a feed at a normal week instead of a holiday-week date. Unset
   * everywhere else, so the picker below is unchanged.
   */
  referenceDate?: string;
  /**
   * Stage 4 of the reference-date plan (CIV-1011): read the week riders face from the run date
   * (readWeekOf / pickRiderWeek) instead of detectReferenceDate. Set by processAgencyFeeds for
   * the live map; History backfills and direct callers keep the old picker. An explicit
   * referenceDate takes precedence; the referenceDateFromRunDate and next-service-dates opt-ins
   * are ignored while it is on (CIV-1101).
   */
  riderWeek?: boolean;
  /** The anchor for riderWeek (YYYYMMDD); serviceAnchor() of the run date when unset. Tests pin it. */
  serviceAnchor?: string;
  /** When Atlas first obtained this file (YYYYMMDD), for the listing-end safeguard (findListingEnd). */
  fileDate?: string | null;
  /**
   * Agency opt-in (Clemson Area Transit, #1040): a pattern whose every trip is a block trip (only
   * first and last stop timed) gets no computed headway. See findBlockTrips in transit-phase1.ts.
   */
  skipBlockTripHeadways?: boolean;
  /** Read-only view of the phase 2 results, for tests and audits. Does not change the output. */
  onAnalysisResults?: (results: readonly AnalysisResult[]) => void;
  /** Tests only (frequency focus step 3): the stretch selector's output beside stopDepsByGroup, for the trip-membership check. */
  onStretches?: (input: { stretches: ReadonlyMap<string, DirectionStretches>; stopDepsByGroup: ReadonlyMap<string, ReadonlyMap<string, readonly number[]>> }) => void;
  /**
   * Read-only view of the feed and the service ids active on each calendar day of the read week,
   * after the near-duplicate drop, for local tools (CIV-1685 vehicles-needed script). Does not change the output.
   */
  /**
   * Reports the service days read. feedCalendar/feedCalendarDates are the feed's own calendar, before the rider week
   * replaces it, so a caller can check the read against what the feed lists (Studio's comparison, #1581).
   */
  onServiceDays?: (input: { gtfs: GtfsData; referenceDate: string; activeServiceIdsByCalendarDay: ReadonlyMap<DayName, ReadonlySet<string>>; feedCalendar?: GtfsData['calendar']; feedCalendarDates?: GtfsData['calendarDates'] }) => void;
}

/** Thrown when validateGtfs reports errors and options.force is not set. */
export class GtfsValidationError extends Error {
  readonly report: ValidationReport;
  constructor(report: ValidationReport) {
    super(`GTFS validation failed with ${report.errors} error(s)`);
    this.name = 'GtfsValidationError';
    this.report = report;
  }
}


export interface ProcessResult {
  geojson: string;
  corridorsGeojson: string; // isCorridor features only, served separately
  stopsJson: string; // JSON: Record<stopId, StopEntry> — for Corridors stop search
  tripsJson: string; // JSON: Record<tripId, {d: directionId, h: headsign|null, e?: last stop id}> for live vehicle enrichment
  stopsMetaJson: string; // JSON: StopsMetaFile — per-stop facts (routes, direction) for external consumers
  /** CIV-3205: JSON Timetable (shared/timetable.ts), the trips between stops the MCP's trip_time and combined_frequency read. Not read by the map. */
  timetableJson: string;
  featureCount: number;
  center: [number, number] | null;
  timezone: string | null;     // agency_timezone from agency.txt (IANA name, e.g. "America/Toronto"), or null if absent
  feedExpiry: string | null;   // feed_end_date from feed_info.txt, or null if absent
  /** Latest service date across feed_info, calendar.txt and added calendar_dates; uncapped. Feed with `feedExpiry` through recordedFeedExpiry() to get the value to store. */
  calendarExpiry: string | null;
  /** Latest service date from calendar.txt and added calendar_dates alone (no feed_info); can only lower the recorded expiry (#1039). */
  calendarOnlyEnd: string | null;
  /**
   * CIV-1011 safeguard: the date most routes stopped being listed with nothing replacing them
   * (findListingEnd); the map then reads the last full listed week. null otherwise, or on the old picker.
   */
  listingEnd: string | null;
  /**
   * CIV-1101 Part B: the reference date this run read (the picked week's, or the old picker's), so
   * History's sidecar records the same week the map was built from instead of picking again.
   */
  referenceDate: string;
  /** Monday of the week the new picker read; null on the old picker. */
  serviceWeekStart: string | null;
  feedVersion: string | null;  // feed_version from feed_info.txt, or null if absent
  livePollingSidecar?: Record<string, any>;
  shapeAnomalies?: import('../types/gtfs.js').ShapeAnomaly[];
  feedQuality: FeedQuality;
  /** CIV-1275: lines the feed published as one route per direction, merged here (#1285); History reads their old keys from the artifact. */
  directionSplits?: DirectionSplit[];
  /** CIV-471: route_id -> the weekday periods it runs no trip at all (noTripPeriods.ts). History writers read it; no map artifact carries it. */
  noTripPeriodsByRoute?: NoTripPeriodsByRoute;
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
  // A supplemental feed whose ids would collide with the main feed's (NJ Transit rail): see supplementalIds.ts.
  if (options?.idPrefix) gtfs = prefixGtfsIds(gtfs, options.idPrefix);
  // CIV-3558: stop times at a stop placed at 0,0 are left out before anything reads them (headsigns from the last stop, directions, shapes, counts) (noLocationStops.ts).
  const noLocation = dropNoLocationStopTimes(gtfs, options?.stopTimeFixes);
  if (noLocation.dropped > 0) {
    onStatus?.(`Left out ${noLocation.dropped} stop time(s) at ${noLocation.stopIds.length} stop(s) placed at 0,0; ${noLocation.oneTripWindows} frequency window(s) kept at one trip (CIV-3558), ${noLocation.movedWindows} moved to the first stop left (#2140).`);
    gtfs = noLocation.gtfs;
  }
  gtfs = normalizeGtfs(gtfs, options, onStatus);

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
    stopDepsByGroup, stopPatternsByKey, stopDepsByHeadsignGroup, stopDepsByShapeGroup, departuresOf, boardableStopsByShape, stopDepsByGroupNight,
    mondayMorningByGroup, stretchVisitsByGroup, stopDepsBySharedMember, stopDepsByRushMember, stopDepsByReadOnlyMember,
    firstDepartureByTripId, lastDepartureByTripId, stopTimesByTripId, chainedTripEnds,
  } = stopDepIndex;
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

  // Feature → the shapeId it was actually built from, so the per-stop headway
  // resolution loop below can pool departures scoped to that exact physical path.
  const featureShapeId = new Map<GeoJsonFeature, string>();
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
    results,
    gtfs,
    options,
    routeById,
    stopsById,
    stopTimesByTripId,
    shapeById,
    headsignDisplayShape,
    headsignDisplayShapeByDay,
    routeDirToHeadsign,
    routeDirToDisplayShape,
    dayPickShapes,
    representativeWeekday,
    weekdayCounts,
    metricHeadsign,
    featureMetricHeadsign,
    routeBaseFares,
    addsToSharedPool,
    readsRushPool,
    maplessStopSequence,
    featureShapeId,
    sparseOvernightBranchHw,
    featureGroupName,
    featureBranchTripCount,
    partialWeekdayFeatures,
    rushHourOnlyFeatures,
    featureStopHeadwaySlots,
    sharedEligibleHeadsigns,
    rushEligibleHeadsigns,
    readOnlyEligibleHeadsigns,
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

  // The stop_times pass (stopDepartureIndex.ts): routes by stop, every stop departure list and twin, and each trip's start.
  // It runs after the feature dedupe has filled the eligible-headsign sets the pool member keys read.
  const { frequencyTemplateTripIds, tripStartsByGroup, lastStartsByGroup, addTripStart } = runStopTimesPass({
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
      maplessStopProjection, shapePts, MAX_STOP_DEV2, stopsById, childToParent, rushHourOnlyFeatures, departuresOf,
      stopPatternsByKey, stopDepsByGroup, stopDepsBySharedMember, stopDepsByRushMember, sharedPatternKey, readsRushPool,
      stopSharersFor, rushPatternKeys, rushSharersFor, readOnlyDepsOf,
    });
    ({ metricStopMap, pooled, stopMetricMap } = rowStopValues);
    const {
      allStopHw, allStopHwPlain, allStopMiddayHwPlain, allStopPeriodHw, sparseOvernightStopHw, allStopPeriodCoverageHw,
      allStopPeriodMaxGaps, allStopPeriodSustained, allStopHourHw, ownFallbackHw, ownFallbackPeriodHw, thinPoolFallbackPeriodHw,
      platformStations, departureMetricMap, pieceReading, departurePooled, departureValues, ownStopHw, ownStopPeriodHw,
      rushPeriodOverlay, siblingRushOverlay, coverageStops,
    } = rowStopValues;
    // The line readers, the stop-grade tier settle and the published stop grades (rowHeadline.ts, CIV-4156). The stop data
    // publish below writes the grades through the readers' setter, so terminalReadsSibling reads the same value.
    const lineReaders = makeRowLineReaders({
      feature, shortName, dirId, day, poolKey, featureHeadsign, headsignMap, featureRoute, metricStopMap, ownMetricStopMap,
      stopMetricMap, pooled, platformStations, coverageStops, allStopHw, allStopPeriodHw, ownFallbackHw, ownFallbackPeriodHw,
      thinPoolFallbackPeriodHw, dropOffOnlyStops, isMapless, maplessStopProjection, stopsById, shapePts, MAX_STOP_DEV2, readStop,
      branchTerminalTimes, branchPoolTrips, getStopTimeIdxByTrip: () => branchIndex().stopTimeIdxByTrip, getTripsByHsKey: () => branchIndex().tripsByHsKey,
      buildBranchIndex: () => { branchIndex(); }, gtfs, childToParent, ownMember, middayMembers, drawnMembers, drawnHeadsigns, stopDepsByHeadsignGroup,
      MIN_POOLED_TIER_DEPARTURES, SIBLING_TERMINAL_MAX_METERS, SIBLING_TERMINAL_MIN_STOPS,
    });
    const { terminalReadTimes, pooledHeadlineTimes, drawnPatternStops, terminalReadsSibling, floorStopsOf, servedByFewerTrips } = lineReaders;
    // CIV-3920 (#2138): the night-only test and the published stop data live in stopDataPublish.ts (CIV-4116).
    const nightOnlyLine = isNightOnlyLine({ allStopHw, stopMap, runsNightOnly });
    const stopListHw = stopListHwFor(nightOnlyLine, allStopPeriodHw, allStopHw);
    const publishStopData = () => publishStopDataFor({
      feature, isMapless, maplessStopProjection, stopListHw, stopsById, shapePts, MAX_STOP_DEV2, options, allStopHw, nightOnlyLine,
      departureValues, rushPeriodOverlay, siblingRushOverlay, pieceReading, departurePooled, ownMember, childToParent, stopSharersFor,
      poolKey, departureMetricMap, stopDepsBySharedMember, drawnPatternStops, stopGrade, readStop, headsignMap,
      setPublishedStopTiers: lineReaders.setPublishedStopTiers,
    });

    // Steps 2-4: the headline and tier, the no-own-stop-values path included (rowHeadline.ts, CIV-4156). Publish runs
    // inside, then Step 4; null where the row ends there (no own stop values, or no stop data published).
    const headline = applyRowHeadline({
      lineReaders, feature, shortName, dirId, day, featureHeadsign, featureRoute, coverageStops, ownStopHw, metricStopMap,
      stopMetricMap, featureBranchTripCount, shapeMap, headsignMap, stopMap, stopDepsByHeadsignGroup, headsignTripStarts,
      withheldOvernightFeatures, publishStopData, isMapless, allStopHw, allStopHwPlain, allStopMiddayHwPlain, ownFallbackHw,
      dropOffOnlyStops, readStop, branchTerminalTimes, branchPoolTimesAt, otherWeekdayPools, nextMorningAt, MIN_POOLED_TIER_DEPARTURES,
    });
    if (!headline) return;
    const { onShape } = headline;

    // Step 5: the row's terminal-stop period, hour and edge values (rowPeriodValues.ts, CIV-4121).
    applyRowPeriodValues({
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
  }

  // Everything after the row pass (resultAssembly.ts): the closing row steps, the stretch shadow pass, corridors, centre,
  // stops index, running times, feed quality and the result.
  return assembleResult({
    onStatus, gtfs, options, features, routeById, featureStopHeadwaySlots, stretchVisitsByGroup, stopsById, stopDepsByGroup,
    stopDepsByHeadsignGroup, stopDepsBySharedMember, directionMidday899, nightHandoverAt, nextDaysAt, featureMetricHeadsign,
    branchIndex, firstDepartureByTripId, lastDepartureByTripId, frequencyTemplateTripIds, rowOwnLists, withheldOvernightFeatures,
    partialWeekdayFeatures, rowNightStops, rowRunsAtNight, sharedPatternKey, featureShapeId, sharedPatternsOf, childToParent,
    shapeFilterForPhase1, week, validation, directionSplit, stopFeatures, stopsMeta, stopTimesByTripId, addOffEndTripsToDayCounts,
  });
}
