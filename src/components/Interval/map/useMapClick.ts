import { useEffect, useLayoutEffect } from 'react';
import type * as maplibregl from 'maplibre-gl';
import type { MapboxOverlay } from '@deck.gl/mapbox';
import { routeKey } from '../../../hooks/useIntervalStats';
import { historyFeatureKey } from '../../../../shared/historyYearMap';
import { buildRouteKey, dedupeRouteKeysByDisplay } from '../../../../shared/routeKey';
import { mapCursorAt, topMapHit } from './mapHitTargets';
import { nearestLineHit } from './nearestLineHit';
import { addMapPointerTest } from './mapPointer';
import { pickLiveVehicles } from './liveVehiclePick';
import { TRANSFER_POINT_SERVICE_TYPE, transferPointStop } from './transferPointStop';
import { moveMapView } from './mapView';

type Ref<T> = React.RefObject<T>;

/** Everything a map click reads. Refs are read at click time; the two functions are this render's. */
interface MapClickContext {
  mapRef: Ref<maplibregl.Map | null>;
  pageViewRef: Ref<boolean>;
  deckOverlayRef: Ref<MapboxOverlay | null>;
  selectedRouteRef: Ref<string | null>;
  selectedAgencySlugRef: Ref<string | null | undefined>;
  setSelectedAgencySlugRef: Ref<((slug: string | null) => void) | undefined>;
  setSelectedRouteRef: Ref<React.Dispatch<React.SetStateAction<string | null>>>;
  setSelectedStopRef: Ref<React.Dispatch<React.SetStateAction<string | null>>>;
  setDisambiguationRoutesRef: Ref<(routes: string[] | null) => void>;
  setQueryRef: Ref<((q: string) => void) | undefined>;
  onHistoryRouteClickRef: Ref<((slug: string, routeShortName: string) => void) | undefined>;
  onOnDemandStopClickRef: Ref<((slug: string) => void) | undefined>;
  onOnDemandZoneClickRef: Ref<((selection: { slug: string; zoneId: string }) => void) | undefined>;
  onMapDismissRef: Ref<(() => void) | undefined>;
  resetRoutesLayerDefaultPaint: (map: maplibregl.Map) => void;
  clearMapSelection: () => void;
}

/** Points handleMapClickRef at this render's click handler: stop, then on-demand zone, then route (mapHitTargets.ts). */
export function useMapClickHandler(handleMapClickRef: Ref<(e: maplibregl.MapMouseEvent) => void>, context: MapClickContext) {
  useLayoutEffect(() => {
    const {
      mapRef, pageViewRef, deckOverlayRef, selectedRouteRef, selectedAgencySlugRef, setSelectedAgencySlugRef,
      setSelectedRouteRef, setSelectedStopRef, setDisambiguationRoutesRef, setQueryRef, onHistoryRouteClickRef,
      onOnDemandStopClickRef, onOnDemandZoneClickRef, onMapDismissRef, resetRoutesLayerDefaultPaint, clearMapSelection,
    } = context;
    handleMapClickRef.current = (e: maplibregl.MapMouseEvent) => {
      const map = mapRef.current;
      if (!map) return;
      // A page on the map (Studio) handles its own clicks (PageMapLayer).
      if (pageViewRef.current) return;

      // A Live vehicle dot belongs to Live's own click handler (vehicle card), not the route picker.
      if (pickLiveVehicles(deckOverlayRef.current, e.point).length > 0) return;

      if (selectedAgencySlugRef.current) {
        setSelectedAgencySlugRef.current?.(null);
      }

      // One ordered rule picks what a click means: stop, then on-demand zone, then route (mapHitTargets.ts).
      const hit = topMapHit(map, e.point);
      if (hit?.kind === 'stop') {
        const props = hit.features[0].properties;
        const compositeId = `${props.agencySlug}::${props.stopId}`;
        setSelectedRouteRef.current(null);
        setDisambiguationRoutesRef.current(null);
        if (map.getZoom() < 13) {
          moveMapView(map, 'user-zoom', { fly: { center: e.lngLat, zoom: 13, duration: 800 } });
          return;
        }
        setSelectedStopRef.current(prev => prev === compositeId ? null : compositeId);
        return;
      }

      // A route can cross a zone, but clicking inside the visible zone opens the on-demand service,
      // not whichever route happens to be nearby.
      const serviceAreaHits = hit?.kind === 'serviceArea' ? hit.features : [];
      const serviceAreaSlug = serviceAreaHits[0]?.properties?.agencySlug as string | undefined;
      if (serviceAreaSlug) {
        setSelectedRouteRef.current(null);
        setSelectedStopRef.current(null);
        setDisambiguationRoutesRef.current(null);
        setQueryRef.current?.('');
        if (serviceAreaHits[0]?.layer?.id === 'on-demand-stop-points') {
          // #1071: a transfer point drawn on a fixed stop is that stop: open the stop's card.
          const pointProps = serviceAreaHits[0].properties ?? {};
          const fixedStop = pointProps.serviceType === TRANSFER_POINT_SERVICE_TYPE
            ? transferPointStop(
              { serviceType: pointProps.serviceType, agencySlug: serviceAreaSlug, coordinates: (serviceAreaHits[0].geometry as GeoJSON.Point).coordinates as [number, number] },
              map.querySourceFeatures('atlas-pmtiles', { sourceLayer: 'stops' }).flatMap(f => {
                const c = (f.geometry as GeoJSON.Point).coordinates;
                return f.properties?.stopId != null && f.geometry.type === 'Point'
                  ? [{ agencySlug: String(f.properties.agencySlug), stopId: String(f.properties.stopId), lon: c[0], lat: c[1] }]
                  : [];
              }),
            )
            : null;
          if (fixedStop) {
            setSelectedStopRef.current(`${fixedStop.agencySlug}::${fixedStop.stopId}`);
            return;
          }
          const stopZoneId = serviceAreaHits[0]?.properties?.onDemandZoneId as string | undefined;
          if (stopZoneId) onOnDemandZoneClickRef.current?.({ slug: serviceAreaSlug, zoneId: stopZoneId });
          else onOnDemandStopClickRef.current?.(serviceAreaSlug);
        } else {
          const zoneId = serviceAreaHits[0]?.properties?.onDemandZoneId as string | undefined;
          if (zoneId) onOnDemandZoneClickRef.current?.({ slug: serviceAreaSlug, zoneId });
          // A whole-service click opens the on-demand card itself, not the agency card (#1073).
          else if (onOnDemandStopClickRef.current) onOnDemandStopClickRef.current(serviceAreaSlug);
          else setSelectedAgencySlugRef.current?.(serviceAreaSlug);
        }
        return;
      }

      const routeHits = hit?.kind === 'route' ? hit.features : [];
      if (routeHits.length > 0) {
        const props = routeHits[0].properties;
        const uniqueRouteKeys = dedupeRouteKeysByDisplay(routeHits.map((f: maplibregl.MapGeoJSONFeature) => {
          const p = f.properties;
          return {
            key: routeKey({ ...p, agencySlug: p.agencySlug } as any),
            agencySlug: String(p.agencySlug ?? ''),
            shortName: String(p.routeShortName ?? p.routeId ?? ''),
            longName: p.routeLongName as string | null | undefined,
          };
        }));

        setSelectedStopRef.current(null);
        if (onHistoryRouteClickRef.current) {
          const line = nearestLineHit(e.lngLat, map.getZoom(), routeHits).properties;
          const slug = line.agencySlug as string;
          const rsn = historyFeatureKey(line);
          if (slug && rsn) onHistoryRouteClickRef.current(slug, rsn);
        } else if (uniqueRouteKeys.length > 1) {
          if (map.getZoom() < 11) {
            setDisambiguationRoutesRef.current(null);
            moveMapView(map, 'user-zoom', { fly: { center: e.lngLat, zoom: 11, duration: 800 } });
            return;
          }
          setDisambiguationRoutesRef.current(uniqueRouteKeys);
        } else {
          const key = routeKey({ ...props, agencySlug: props.agencySlug } as any);
          const wasSelected = selectedRouteRef.current === key;
          setSelectedRouteRef.current(prev => prev === key ? null : key);
          setQueryRef.current?.('');
          if (wasSelected) resetRoutesLayerDefaultPaint(map);
        }
        return;
      }

      // CIV-1092: a shared stretch whose routes are all filtered out (corridor mode): the same route card or route list
      // a click on those route lines would open.
      if (hit?.kind === 'corridor') {
        const slug = String(hit.features[0].properties.agencySlug);
        const keys = [...new Set(hit.features.flatMap(f => String(f.properties.routeIds ?? '').split('|').filter(Boolean)))]
          .map(id => buildRouteKey(slug, id));
        setSelectedStopRef.current(null);
        if (keys.length > 1) setDisambiguationRoutesRef.current(keys);
        else if (keys.length === 1) { setSelectedRouteRef.current(keys[0]); setQueryRef.current?.(''); }
        return;
      }

      clearMapSelection();
      onMapDismissRef.current?.();
    };
  });
}

/** The one map click listener (avoids layer preventDefault blocking background deselect) and the pointer cursor. */
export function useMapClickEvents(
  mapRef: Ref<maplibregl.Map | null>,
  mapLoaded: boolean,
  handleMapClickRef: Ref<(e: maplibregl.MapMouseEvent) => void>,
  pageViewRef: Ref<boolean>,
) {
  // Single map click handler — avoids layer preventDefault blocking background deselect.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const onClick = (e: maplibregl.MapMouseEvent) => handleMapClickRef.current(e);
    map.on('click', onClick);
    return () => { map.off('click', onClick); };
  }, [mapLoaded, handleMapClickRef, mapRef]);

  // Pointer cursor wherever a click does something: the click handler's own hit rule.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    // CIV-5734: through the map's one cursor (mapPointer.ts); a page's own layers add their own test while it shows.
    return addMapPointerTest(map, point => !pageViewRef.current && mapCursorAt(map, point) === 'pointer');
  }, [mapLoaded, mapRef, pageViewRef]);
}
