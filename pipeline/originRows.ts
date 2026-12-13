// Origin-row steps of processGtfsBuffer (CIV-4118, split from process-core.ts, CIV-4106). The rules themselves
// live in convergingOrigins.ts; these wrappers only set up what process-core hands them.
import { clearLoneOriginRows, clearOriginRowBorrowedPeriods, convergingOriginKeys, stampOriginRowOwnTrips, labelConvergingOrigins, originLabelOf, type ConvergingOriginRow, type OriginOwnTripRow } from './convergingOrigins.js';
import type { GeoJsonFeature } from './geojson-types.js';

/** Converging origins (TTC 29 northbound) get a route variant so each origin draws its own
 *  row, judged on the same active service sets the rest of the pipeline draws. */
export function labelOriginRowVariants(
  gtfs: Parameters<typeof labelConvergingOrigins>[0],
  activeServiceIdsByCalendarDay: Parameters<typeof labelConvergingOrigins>[1],
  convergingOriginRows: ConvergingOriginRow[] | undefined,
  shapeFilter?: ReadonlyMap<string, ReadonlySet<string>>,
  originOwnTripRows?: OriginOwnTripRow[],
): void {
  const named = convergingOriginKeys(convergingOriginRows);
  // CIV-4853: "Rows Ryan set by name are kept": both named lists stay out of the per-day floor.
  const keepNamed = new Set([...named, ...convergingOriginKeys(originOwnTripRows)]);
  labelConvergingOrigins(gtfs, activeServiceIdsByCalendarDay, { waiveStopShare: named, shapeFilter, keepNamed });
}

export interface MetricHeadsignContext {
  railRouteIds: ReadonlySet<string>;
  originOwnTripDirections: ReadonlySet<string>;
}

export function createMetricHeadsign(ctx: MetricHeadsignContext) {
  const { railRouteIds, originOwnTripDirections } = ctx;
  const metricHeadsign = (routeId: string, headsign: string | null, variant: unknown, dirId?: unknown): string | null => {
    const origin = originLabelOf(variant);
    return headsign && origin && (railRouteIds.has(routeId) || originOwnTripDirections.has(`${routeId}::${String(dirId ?? '0').trim() || '0'}`)) ? `${headsign} ${origin}` : headsign;
  };
  const featureMetricHeadsign = (feature: GeoJsonFeature): string | null =>
    metricHeadsign(feature.properties.routeId as string, feature.properties.headsign as string | null, feature.properties.routeVariant, feature.properties.directionId);
  return { metricHeadsign, featureMetricHeadsign };
}

/** A day where one origin of a slot is drawn alone gets its plain row back (CIV-221). */
export function closeOriginRows(
  features: Array<{ properties: Record<string, unknown> }>,
  convergingOriginRows: ConvergingOriginRow[] | undefined,
  originOwnTripRows?: OriginOwnTripRow[],
): void {
  clearLoneOriginRows(features);
  stampOriginRowOwnTrips(features, convergingOriginKeys(convergingOriginRows));
  // CIV-3964: a named direction's origin rows lose every period value their own trips do not give (night included).
  clearOriginRowBorrowedPeriods(features, convergingOriginKeys(originOwnTripRows));
}
