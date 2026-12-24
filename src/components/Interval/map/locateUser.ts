import type * as maplibregl from 'maplibre-gl';
import { approximateLocationHint, LOCATION_DENIED, LOCATION_TIMED_OUT, LOCATION_UNAVAILABLE } from '../../../../shared/noticeCopy';
import { moveMapView } from './mapView';
import { apiPath } from '../../../../shared/rules/paths';
import { trackLocate } from '../../../lib/locateCount';

/** Fly the map to the user's location, falling back to an approximate (city-level) fix when the device can't place them. */
export function locateUser(
  map: maplibregl.Map | null,
  onLocate: ((lat: number, lon: number) => void) | undefined,
  showMapHint: (text: string, kind?: 'error' | 'info') => void,
) {
  if (!map) return;
  if (!navigator.geolocation) { trackLocate('failed'); return; }
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      trackLocate('allowed');
      moveMapView(map, 'user-locate', { fly: { center: [coords.longitude, coords.latitude], zoom: 14, duration: 1200 } });
      onLocate?.(coords.latitude, coords.longitude);
    },
    error => {
      // error.code: 1 = PERMISSION_DENIED, 2 = POSITION_UNAVAILABLE, 3 = TIMEOUT.
      // POSITION_UNAVAILABLE/TIMEOUT are usually Wi-Fi-based positioning failing to
      // triangulate anything (Ethernet-only, Wi-Fi off) -- that fails identically for every
      // site on the machine, not just this one, so fall back to an approximate (city-level)
      // fix from Vercel's edge IP-geolocation headers rather than just erroring out. Skip the
      // fallback for PERMISSION_DENIED -- the user explicitly said no, respect that.
      if (error.code === error.PERMISSION_DENIED) {
        trackLocate('refused');
        showMapHint(LOCATION_DENIED, 'error');
        return;
      }
      // CIV-6334: the browser could not place the device; the approximate fix below doesn't change that count.
      trackLocate('failed');
      fetch(apiPath('geo'))
        .then(r => (r.ok ? (r.json() as Promise<{ latitude: number; longitude: number; city?: string | null }>) : null))
        .then((geo: { latitude: number; longitude: number; city?: string | null } | null) => {
          if (!geo) throw new Error('no approximate location');
          moveMapView(map, 'user-locate', { fly: { center: [geo.longitude, geo.latitude], zoom: 10, duration: 1200 } });
          onLocate?.(geo.latitude, geo.longitude);
          showMapHint(approximateLocationHint(geo.city));
        })
        .catch(() => {
          const message = error.code === error.TIMEOUT
            ? LOCATION_TIMED_OUT
            : LOCATION_UNAVAILABLE;
          showMapHint(message, 'error');
        });
    },
    { timeout: 8000 }
  );
}
