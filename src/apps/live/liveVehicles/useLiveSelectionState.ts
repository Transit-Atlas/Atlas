import { useState, useCallback, useRef } from 'react';
import { routeFeatureForShortName } from '../../../../shared/routeKey';
import type { VehicleCardFrom } from './vehicleCardBack';

/** The Live card's picked route, vehicle, pick list and camera requests, and the route lookup built from the layers. */
export function useLiveSelectionState(layers: Record<string, GeoJSON.FeatureCollection>) {
  // Locally-fetched agency GeoJSON (fallback when Interval layers haven't loaded yet)
  const [localLayers, setLocalLayers] = useState<Record<string, GeoJSON.FeatureCollection>>({});
  // One route lookup for the whole card: the agency's shapes, and a route's first shape by short name.
  const routeLayer = useCallback(
    (slug: string): GeoJSON.FeatureCollection | undefined => layers[slug] ?? localLayers[slug],
    [layers, localLayers],
  );
  const routeFeature = useCallback((slug: string, routeShortName: string) => {
    const fc = routeLayer(slug);
    return fc ? routeFeatureForShortName(fc.features, routeShortName) : undefined;
  }, [routeLayer]);
  // The card over the map, so the map frames routes, places and vehicles clear of it.
  const cardRef = useRef<HTMLDivElement>(null);


  // selectedRoute is Live's route key, buildRouteKey(slug, routeShortName) ("ttc::504"): Live keys routes by short name,
  // and this is the value its links carry in ?route=.
  const [selectedRoute, setSelectedRoute] = useState<string | null>(null);
  const selectedRouteRef = useRef(selectedRoute);
  selectedRouteRef.current = selectedRoute;
  const [vehicleFly, setVehicleFly] = useState<{ lat: number; lon: number; ts: number } | null>(null);
  // The vehicle whose card is open, tied to its route so a route change closes it.
  // CIV-5302 (#1660): `from` is the screen the card was opened from, so its back link returns there (vehicleCardBack).
  const [vehicleCard, setVehicleCard] = useState<{ routeKey: string; id: string; from: VehicleCardFrom } | null>(null);
  // Vehicles under a map click on overlapping dots, waiting for the user to pick one.
  const [vehiclePick, setVehiclePick] = useState<string[] | null>(null);
  const [focusedVehicle, setFocusedVehicle] = useState<{ id: string; lat: number; lon: number; ts: number } | null>(null);
  const [focusArea, setFocusArea] = useState<{ bounds: [number, number, number, number]; minZoom?: number; ts: number } | null>(null);
  // A route handed over from the main map (or a link), waiting for its agency to come into view.
  const pendingRouteRef = useRef<string | null>(null);

  return {
    localLayers, setLocalLayers, routeLayer, routeFeature, cardRef,
    selectedRoute, setSelectedRoute, selectedRouteRef,
    vehicleFly, setVehicleFly, vehicleCard, setVehicleCard, vehiclePick, setVehiclePick,
    focusedVehicle, setFocusedVehicle, focusArea, setFocusArea, pendingRouteRef,
  };
}
