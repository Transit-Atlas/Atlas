import { useEffect } from 'react';
import * as maplibregl from 'maplibre-gl';
import { setSourceData } from './setSourceData';
import { FEATURES } from '../../../../shared/config';
import { PART_PERIOD_ROUTES_LAYER } from './routeStyle';

/**
 * Route line visibility: the loaded-GeoJSON route layer (fed `localRouteData`) and the PMTiles
 * route layers, hidden for the Night and Frequent-service modes and when PMTiles has no routes.
 */
export function useRouteLayerVisibility(
  mapRef: React.RefObject<maplibregl.Map | null>,
  mapLoaded: boolean,
  { localRouteData, showRouteLayers, nightServiceView, frequentServiceView, pmtilesRoutesAvailable }: {
    localRouteData: GeoJSON.FeatureCollection;
    showRouteLayers: boolean;
    nightServiceView: boolean;
    frequentServiceView: boolean;
    pmtilesRoutesAvailable: boolean | null;
  },
) {
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const source = map.getSource('local-routes') as maplibregl.GeoJSONSource | undefined;
    if (!source) return;
    setSourceData(source, localRouteData);
    const visibility = showRouteLayers && !nightServiceView && !frequentServiceView ? 'visible' : 'none';
    if (map.getLayer('local-routes-layer')) map.setLayoutProperty('local-routes-layer', 'visibility', visibility);
    if (map.getLayer('local-routes-hit-layer')) map.setLayoutProperty('local-routes-hit-layer', 'visibility', visibility);
  }, [frequentServiceView, localRouteData, mapLoaded, nightServiceView, showRouteLayers, mapRef]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const visibility = showRouteLayers && !frequentServiceView && !nightServiceView && pmtilesRoutesAvailable !== false ? 'visible' : 'none';
    if (map.getLayer('overview-routes-layer')) map.setLayoutProperty('overview-routes-layer', 'visibility', visibility);
    if (map.getLayer('overview-routes-hit-layer')) map.setLayoutProperty('overview-routes-hit-layer', 'visibility', visibility);
    if (map.getLayer('routes-layer')) map.setLayoutProperty('routes-layer', 'visibility', visibility);
    if (map.getLayer('routes-hit-layer')) map.setLayoutProperty('routes-hit-layer', 'visibility', visibility);
    // CIV-4269: the faded part-period lines follow the route lines (FEATURES.partPeriodLines, on in every build since CIV-4910).
    if (map.getLayer(PART_PERIOD_ROUTES_LAYER)) map.setLayoutProperty(PART_PERIOD_ROUTES_LAYER, 'visibility', FEATURES.partPeriodLines ? visibility : 'none');
  }, [frequentServiceView, mapLoaded, nightServiceView, pmtilesRoutesAvailable, showRouteLayers, mapRef]);
}
