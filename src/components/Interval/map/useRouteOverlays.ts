import { useLayoutEffect, useMemo } from 'react';
import type * as maplibregl from 'maplibre-gl';
import type { TimePeriod, HoveredBranch } from '../../../hooks/useIntervalStats';
import type { DayType } from '../../../../shared/dayTypes';
import type { ColorVisionMode } from '../../../../shared/colors';
import { computeFrequencySegmentOverlay } from '../../../../shared/frequencySegments';
import { buildSharedHoverSegments } from '../../../utils/sharedHoverSegments';
import type { FrequentServiceFrequency, FrequentServiceWindow } from '../../../../shared/frequentService';
import type { NightServiceFrequency } from '../../../../shared/nightService';
import { useSectionColourFeatures } from './useSectionColours';
import { useGeoJsonFeaturesSource, useOnDemandSources, useNightServiceLayer, useFrequentServiceLayer } from './useOverlaySources';

type Layers = Record<string, GeoJSON.FeatureCollection>;

/**
 * The GeoJSON overlays drawn over the route lines: the #317 qualifying segments, CIV-152 section colours, on-demand
 * zones and stops, the shared-hover stretch, and the Night Service and Frequent Service lines.
 */
export function useRouteOverlays(
  mapRef: React.RefObject<maplibregl.Map | null>,
  mapLoaded: boolean,
  {
    layers, filteredLayers, mapFilteredLayers, period, day, maxHeadway, colorMode, showRouteLayers, selectedRoute, hoveredBranch,
    nightServiceView, nightServiceFrequency, frequentServiceView, frequentServiceDays, frequentServiceFrequency,
    frequentServiceWindow, selectedModes, onDemandServiceAreaData, onDemandStopData, selectedAgencySlug,
    frequencySegmentOverlayRef,
  }: {
    layers?: Layers;
    filteredLayers?: Layers;
    mapFilteredLayers?: Layers;
    period: TimePeriod;
    day: DayType;
    maxHeadway: number;
    colorMode: ColorVisionMode;
    showRouteLayers: boolean;
    selectedRoute: string | null;
    hoveredBranch: HoveredBranch | null;
    nightServiceView: boolean;
    nightServiceFrequency: NightServiceFrequency;
    frequentServiceView: boolean;
    frequentServiceDays: DayType[];
    frequentServiceFrequency: FrequentServiceFrequency;
    frequentServiceWindow: FrequentServiceWindow;
    selectedModes: Set<number>;
    onDemandServiceAreaData: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>;
    onDemandStopData: GeoJSON.FeatureCollection<GeoJSON.Point>;
    selectedAgencySlug?: string | null;
    frequencySegmentOverlayRef: React.RefObject<{ partialMatches: ReturnType<typeof computeFrequencySegmentOverlay>['partialMatches'] }>;
  },
) {
  // Frequency filter partial-match segments (#317): when a route only qualifies for the active
  // frequency filter because part of its stops meet the threshold (not the whole shape), computed
  // from the real per-agency GeoJSON -- see frequencySegments.ts for why this can't be done with
  // PMTiles filter/paint expressions. Uses `filteredLayers` (already day/agency/mode/hideSpan/
  // live-polling-filtered via passesRouteFilter), not raw `layers` -- otherwise this would draw a
  // qualifying-segment overlay for a day type or agency the user has filtered off the map entirely.
  // Only relevant to the plain Frequency Map view.
  const frequencySegmentOverlay = useMemo(() => {
    // nightServiceView colors routes by a boolean nightService flag, not by headway tier --
    // the #317 overlay is a frequency-filter concept and doesn't apply there.
    if (!showRouteLayers || nightServiceView || frequentServiceView || !filteredLayers) {
      return { segments: [], partialMatches: [], sharedStretchRoutes: [] };
    }
    return computeFrequencySegmentOverlay(filteredLayers, period, maxHeadway, colorMode, layers ?? filteredLayers);
  }, [filteredLayers, layers, period, maxHeadway, showRouteLayers, nightServiceView, frequentServiceView, colorMode]);


  const routeSegmentFeatures = useSectionColourFeatures({
    filteredLayers, mapFilteredLayers, period, day, colorMode, showRouteLayers,
    nightServiceView, frequentServiceView,
  });

  const sharedHoverSegments = useMemo(
    () => buildSharedHoverSegments(layers, selectedRoute, hoveredBranch, day, colorMode),
    [layers, selectedRoute, hoveredBranch, day, colorMode],
  );

  useLayoutEffect(() => {
    frequencySegmentOverlayRef.current = frequencySegmentOverlay;
  }, [frequencySegmentOverlay, frequencySegmentOverlayRef]);

  // Push the qualifying-segment overlay geometry to its GeoJSON source whenever it changes.
  useGeoJsonFeaturesSource(mapRef, mapLoaded, 'frequency-qualifying-segments', frequencySegmentOverlay.segments);
  useGeoJsonFeaturesSource(mapRef, mapLoaded, 'route-segments', routeSegmentFeatures);
  useOnDemandSources(mapRef, mapLoaded, { onDemandServiceAreaData, onDemandStopData, selectedAgencySlug });
  // A combined-row hover is a clipped local overlay, not a full-route branch match.
  useGeoJsonFeaturesSource(mapRef, mapLoaded, 'shared-hover-segments', sharedHoverSegments);
  useNightServiceLayer(mapRef, mapLoaded, { layers, nightServiceView, nightServiceFrequency });
  useFrequentServiceLayer(mapRef, mapLoaded, { layers, frequentServiceView, frequentServiceDays, frequentServiceFrequency, frequentServiceWindow, selectedModes });

  return frequencySegmentOverlay;
}
