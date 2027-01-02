/**
 * CIV-5643: the route-filter normalising step on its own, so routeHeadwayFilter no longer imports the card model's
 * steadyCardRows (which reads routeHeadwayFilter); the two imported each other.
 */
import type { ShapeProperties } from './cardTypes';
import { nameFirstBuses } from './firstBusEdge';
import { clearOnDemandWaits } from './onDemandRoute.js';
import { forgetRouteFilterTileViews } from './routeHeadwayFilter.js';
import { stampSteadyRowHeadways } from './steadyCardRows';
import { clearTooFewNoStretchPeriods, stampWorstDirectionHeadways } from './worstDirection.js';

type Props = Record<string, unknown>;

/**
 * Bring loaded route features in line with what the PMTiles build writes, so the in-memory and
 * tile decisions read the same inputs: legacy max-gap → coverage fallback, then the route-wide
 * worst-direction stamps. Mirrors pipeline/prepareAgencyRoutesForTiles.ts.
 */
export function normalizeRouteFilterFeatures(features: Array<{ properties?: Props | null }>): void {
  // CIV-8259: before any figure is worked out from them.
  clearOnDemandWaits(features);
  for (const f of features) {
    const props = f.properties;
    if (props && props.periodCoverageHeadway == null && props.maxGapByPeriod != null) {
      props.periodCoverageHeadway = props.maxGapByPeriod;
    }
    if (props) nameFirstBuses(props as unknown as ShapeProperties);
  }
  stampWorstDirectionHeadways(features as Parameters<typeof stampWorstDirectionHeadways>[0]);
  clearTooFewNoStretchPeriods(features as Parameters<typeof clearTooFewNoStretchPeriods>[0]);
  // CIV-3748: steady card rows' own numbers, after the route values they are measured against.
  stampSteadyRowHeadways(features as Parameters<typeof stampSteadyRowHeadways>[0]);
  // The stamp reads the card's model, which caches each line's tile view; drop those so the next read sees the stamp.
  forgetRouteFilterTileViews(features);
}
