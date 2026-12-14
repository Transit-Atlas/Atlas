/**
 * CIV-4157: the result's extras (combined corridors and the feed summary: expiry dates, feed quality, the Live polling
 * sidecar, booked routes and the trips lookup), moved out of process-core.ts unchanged. process-core calls each at the
 * point the code ran inline and keeps every onStatus message itself, so their order is unchanged.
 */
import type { DayType, GtfsData } from '../types/gtfs.js';
import { DAY_TYPES } from '../types/gtfs.js';
import type { GeoJsonFeature } from './geojson-types.js';
import { calculateCorridors } from './transit-logic.js';
import { DEFAULT_CRITERIA } from './defaults.js';
import { clipLineBetweenPositions, clipLineBetweenStops } from './geometry.js';
import { headwayToTier } from './headway-utils.js';
import { calendarBlanketYearEnd, calendarWithTrips, latestAdvertisedServiceDate } from './feedFreshness.js';
import { assessFeedQuality } from '../shared/feedQuality.js';
import { recordedFeedExpiry } from './refreshMeta.js';
import { pipelineRunDateYmd } from './pipelineTimeZone.js';
import { LIVE_POLLING_ROUTES } from '../shared/livePollingConfig.js';
import { computeLivePollingOffsets, computeLiveTripStopTimes } from './live-polling-offsets.js';
import { bookingRequiredRouteIds } from './bookedRoutes.js';
import { tripLastStopId } from './terminalReadings.js';

type GtfsRoute = NonNullable<GtfsData['routes']>[number];
type FeedQualityInput = Parameters<typeof assessFeedQuality>[0];

/**
 * Combined frequency corridors (AI-17): overlapping routes (2+ sharing consecutive stop links)
 * get aggregate headway from the *union* of their departures. Reuse a matching route shape
 * between each shared stop pair so the overlay follows the street instead of drawing a
 * misleading straight stop-to-stop chord.
 * Every feed, rail-only ones included (CIV-2025).
 */
export function buildCorridorFeatures(args: {
  gtfs: GtfsData;
  features: readonly GeoJsonFeature[];
  stopsById: ReadonlyMap<string, { lat: number; lon: number }>;
  routeById: ReadonlyMap<string, GtfsRoute>;
  refDate: Parameters<typeof calculateCorridors>[4];
}): GeoJsonFeature[] {
  const { gtfs, features, stopsById, routeById, refDate } = args;
  const corridorFeatures: GeoJsonFeature[] = [];
  const dayTypes: DayType[] = [...DAY_TYPES];
  for (const d of dayTypes) {
    const dayCfg = DEFAULT_CRITERIA.dayTypes[d];
    if (!dayCfg) continue;
    const corrs = calculateCorridors(gtfs, d, dayCfg.timeWindow.start, dayCfg.timeWindow.end, refDate);
    for (const c of corrs) {
      const from = stopsById.get(c.stopA);
      const to = stopsById.get(c.stopB);
      if (!from || !to) continue;

      const corridorGeometry = features
        .filter(feature =>
          feature.geometry.type === 'LineString' &&
          feature.properties.day === d &&
          c.routeIds.includes(String(feature.properties.routeId)),
        )
        // A route can have multiple branches/shapes close to the same stops. Only use a
        // shape whose serialized stop order contains this exact consecutive link; otherwise
        // projecting the two stops onto an unrelated branch can draw the corridor off-road.
        .filter(feature => {
          const stopOrder = feature.properties.stopOrder as string[] | undefined;
          if (!stopOrder) return false;
          return stopOrder.some((stopId, i) =>
            stopId === c.stopA && stopOrder[i + 1] === c.stopB,
          );
        })
        .map(feature => {
          const stopOrder = feature.properties.stopOrder as string[];
          const stopPositions = feature.properties.stopPositions as number[] | undefined;
          const pairIndex = stopOrder.findIndex((stopId, i) =>
            stopId === c.stopA && stopOrder[i + 1] === c.stopB,
          );
          if (pairIndex < 0) return null;
          if (stopPositions && stopPositions.length === stopOrder.length) {
            return clipLineBetweenPositions(
              feature.geometry.coordinates as number[][],
              stopPositions[pairIndex],
              stopPositions[pairIndex + 1],
            );
          }
          return clipLineBetweenStops(feature.geometry.coordinates as number[][], from, to);
        })
        .find((geometry): geometry is number[][] => geometry != null);
      // A corridor without a matching shaped route is safer to omit than to render as a
      // straight line through places where no vehicle travels.
      if (!corridorGeometry) continue;

      const h = Math.round(c.avgHeadway);
      const shortNames = c.routeIds
        .map((rid: string) => routeById.get(rid)?.route_short_name ?? rid)
        .filter(Boolean);
      corridorFeatures.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: corridorGeometry,
        },
        properties: {
          isCorridor: true,
          corridorId: c.linkId,
          headway: h,
          tier: headwayToTier(h),
          routeIds: c.routeIds,
          corridorShortNames: shortNames,
          day: d,
          reliabilityScore: c.reliabilityScore,
        },
      });
    }
  }
  return corridorFeatures;
}

/** The feed's end dates: feed_info's row, and the served calendar's end with and without feed_info's end. */
export function feedEndDates(gtfs: GtfsData, feedCalendar: GtfsData['calendar'], feedCalendarDates: GtfsData['calendarDates']) {
  const feedInfo = gtfs.feedInfo?.[0];
  // #1768: only services some trip runs on set the feed's end.
  const servedCalendar = calendarWithTrips(feedCalendar ?? [], feedCalendarDates ?? [], (gtfs.trips ?? []).map(trip => trip.service_id));
  const calendarExpiry = latestAdvertisedServiceDate({
    feedInfoEnd: feedInfo?.feed_end_date,
    calendarEnds: servedCalendar.calendar.map(calendar => calendar.end_date),
    calendarDates: servedCalendar.calendarDates,
  });
  const calendarOnlyEnd = latestAdvertisedServiceDate({
    calendarEnds: servedCalendar.calendar.map(calendar => calendar.end_date),
    calendarDates: servedCalendar.calendarDates,
  });
  return { feedInfo, calendarExpiry, calendarOnlyEnd, blanketYearEnd: calendarBlanketYearEnd(servedCalendar.calendar, calendarOnlyEnd) };
}

/** The feed quality summary over the route rows. */
export function resultFeedQuality(args: {
  gtfs: GtfsData;
  routeFeatures: readonly GeoJsonFeature[];
  mismatchFeatures: readonly GeoJsonFeature[];
  routeHeadwayMismatches: number;
  featureShapeId: ReadonlyMap<GeoJsonFeature, string>;
  resumingRoutes: Readonly<Record<string, string>>;
  validation: { errors: FeedQualityInput['validationErrors']; warnings: FeedQualityInput['validationWarnings'] };
  feedInfo: NonNullable<GtfsData['feedInfo']>[number] | undefined;
  calendarExpiry: string | null;
  calendarOnlyEnd: string | null;
}) {
  const { gtfs, routeFeatures, mismatchFeatures, routeHeadwayMismatches, featureShapeId, resumingRoutes, validation, feedInfo, calendarExpiry, calendarOnlyEnd } = args;
  // CIV-533 share rules: the routes each problem touches. A shape counts only when Atlas could not
  // repair it (cut short at an implausible jump, or a detour the repair left in place), and a
  // mismatch only on a main-line row: a tail or variant row is split from the line by design.
  const routeIdsOf = (list: readonly GeoJsonFeature[]) => new Set(list.map(feature => String(feature.properties.routeId)));
  const problemShapeIds = new Set((gtfs.shapeAnomalies ?? [])
    .filter(anomaly => anomaly.truncated || (anomaly.clusteredJumps && !anomaly.repairedClusteredJumps))
    .map(anomaly => anomaly.shapeId));
  const resumeDates = Object.values(resumingRoutes).sort();
  const feedQuality = assessFeedQuality({
    validationErrors: validation.errors,
    validationWarnings: validation.warnings,
    shapeAnomalies: gtfs.shapeAnomalies?.length ?? 0,
    routeHeadwayMismatches,
    featureCount: routeFeatures.length,
    routeCount: routeIdsOf(routeFeatures).size,
    problemShapes: problemShapeIds.size,
    problemShapeRoutes: routeIdsOf(routeFeatures.filter(feature => problemShapeIds.has(featureShapeId.get(feature) ?? ''))).size,
    mismatchRoutes: routeIdsOf(mismatchFeatures.filter(feature => feature.properties.stretchRole !== 'tail' && feature.properties.stretchRole !== 'variant')).size,
    resumesOn: routeFeatures.length === 0 ? resumeDates[0] ?? null : null,
    // Same rule as the registry's lastFeedExpiry, so a stale feed_info end date
    // does not mark a feed whose calendar runs on as expired (#687).
    feedExpiry: recordedFeedExpiry(feedInfo?.feed_end_date ?? null, calendarExpiry, pipelineRunDateYmd(), calendarOnlyEnd), // #1537: the run's Toronto date, not UTC
  });
  return feedQuality;
}

/** Live polling sidecar for an agency with watched Live routes (LIVE_POLLING_ROUTES). */
export function buildLivePollingSidecar(options: { slug?: string } | undefined, gtfs: GtfsData, mainFeatures: readonly GeoJsonFeature[]): Record<string, any> | undefined {
  let livePollingSidecar: Record<string, any> | undefined;
  if (options?.slug) {
    const slug = options.slug;
    const configs = LIVE_POLLING_ROUTES.filter(c => c.slug === slug);
    if (configs.length > 0) {
      livePollingSidecar = {};
      for (const cfg of configs) {
        let headway = cfg.scheduledHeadwayMin;
        let minHw = Infinity;
        for (const f of mainFeatures) {
          const p = f.properties;
          if (p.routeShortName === cfg.displayRouteShortName && p.day === 'Weekday' && p.headway != null) {
            const h = Number(p.headway);
            if (h < minHw) {
              minHw = h;
            }
          }
        }
        if (minHw !== Infinity) {
          headway = minHw;
        }

        const scheduleOffsetMin = computeLivePollingOffsets(gtfs, cfg);
        const tripStopTimes = computeLiveTripStopTimes(gtfs, cfg);

        livePollingSidecar[cfg.displayRouteShortName] = {
          scheduledHeadwayMin: headway,
          scheduleOffsetMin,
          tripStopTimes,
        };
      }
    }
  }
  return livePollingSidecar;
}

/** CIV-1006: routes riders must book ahead read as on-demand (shared/modes.ts) and get the card's booking notice. Returns how many. */
export function markBookedRoutes(gtfs: GtfsData, mainFeatures: readonly GeoJsonFeature[], bookingRequiredRoutes: Parameters<typeof bookingRequiredRouteIds>[1]): number {
  const bookedRouteIds = bookingRequiredRouteIds(gtfs, bookingRequiredRoutes);
  if (bookedRouteIds.size > 0) {
    for (const f of mainFeatures) {
      if (f.properties.stopId == null && bookedRouteIds.has(String(f.properties.routeId))) f.properties.bookingRequired = true;
    }
  }
  return bookedRouteIds.size;
}

// Build trips lookup for live vehicle enrichment (agencies whose GTFS-RT omits directionId/headsign). `e`: the trip's
// last stop id (highest stop_sequence), so Live puts a vehicle under the destination its trip really ends at, whatever
// its headsign says (#1877: TTC 505 "Broadview Ave" trips beside "Broadview").
export function buildTripsLookup(gtfs: GtfsData, stopTimesByTripId: ReadonlyMap<string, GtfsData['stopTimes']>): Record<string, { d: number; h: string | null; e?: string }> {
  const tripsLookup: Record<string, { d: number; h: string | null; e?: string }> = {};
  for (const trip of gtfs.trips ?? []) {
    const h = trip.trip_headsign?.trim() || null;
    const e = tripLastStopId(stopTimesByTripId.get(trip.trip_id));
    tripsLookup[trip.trip_id] = { d: Number(trip.direction_id ?? 0), h, ...(e ? { e } : {}) };
  }
  return tripsLookup;
}
