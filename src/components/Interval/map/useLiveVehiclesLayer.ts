import { useEffect, useRef } from 'react';
import type * as maplibregl from 'maplibre-gl';
import type { MapLibreOverlay } from '@deck.gl/maplibre';
import { useLiveVehiclesMapOverlay } from '../../../context/LiveVehiclesMapOverlay';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { liveVehiclesFingerprint } from '../../../utils/liveVehiclesFingerprint';
import { useColorVision } from '../../../context/ColorVisionContext';
import { getVehicleRgb } from '../../../../shared/colors';
import { vehicleTooltipHtml } from '../../../lib/mapHtml';
import { vehicleHeading, type HeadingInput } from '../../../../shared/liveHeading';
import { cardFramePadding, frameRoute } from './routeFraming';
import { LIVE_VEHICLE_ARROW_EDGE_PX, LIVE_VEHICLE_ARROW_PX, LIVE_VEHICLE_LAYER_IDS, LIVE_VEHICLE_PICK_RADIUS_PX, pickLiveVehicles } from './liveVehiclePick';
import { LIVE_CONTEXT_LAYER_IDS } from './mapLayers';
import { addMapPointerTest, refreshMapPointer } from './mapPointer';
import { focusOpacity } from '../../../utils/routeFocus';
import { buildRouteKey, splitRouteKey } from '../../../../shared/routeKey';
import { liveAgencyDayHour } from '../../../../shared/liveScheduledHeadway';
import { metresPerPixel } from '../../../../shared/geoDistance';
import { MAP_HALO } from '../../../../shared/rules/colours';
import { LiveMotion } from '../../../../shared/liveMotion';
import { useLiveFollow } from './useLiveFollow';
import { prefersReducedMotion } from '../../../utils/reducedMotion';

/** One vehicle's key in the glide (the same id can run on two agencies). */
const motionKey = (v: Pick<LiveVehicle, 'agencySlug' | 'id'>) => `${v.agencySlug}::${v.id}`;

// Kept exported from here for the escape test that imports it.
export { vehicleTooltipHtml };

/**
 * #1813: the arrow a vehicle with a heading is drawn as, pointing up (north) before rotation; a mask, so each layer
 * fills it with its own colour.
 */
const ARROW_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path d="M32 4 L56 58 L32 45 L8 58 Z" fill="${MAP_HALO.light}"/></svg>`;
const ARROW_ATLAS = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ARROW_SVG)}`;
const ARROW_MAPPING = { arrow: { x: 0, y: 0, width: 64, height: 64, mask: true } };
/** A heading the feed actually gives: a number in 0–360. */
export const hasHeading = (v: HeadingInput): boolean => vehicleHeading(v) != null;

/**
 * The Live context lines' filter (CIV-326): the routes with a vehicle on the map, today's shapes only, like the route
 * lines: every day's copy drawn on top of the others stacks a faded line back to full strength. "Today" is each
 * agency's own day (#2060), not the viewer's. Matches nothing with no routes.
 */
export function liveContextFilter(keys: string[], now: Date = new Date()): maplibregl.FilterSpecification {
  if (keys.length === 0) return ['==', ['get', 'agencySlug'], ''] as maplibregl.FilterSpecification;
  return ['any', ...keys.map(k => {
    const { agencySlug, routeId: routeShortName } = splitRouteKey(k);
    const { day } = liveAgencyDayHour(agencySlug, now);
    return ['all', ['==', ['get', 'agencySlug'], agencySlug], ['==', ['get', 'routeShortName'], routeShortName], ['==', ['coalesce', ['get', 'day'], day], day]];
  })] as maplibregl.FilterSpecification;
}

/**
 * Live vehicle map layers: deck.gl is dynamically imported only when Live is
 * active so Frequency Map doesn't pay the deck bundle cost up front.
 */
export function useLiveVehiclesLayer(
  mapRef: React.RefObject<maplibregl.Map | null>,
  deckOverlayRef: React.RefObject<MapLibreOverlay | null>,
  mapLoaded: boolean,
) {
  const { colorVisionFriendly } = useColorVision();
  const colorMode = colorVisionFriendly ? 'friendly' : 'default';
  const { overlay: liveOverlay } = useLiveVehiclesMapOverlay();
  const lastDeckFpRef = useRef('');
  const cardRefRef = useRef(liveOverlay?.cardRef);
  cardRefRef.current = liveOverlay?.cardRef;
  const deckEnsurePromiseRef = useRef<Promise<MapLibreOverlay | null> | null>(null);
  // CIV-5331: every vehicle glides to its newest report (shared liveMotion), drawn frame by frame only while one moves.
  const motionRef = useRef<LiveMotion | null>(null);
  motionRef.current ??= new LiveMotion(prefersReducedMotion() ? 0 : undefined);
  const frameRef = useRef(0);
  const onUpdateRef = useRef<((nowMs: number) => void) | null>(null);
  onUpdateRef.current = useLiveFollow(mapRef, mapLoaded, liveOverlay, motionRef);

  // Lazily attach MapLibreOverlay the first time Live has vehicles to show.
  async function ensureDeckOverlay(): Promise<MapLibreOverlay | null> {
    if (deckOverlayRef.current) return deckOverlayRef.current;
    if (deckEnsurePromiseRef.current) return deckEnsurePromiseRef.current;
    const map = mapRef.current;
    if (!map) return null;

    deckEnsurePromiseRef.current = (async () => {
      const { MapLibreOverlay } = await import('@deck.gl/maplibre');
      if (deckOverlayRef.current) return deckOverlayRef.current;
      if (!mapRef.current) return null;
      const deckOverlay = new MapLibreOverlay({
        interleaved: false,
        layers: [],
      });
      mapRef.current.addControl(deckOverlay as unknown as maplibregl.IControl);
      deckOverlayRef.current = deckOverlay;
      if (import.meta.env.DEV) {
        (window as unknown as { __deckOverlay?: MapLibreOverlay }).__deckOverlay = deckOverlay;
      }
      return deckOverlay;
    })();

    try {
      return await deckEnsurePromiseRef.current;
    } finally {
      deckEnsurePromiseRef.current = null;
    }
  }

  // Live vehicles — GPU-rendered via Deck.gl (dynamic import)
  useEffect(() => {
    if (!mapLoaded) return;

    // Live closed: clear layers if overlay exists; don't load deck just to clear.
    if (!liveOverlay) {
      lastDeckFpRef.current = '';
      if (deckOverlayRef.current) {
        deckOverlayRef.current.setProps({ layers: [] });
      }
      return;
    }

    const vehicles = (liveOverlay.vehicles ?? []).filter(v => v.lat && v.lon);
    const motion = motionRef.current!;
    const startMs = performance.now();
    for (const v of vehicles) motion.report(motionKey(v), [v.lon, v.lat], startMs, v.shapePath);
    motion.keep(new Set(vehicles.map(motionKey)));
    const focusedId = liveOverlay.focusedVehicle?.id ?? null;
    // The shared selection fade: with a route (or one of its directions) picked, every other vehicle steps back.
    // The picked vehicle always stays at full strength, even when its direction is unclear or differs from the
    // direction in view.
    const focus = liveOverlay.focus ?? null;
    const alpha = (v: LiveVehicle) => (v.id === focusedId ? 1 : focusOpacity(v, focus));
    const fp = `${liveVehiclesFingerprint(vehicles)}|${focusedId ?? ''}|${focus ? `${focus.agencySlug}::${focus.routeShortName}::${focus.ids?.join(',') ?? '*'}` : ''}|${colorMode}`;
    if (fp === lastDeckFpRef.current && deckOverlayRef.current && !motion.moving(startMs)) return;

    let cancelled = false;
    (async () => {
      const deck = await ensureDeckOverlay();
      if (cancelled || !deck) return;

      const { IconLayer, ScatterplotLayer } = await import('@deck.gl/layers');
      if (cancelled) return;

      // #1813 (Ryan picked option 1): a vehicle with a heading is an arrow pointing along it, a vehicle without one a plain
      // dot; no route number on either. CIV-2043: the picked vehicle keeps its size and white edge, filled with its
      // colour's darker shade (both palettes' border shade).
      const fill = (v: LiveVehicle) => [...getVehicleRgb(v.status ?? 'no_data', colorMode, v.id === focusedId ? 'border' : 'bg'), Math.round(255 * alpha(v))] as [number, number, number, number];
      const edge = (v: LiveVehicle) => [255, 255, 255, Math.round(200 * alpha(v))] as [number, number, number, number];
      const arrows = vehicles.filter(hasHeading);
      const dots = vehicles.filter(v => !hasHeading(v));
      // deck.gl turns icons anticlockwise; a heading is clockwise from north.
      const angle = (v: LiveVehicle) => -(vehicleHeading(v) ?? 0);
      const layersAt = (frameMs: number) => {
      const position = (v: LiveVehicle) => (motion.at(motionKey(v), frameMs) ?? [v.lon, v.lat]) as [number, number];
      const arrowLayer = (id: string, size: number, getColor: (v: LiveVehicle) => [number, number, number, number], pickable: boolean) => new IconLayer({
        id,
        data: arrows,
        iconAtlas: ARROW_ATLAS,
        iconMapping: ARROW_MAPPING,
        getIcon: () => 'arrow',
        getPosition: position,
        getAngle: angle,
        getSize: size,
        sizeUnits: 'pixels',
        getColor,
        pickable,
        updateTriggers: { getColor: fp, getAngle: fp, data: fp, getPosition: frameMs },
      });

      return [
          new ScatterplotLayer({
            id: 'vehicles-dots',
            data: dots,
            getPosition: position,
            getRadius: 4.5,
            getFillColor: fill,
            stroked: true,
            getLineColor: edge,
            getLineWidth: 1.25,
            lineWidthUnits: 'pixels',
            radiusUnits: 'pixels',
            pickable: true,
            updateTriggers: {
              getFillColor: fp,
              getLineColor: fp,
              data: fp,
              getPosition: frameMs,
            },
          }),
          arrowLayer('vehicles-arrows-edge', LIVE_VEHICLE_ARROW_PX + LIVE_VEHICLE_ARROW_EDGE_PX, edge, false),
          arrowLayer('vehicles-arrows', LIVE_VEHICLE_ARROW_PX, fill, true),
        ];
      };

      lastDeckFpRef.current = fp;
      const draw = () => {
        const now = performance.now();
        deck.setProps({ layers: layersAt(now) });
        if (!cancelled && motion.moving(now)) frameRef.current = requestAnimationFrame(draw);
      };
      cancelAnimationFrame(frameRef.current);
      draw();
      onUpdateRef.current?.(performance.now());
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(frameRef.current);
    };
  // ensureDeckOverlay reads only refs, so a new copy each render changes nothing; listing it would redraw every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveOverlay, mapLoaded, mapRef, deckOverlayRef, colorMode]);

  // Deck.gl's canvas sits above MapLibre; keep it inert always.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const syncPointerEvents = () => {
      for (const el of map.getContainer().querySelectorAll<HTMLElement>('canvas')) {
        if (el.classList.contains('maplibregl-canvas')) continue;
        el.style.pointerEvents = 'none';
      }
    };
    syncPointerEvents();
    const obs = new MutationObserver(syncPointerEvents);
    obs.observe(map.getContainer(), { childList: true, subtree: true });
    return () => obs.disconnect();
  }, [mapLoaded, mapRef, liveOverlay]);

  // Vehicle hover tooltip — manual deck picking driven by MapLibre mouse events.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !liveOverlay) return;

    const container = map.getContainer();
    const tip = document.createElement('div');
    tip.className = 'live-vehicle-tip';
    tip.style.cssText = [
      'position:absolute', 'z-index:30', 'pointer-events:none', 'display:none',
      'background:var(--bg-panel)', 'backdrop-filter:blur(12px)', '-webkit-backdrop-filter:blur(12px)',
      'border-radius:1rem',
      'border:1px solid var(--border-primary)', 'color:var(--text-primary)',
    ].join(';');
    container.appendChild(tip);

    let raf = 0;
    // CIV-5734: a vehicle under the pointer adds the pointer through the map's one cursor (mapPointer.ts); off a vehicle the
    // other layers' tests decide, so this never clears a pointer a route, stop or Studio line set (CIV-5458).
    let overVehicle = false;
    const removePointerTest = addMapPointerTest(map, () => overVehicle);
    const hide = () => {
      tip.style.display = 'none';
      if (overVehicle) { overVehicle = false; refreshMapPointer(map); }
    };
    const onMove = (e: maplibregl.MapMouseEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const deck = deckOverlayRef.current;
        if (!deck) return hide();
        // The hover tip shows within the same reach as a click, so a tip never shows where a click opens nothing (CIV-1117).
        const info = deck.pickObject({ x: e.point.x, y: e.point.y, radius: LIVE_VEHICLE_PICK_RADIUS_PX, layerIds: LIVE_VEHICLE_LAYER_IDS });
        const html = info?.object ? vehicleTooltipHtml(info.object as LiveVehicle, colorMode) : null;
        if (html) {
          tip.innerHTML = html;
          tip.style.left = `${e.point.x + 12}px`;
          tip.style.top = `${e.point.y + 12}px`;
          tip.style.display = 'block';
          if (!overVehicle) { overVehicle = true; refreshMapPointer(map); }
        } else {
          hide();
        }
      });
    };
    map.on('mousemove', onMove);
    const onOut = () => hide();
    map.on('mouseout', onOut);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      map.off('mousemove', onMove);
      map.off('mouseout', onOut);
      removePointerTest();
      tip.remove();
    };
  }, [mapLoaded, mapRef, deckOverlayRef, liveOverlay, colorMode]);

  // Context lines (CIV-326): only the routes that currently have a vehicle in the overlay (so the same
  // filter as the dots), thin and light, under every other route line and the deck dots.
  const contextRoutesKey = liveOverlay
    ? [...new Set((liveOverlay.vehicles ?? []).filter(v => v.agencySlug && v.routeShortName).map(v => buildRouteKey(v.agencySlug, v.routeShortName)))].sort().join('\n')
    : null;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const keys = contextRoutesKey ? contextRoutesKey.split('\n') : [];
    const filter = liveContextFilter(keys);
    for (const id of LIVE_CONTEXT_LAYER_IDS) {
      if (!map.getLayer(id)) continue;
      map.setFilter(id, filter);
      map.setLayoutProperty(id, 'visibility', keys.length > 0 ? 'visible' : 'none');
    }
  }, [contextRoutesKey, mapLoaded, mapRef]);

  // Vehicle clicked in the sidebar list — one fly-to, never zooming out past street level
  useEffect(() => {
    const map = mapRef.current;
    const fly = liveOverlay?.vehicleFly;
    if (!map || !mapLoaded || !fly) return;
    // Only the newest camera request frames the map: when the map finishes loading after a link asked for both the
    // agency's area and then a vehicle, both effects run at once and the area must not win (#1468).
    if (liveOverlay?.focusArea && liveOverlay.focusArea.ts > fly.ts) return;
    frameRoute(map, 'user-pick', [[fly.lon, fly.lat]], { maxZoom: 15, padding: cardFramePadding(map, cardRefRef.current?.current) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveOverlay?.vehicleFly?.ts, mapLoaded, mapRef]);

  // A stop opened from a vehicle card, off screen: framed as a vehicle fly is, clear of the card.
  useEffect(() => {
    const map = mapRef.current;
    const fly = liveOverlay?.stopFly;
    if (!map || !mapLoaded || !fly) return;
    frameRoute(map, 'user-pick', [[fly.lon, fly.lat]], { maxZoom: 15, padding: cardFramePadding(map, cardRefRef.current?.current) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveOverlay?.stopFly?.ts, mapLoaded, mapRef]);

  // Coverage-area fly — live panel requests a jump to an agency's bbox (place list click)
  useEffect(() => {
    const map = mapRef.current;
    const area = liveOverlay?.focusArea;
    if (!map || !mapLoaded || !area) return;
    // A vehicle asked for after this area keeps the camera (#1468).
    if (liveOverlay?.vehicleFly && liveOverlay.vehicleFly.ts >= area.ts) return;
    const [w, s, e, n] = area.bounds;
    frameRoute(map, 'user-pick', [[w, s], [e, n]], { minZoom: area.minZoom ?? 0, padding: cardFramePadding(map, cardRefRef.current?.current) });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveOverlay?.focusArea, mapLoaded, mapRef]);

  // Clicks while Live is open: every vehicle dot under the click goes to Live (an empty click clears the pick list).
  const onMapClickRef = useRef(liveOverlay?.onMapClick);
  onMapClickRef.current = liveOverlay?.onMapClick;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const onClick = (e: maplibregl.MapMouseEvent) => {
      const handler = onMapClickRef.current;
      if (!handler) return;
      const vehicles = pickLiveVehicles(deckOverlayRef.current, e.point);
      const mPerPx = metresPerPixel(e.lngLat.lat, map.getZoom());
      handler([e.lngLat.lng, e.lngLat.lat], vehicles, LIVE_VEHICLE_PICK_RADIUS_PX * mPerPx);
    };
    map.on('click', onClick);
    return () => { map.off('click', onClick); };
  }, [mapLoaded, mapRef, deckOverlayRef]);
}
