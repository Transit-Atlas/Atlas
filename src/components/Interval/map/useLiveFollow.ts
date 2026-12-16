import { useEffect, useRef } from 'react';
import type * as maplibregl from 'maplibre-gl';
import type { LiveVehiclesMapOverlay } from '../../../context/LiveVehiclesMapOverlay';
import type { LiveMotion } from '../../../../shared/liveMotion';
import { cardFramePadding } from './routeFraming';
import { moveMapView } from './mapView';

/**
 * CIV-5301 (Ryan picked 1): Follow keeps the map centred on the vehicle whose card is open, easing to each new report
 * over the time its glide takes (shared liveMotion), clear of the card. It stops when the map is dragged (the overlay's onFollowEnd) and when
 * the card closes (the page clears followVehicle). Returns the step the vehicle layer calls on each update.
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
  // Set when a drag ends Follow, so the cleanup below leaves that drag alone instead of stopping the map (#1877).
  const endedByDragRef = useRef(false);

  // One camera move per update, timed to the vehicle's glide, so the map moves with it but fires one moveend per poll
  // (a move each frame re-ran the map's moveend readers sixty times a second and overran React's update limit).
  const centre = (nowMs: number) => {
    const map = mapRef.current;
    const k = keyRef.current;
    const t = map && k ? motionRef.current?.target(k, nowMs) : null;
    if (!map || !t) return;
    moveMapView(map, 'user-follow', { ease: { center: [t.at[0], t.at[1]], padding: cardFramePadding(map, cardRef.current?.current), duration: t.leftMs, easing: linear } });
  };

  useEffect(() => {
    if (!mapLoaded || !key) return;
    // Turning Follow on goes to where the vehicle is drawn now, quickly; each update after that moves with its glide.
    const map = mapRef.current;
    const at = map ? motionRef.current?.at(key, performance.now()) : null;
    if (!map || !at) return;
    moveMapView(map, 'user-follow', { ease: { center: [at[0], at[1]], padding: cardFramePadding(map, cardRef.current?.current), duration: FOLLOW_START_MS } });
    // Then on with the rest of its glide.
    const rest = () => centre(performance.now());
    map.once('moveend', rest);
    return () => { map.off('moveend', rest); };    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, mapLoaded]);

  // Follow ending (card closed, button off) stops its camera move at once, so the map never carries on to the
  // vehicle's next report after Follow is off. A drag ending it needs no stop: the drag has already stopped the
  // camera, and map.stop() would reset the running drag and forget where the press started, so the release would
  // read as a click and close the card (#1877).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !key) return;
    return () => {
      if (endedByDragRef.current) { endedByDragRef.current = false; return; }
      map.stop();
    };
  }, [key, mapLoaded, mapRef]);

  // A drag by the person (not the map's own easing) ends Follow.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !key) return;
    const onDrag = (e: { originalEvent?: unknown }) => { if (e.originalEvent) { endedByDragRef.current = true; endRef.current?.(); } };
    map.on('dragstart', onDrag);
    return () => { map.off('dragstart', onDrag); };
  }, [key, mapLoaded, mapRef]);

  return (nowMs: number) => { if (keyRef.current) centre(nowMs); };
}

const linear = (t: number) => t;
/** How fast turning Follow on brings the vehicle to the centre. */
const FOLLOW_START_MS = 400;
