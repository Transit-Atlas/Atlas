/**
 * CIV-5855: the shared filter predicate for the map's visible features and filtered layers (useIntervalStats re-exports
 * it), here so the headway-filter audit reads it without importing the app.
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { isLivePollingRoute } from './livePollingConfig';
import { routeFeaturePassesMapFilter } from './routeTileFilter';
import { effectiveMode } from './modes';
import { isHiddenByIrregularFilter, isLimitedService } from './irregularRoutes';

// Shared filter predicate for both visibleFeatures and filteredLayers.
// slug is passed explicitly so the caller can use p.agencySlug (flat array path)
// or the layer key (per-layer iteration path).
export function passesRouteFilter(
  p: ShapeProperties,
  slug: string,
  filters: { maxHeadway: number; agencies: Set<string>; modes: Set<number>; day: string; period?: TimePeriod; hideSpan?: boolean; hideLimitedService?: boolean; livePollingOnly?: boolean; showCorridorBand?: boolean; selectedRoute?: string | null; partPeriodLines?: boolean },
  routesForStop: { slug: string; routeIds: Set<string> } | null,
  // skipFrequency: day/agency/mode/hideSpan/live-polling still apply, but the frequency check
  // does not. Used only to feed the #317 qualifying-segment overlay, which applies the same
  // shared frequency rule itself (computeFrequencySegmentOverlay) before drawing anything.
  options?: { skipFrequency?: boolean },
): boolean {
  const isCorridor = !!p.isCorridor;
  // routesForStop drives stop-card sidebar and map dimming (sibling stopHeadways match)

  // Strip -corridors suffix so corridor layers (keyed as "{slug}-corridors") still pass the agency filter.
  const agencySlug = slug.endsWith('-corridors') ? slug.slice(0, -10) : slug;
  if (filters.agencies.size > 0 && !filters.agencies.has(agencySlug)) return false;
  if (filters.livePollingOnly && p.routeId && !isLivePollingRoute(slug, p.routeShortName)) return false;

  if (isCorridor) {
    // showCorridorBand: Corridors app is open — always pass corridor features through so MapCanvas
    // can render the band; the band uses its own styling and doesn't need the frequency filter.
    // Otherwise corridors never show: the Corridors view is retired, and with it the corridor filter.
    return !!filters.showCorridorBand;
  }

  // A route feature passes exactly when the map draws it (CIV-1135): the map's own route filter expression
  // (buildRouteTileFilter: agency, day, irregular, limited service, mode and the one frequency rule) evaluated on
  // the feature, so the counter and the lines can never disagree. Both directions count (RGRTA 22 dir1 every 15 while
  // dir0 is every 30 is not hidden). skipFrequency drops only the frequency clause (the #317 overlay applies it itself).
  if (p.routeId != null && !isCorridor) {
    return routeFeaturePassesMapFilter(p, {
      agencies: filters.agencies,
      day: filters.day,
      modes: filters.modes,
      period: options?.skipFrequency ? 'all' : filters.period ?? 'all',
      maxHeadway: options?.skipFrequency ? Infinity : filters.maxHeadway,
      hideSpan: filters.hideSpan,
      hideLimitedService: filters.hideLimitedService,
      partPeriodLines: filters.partPeriodLines,
    }, agencySlug);
  }

  // Stops and corridors: their own checks, not the route filter.
  if (filters.modes.size > 0) {
    // On-demand matches booked routes (CIV-1006) as well as the zones.
    const routeModes = [...filters.modes];
    const modeSlug = (p as ShapeProperties).agencySlug ?? agencySlug;
    if (!routeModes.includes(effectiveMode({
      routeType: p.routeType,
      routeLongName: p.routeLongName,
      routeShortName: p.routeShortName,
      agencySlug: modeSlug,
      bookingRequired: (p as ShapeProperties).bookingRequired,
    }))) return false;
  }
  if (p.day !== undefined && p.day !== filters.day) return false;
  if (filters.hideSpan && isHiddenByIrregularFilter(p)) return false;
  if (filters.hideLimitedService && isLimitedService(p)) return false;
  // Stops and other non-route features are not subject to the frequency threshold.
  return true;
}
