import { useEffect, useState } from 'react';
import type { Agency } from '../../../App';
import { fetchAgencyGeo } from '../../../lib/agencyGeo';
import { splitRouteKey } from '../../../../shared/routeKey';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import type { RouteLayerFn } from './types';
import { agencyPreviewOnly } from '../../../../shared/agencyShows';

/** Fetch GeoJSON for any visible agency that has live vehicles and isn't loaded yet (shared IDB/LRU path, same as Frequency / Corridors). */
export function useAgencyGeoFetch(
  selectedRoute: string | null,
  vehiclesBySlug: Record<string, LiveVehicle[]>,
  routeLayer: RouteLayerFn,
  agencies: Agency[],
  setLocalLayers: React.Dispatch<React.SetStateAction<Record<string, GeoJSON.FeatureCollection>>>,
) {
  useEffect(() => {
    const slugsNeeded = new Set<string>();
    if (selectedRoute) {
      const { agencySlug: slug } = splitRouteKey(selectedRoute);
      if (slug) slugsNeeded.add(slug);
    }
    for (const slug of Object.keys(vehiclesBySlug)) slugsNeeded.add(slug);
    for (const slug of slugsNeeded) {
      if (routeLayer(slug)) continue;
      const agency = agencies.find(a => a.slug === slug);
      if (!agency) continue;
      fetchAgencyGeo({ slug: agency.slug, name: agency.name, url: agency.url ?? '', previewOnly: agencyPreviewOnly(agency) })
        .then((data: GeoJSON.FeatureCollection) => setLocalLayers(prev => ({ ...prev, [slug]: data })))
        .catch(() => {});
    }
  }, [selectedRoute, vehiclesBySlug, routeLayer, agencies, setLocalLayers]);
}

/** CIV-2024: the card's Updated row counts up each second while a vehicle card is open. */
export function useCardNowSec(cardClockOn: boolean) {
  const [cardNowSec, setCardNowSec] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (!cardClockOn) return;
    setCardNowSec(Date.now() / 1000);
    const t = setInterval(() => setCardNowSec(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, [cardClockOn]);
  return cardNowSec;
}
