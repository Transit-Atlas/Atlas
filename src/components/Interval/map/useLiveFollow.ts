import { useEffect, useRef } from 'react';
import type * as maplibregl from 'maplibre-gl';
import type { LiveVehiclesMapOverlay } from '../../../context/LiveVehiclesMapOverlay';
import type { LiveMotion } from '../../../../shared/liveMotion';
import { cardFramePadding } from './routeFraming';
import { moveMapView } from './mapView';

/**
 * CIV-5301 (Ryan picked 1): Follow keeps the map centred on the vehicle whose card is open, at the very spot the glide
 * draws it (shared liveMotion), clear of the card. It stops when the map is dragged (the overlay's onFollowEnd) and when
 * the card closes (the page clears followVehicle). Returns the per-frame step the vehicle layer calls as it draws.
 */
export function useLiveFollow(
  mapRef: React.RefObject<maplibregl.Map | null>,
  mapLoaded: boolean,
  overlay: LiveVehiclesMapOverlay | null,
  motionRef: React.RefObject<LiveMotion | null>,
): (nowMs: number) => void {
  const follow = overlay?.followVehicle ?? null;
  const key = follow ? `${follow.agencySlug}::${follow.id}` : null;
  const keyRef = useRef(key);
  keyRef.current = key;
  const cardRef = useRef(overlay?.cardRef);
  cardRef.current = overlay?.cardRef;
  const endRef = useRef(overlay?.onFollowEnd);
  endRef.current = overlay?.onFollowEnd;

  const centre = (nowMs: number, duration: number) => {
    const map = mapRef.current;
    const k = keyRef.current;
    const at = map && k ? motionRef.current?.at(k, nowMs) : null;
    if (!map || !at) return;
    moveMapView(map, 'user-follow', { ease: { center: [at[0], at[1]], padding: cardFramePadding(map, cardRef.current?.current), duration } });
  };

  // Starting Follow eases to the vehicle once; after that each drawn frame keeps it centred.
  useEffect(() => {
    if (!mapLoaded || !key) return;
    centre(performance.now(), 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, mapLoaded]);

  // A drag by the person (not the map's own easing) ends Follow.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !key) return;
    const onDrag = (e: { originalEvent?: unknown }) => { if (e.originalEvent) endRef.current?.(); };
    map.on('dragstart', onDrag);
    return () => { map.off('dragstart', onDrag); };
  }, [key, mapLoaded, mapRef]);

  return (nowMs: number) => { if (keyRef.current) centre(nowMs, 0); };
}
