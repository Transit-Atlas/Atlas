/**
 * Everything after the per-row pass (CIV-4106): the closing row steps (origin rows, short-turn variants, off-end trips,
 * worst-direction and night combining), the stretch shadow pass, the combined corridors, the centre, the stops index,
 * the simplified lines, the running times, the feed quality and the ProcessResult. Moved out of process-core.ts with
 * no change to any value or to the order of operations.
 */
import type { GtfsData } from '../types/gtfs.js';
import { closeOriginRows } from './originRows.js';
import { annotateShortTurnVariants } from './shape-selection.js';
import { stampWorstDirectionHeadways, stampRouteIrregularDirection } from './worst-direction.js';
import { combineRowNightDirections } from './terminalReadings.js';
import { runStretchShadowPass, type StretchShadowContext } from './stretchShadowPass.js';
import { markTemporaryRoutes, temporaryLinesByDay } from './temporaryService.js';
import { buildCorridorFeatures, buildTripsLookup, feedEndDates, markBookedRoutes, resultFeedQuality } from './resultExtras.js';
import { buildStopsIndex, type buildStopFeatures } from './stopFeatures.js';
import { simplifyLine } from './geometry.js';
import { computeRunningTimes, runningTimePatternsJson, runningTimesJson, type RunningTimePatterns } from './runningTime.js';
import { timetableWithNights } from './timetable.js';
import { leavingHoursByStop } from './leavingHoursByStop.js';
import { watchedSpeedLegs } from './watchedTripFlags.js';
import { directionSplitsOf, type mergeDirectionSplitRoutes } from './directionSplitRoutes.js';
import { ROUTE_ARTIFACT_SCHEMA_VERSION } from '../shared/artifactSchema.js';
import type { readServiceWeek } from './serviceWeek.js';
import type { buildStopsMeta } from './stopsMeta.js';
import type { StopDepIndex } from './stopDepartureIndex.js';
import { leavesTimesBlank, type ValidationReport } from './validation.js';
import type { GeoJsonFeature } from './geojson-types.js';
import type { ProcessResult } from './process-core.js';
import { readStopTimes } from './stopTimesView.js';
import { signNightsOf, stampStopNightDepartures, type StopNightContext } from './stopNightDepartures.js';

type Week = ReturnType<typeof readServiceWeek>;

/** What the closing steps read from processGtfsBuffer's scope: the shadow pass's inputs (live maps and sets, not copies) and the values the result carries. */
export interface ResultAssemblyContext extends Omit<StretchShadowContext, 'headlineBeforeRiderWait'> {
  onStatus: ((msg: string) => void) | undefined;
  routeById: Parameters<typeof computeRunningTimes>[1];
  shapeFilterForPhase1: Week['shapes']['shapeFilterForPhase1'];
  week: Pick<Week, 'feedCalendar' | 'feedCalendarDates' | 'riderWeek' | 'resumingRoutes' | 'endedRoutes' | 'anchorWeekRoutes' | 'ordinaryService' | 'temporaryService' | 'stopped' | 'stacked' | 'routeLastDates' | 'refDate' | 'activeServiceIdsByCalendarDay' | 'noTripPeriodsByRoute' | 'shapes'>;
  validation: ValidationReport;
  directionSplit: ReturnType<typeof mergeDirectionSplitRoutes>;
  stopFeatures: ReturnType<typeof buildStopFeatures>;
  stopsMeta: ReturnType<typeof buildStopsMeta>;
  stopTimesByTripId: StopDepIndex['stopTimesByTripId'];
  addOffEndTripsToDayCounts: () => void;
  /** CIV-7449: the periods a bus leaves each stop in (buildStopRoutePeriodBits). */
  leavingBits: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** The periods one may leave in at a time the feed leaves blank (the same). */
  uncountedBits: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** CIV-7567: what each destination's overnight buses at a stop are counted by (stopNightDepartures.ts). */
  tripGroupByTripId: StopDepIndex['tripGroupByTripId'];
  absorbedShapesOf: StopNightContext['absorbedShapesOf'];
}

export function assembleResult(ctx: ResultAssemblyContext): ProcessResult {
  const {
    onStatus, gtfs, options, features, routeById, featureStopHeadwaySlots, stopsById, featureShapeId, shapeFilterForPhase1,
    validation, directionSplit, stopFeatures, stopsMeta, stopTimesByTripId, addOffEndTripsToDayCounts,
  } = ctx;
  const { feedCalendar, feedCalendarDates, riderWeek, resumingRoutes, endedRoutes, anchorWeekRoutes, ordinaryService, temporaryService, stopped, stacked, routeLastDates, refDate, activeServiceIdsByCalendarDay, noTripPeriodsByRoute } = ctx.week;
  const shapes = ctx.week.shapes;
  // A day where one origin of a slot is drawn alone gets its plain row back (CIV-221).
  closeOriginRows(features as Array<{ properties: Record<string, unknown> }>, options?.convergingOriginRows, options?.originOwnTripRows);
  annotateShortTurnVariants(features, shapes);
  addOffEndTripsToDayCounts();
  stampWorstDirectionHeadways(features);
  // CIV-1331 review: rows without stretch data are graded one by one above; a route runs through the night only when
  // every direction does (the settled rule: never one direction alone), so combine them here, before any surface reads
  // the row flags (the map overlay, the Night Service index and list, nightRoutesInView). A row keeps a grade only when
  // every direction of its route that day has a row passing it. Stretch rows are graded again below from the
  // route's own every-direction verdict. Routes whose directions the feed did not give (synthesized) are left as rows.
  combineRowNightDirections([...featureStopHeadwaySlots]
    .filter(([feature]) => !gtfs.synthesizedDirectionRouteIds?.has(feature.properties.routeId as string))
    .map(([feature, { shortName, dirId, day }]) => ({ routeDay: `${shortName}::${day}`, dirId, props: feature.properties as Record<string, unknown> })));
  stampRouteIrregularDirection(features);

  // CIV-1204: the headline each row had before the rider wait replaced it. Feed quality's stop-versus-route check
  // measures the feed, so it keeps reading this value (a longer rider wait is not a feed problem).
  const headlineBeforeRiderWait = new Map<GeoJsonFeature, number>();
  runStretchShadowPass({ ...ctx, headlineBeforeRiderWait });

  // Combined frequency corridors (AI-17, resultExtras.ts).
  onStatus?.('Calculating combined corridors...');
  const corridorFeatures = buildCorridorFeatures({ gtfs, features, stopsById, routeById, refDate });

  let center: [number, number] | null = null;
  const allCoords = features.flatMap(f =>
    f.geometry.type === 'LineString' ? f.geometry.coordinates : [f.geometry.coordinates],
  );
  if (allCoords.length > 0) {
    const avgLat = allCoords.reduce((s, c) => s + c[1], 0) / allCoords.length;
    const avgLon = allCoords.reduce((s, c) => s + c[0], 0) / allCoords.length;
    center = [Math.round(avgLat * 10000) / 10000, Math.round(avgLon * 10000) / 10000];
  }

  // Build stops index: only stops that appear in at least one feature's stopOrder.
  const stopsIndex = buildStopsIndex(features, gtfs);

  // Simplify route LineString coordinates (Douglas-Peucker, ~11m tolerance).
  // Reduces file size for dense networks without visible change at typical zoom levels.
  for (const f of features) {
    if (f.geometry.type === 'LineString') {
      f.geometry.coordinates = simplifyLine(f.geometry.coordinates as number[][], 0.0001);
    }
  }

  const { feedInfo, calendarExpiry, calendarOnlyEnd, blanketYearEnd } = feedEndDates(gtfs, feedCalendar, feedCalendarDates);
  const timezone = gtfs.agencies?.[0]?.agency_timezone?.trim() || null;
  // Scheduled running time (CIV-84): card data in its own top-level block of the agency JSON,
  // beside the features, so route features and map tiles are untouched.
  // CIV-3754: each direction's service patterns beside it (runningTimePatterns), for the route card's charts.
  const runningTimePatterns = new Map<string, RunningTimePatterns>();
  const runningTimes = computeRunningTimes(gtfs, routeById, activeServiceIdsByCalendarDay, shapeFilterForPhase1, runningTimePatterns);

  const mainFeatures = [...features, ...stopFeatures];
  const routeFeatures = features.filter(feature =>
    feature.properties.routeShortName != null,
  );
  const mismatchFeatures = routeFeatures.filter(feature => {
    const headway = Number(headlineBeforeRiderWait.get(feature) ?? feature.properties.headway);
    const minStopHeadway = Number(feature.properties.minStopHeadway);
    return Number.isFinite(headway) && Number.isFinite(minStopHeadway) && minStopHeadway > 0 && headway >= minStopHeadway * 1.8;
  });
  const routeHeadwayMismatches = mismatchFeatures.length;
  const feedQuality = resultFeedQuality({ gtfs, routeFeatures, mismatchFeatures, routeHeadwayMismatches, featureShapeId, resumingRoutes, validation, feedInfo, calendarExpiry, calendarOnlyEnd });

  const temporaryLines = markTemporaryRoutes(mainFeatures, temporaryService);
  if (temporaryLines > 0) onStatus?.(`Temporary schedule this week: ${temporaryLines} line(s)`);
  const bookedRouteCount = markBookedRoutes(gtfs, mainFeatures, options?.bookingRequiredRoutes);
  if (bookedRouteCount > 0) onStatus?.(`Booking required: ${bookedRouteCount} route(s)`);

  const tripsLookup = buildTripsLookup(gtfs, stopTimesByTripId);
  const estimatedStops = estimatedStopCounts(gtfs);

  // Read on processing's own week, so an expired feed's timetable is read on the week its map shows.
  const timetable = timetableWithNights(gtfs, { referenceDate: refDate, byDay: activeServiceIdsByCalendarDay, dates: riderWeek?.week.dates }, watchedSpeedLegs(gtfs, options?.slug));
  const signNights = signNightsOf(ctx.tripGroupByTripId);
  const leaving = leavingHoursByStop(timetable, ctx.leavingBits, ctx.childToParent, stopsById, ctx.uncountedBits, signNights);
  stampStopNightDepartures(signNights, { slots: featureStopHeadwaySlots, headsignOf: ctx.featureMetricHeadsign, absorbedShapesOf: ctx.absorbedShapesOf, childToParent: ctx.childToParent });

  return {
    geojson: JSON.stringify({ type: 'FeatureCollection', atlasSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION, features: mainFeatures, runningTimes: runningTimesJson(runningTimes), ...(runningTimePatterns.size ? { runningTimePatterns: runningTimePatternsJson(runningTimePatterns) } : {}), ...(Object.keys(resumingRoutes).length ? { resumingRoutes } : {}), ...(Object.keys(endedRoutes).length ? { endedRoutes } : {}), ...(anchorWeekRoutes.length ? { anchorWeekRoutes } : {}), ...(ordinaryService ? { ordinaryService } : {}), ...(stopped.length ? { stoppedRoutes: stopped } : {}), ...(stacked.length ? { stackedTimetables: stacked } : {}), ...(Object.keys(routeLastDates).length ? { routeLastDates } : {}), ...(gtfs.letterBranchMerges?.length ? { letterBranches: gtfs.letterBranchMerges } : {}) }),
    corridorsGeojson: JSON.stringify({ type: 'FeatureCollection', features: corridorFeatures }),
    stopsJson: JSON.stringify(stopsIndex),
    tripsJson: JSON.stringify(tripsLookup),
    stopsMetaJson: JSON.stringify(stopsMeta),
    timetableJson: JSON.stringify(timetable.published.timetable),
    ...(estimatedStops ? { estimatedStops } : {}),
    leaving,
    featureCount: mainFeatures.length,
    center,
    timezone,
    feedExpiry: feedInfo?.feed_end_date ?? null,
    calendarExpiry,
    calendarOnlyEnd,
    blanketYearEnd,
    listingEnd: riderWeek?.listingEnd?.date ?? null,
    referenceDate: refDate,
    unusualWeek: riderWeek?.unusual ?? null,
    temporaryLines: temporaryLinesByDay(temporaryService),
    serviceWeekStart: riderWeek ? riderWeek.week.weekStart ?? riderWeek.week.dates.Monday ?? null : null,
    feedVersion: feedInfo?.feed_version ?? null,
    shapeAnomalies: gtfs.shapeAnomalies,
    feedQuality,
    blankStopTimes: leavesTimesBlank(validation),
    ...(directionSplit.merged.length > 0 ? { directionSplits: directionSplitsOf(directionSplit.merged) } : {}),
    noTripPeriodsByRoute,
  };
}

/** CIV-6221: each stop with a time Atlas worked out (interpolateUntimedStops), as [estimated stop times, all its stop times]; null when none. */
export function estimatedStopCounts(gtfs: Pick<GtfsData, 'stopTimes'>): Record<string, [number, number]> | null {
  const estimatedAt = new Set<string>();
  for (const st of readStopTimes(gtfs)) if (st.atlasEstimated) estimatedAt.add(st.stop_id);
  if (estimatedAt.size === 0) return null;
  const out: Record<string, [number, number]> = {};
  for (const st of readStopTimes(gtfs)) {
    if (!estimatedAt.has(st.stop_id)) continue;
    const c = (out[st.stop_id] ??= [0, 0]);
    if (st.atlasEstimated) c[0]++;
    c[1]++;
  }
  return out;
}
