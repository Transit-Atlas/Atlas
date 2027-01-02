import { TEXT_ON_DARK, TEXT_ON_LIGHT, mapHalo } from '../../../../shared/rules/colours';
import { NO_READING_COLOUR_VAR, NO_READING_OPACITY } from '../../../styles';
import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { FloatingMapCard, type MapCardAt } from '../../../apps/live/components/MapCard';
import { pageMapHitPriority, topMapHit } from './mapHitTargets';
import { agencyRoutesUnder, ROUTE_LIST_MIN_ZOOM } from './routesUnder';
import { addMapPointerTest } from './mapPointer';
import { stopDotPaint } from './stopStyle';
import { SELECTED_ROUTE_GLOW_WIDTH_PX, pageLineHaloWidth, pageLineOffset, pageLineWidth, cssVarColour, lineWidthPaint } from './routeStyle';
import { DASHED_LINE } from './lineDash';
import { MAP_STEP_LIMITS, mapStep, type MapMeasure, type RouteMapModel } from '../../../apps/live/components/routeMapModel';
import { ensureRouteOnScreen, frameRoute, routeFramePadding } from './routeFraming';
import { FOCUS_DIM_OPACITY } from '../../../utils/routeFocus';
import { usePageMapOverlay, type PageMapOverlay } from '../../../context/PageMapOverlay';
import { moveMapView } from './mapView';


/**
 * A page's drawing on a map it doesn't own (CIV-1828, moved from the Live tool's MapAppMap): with a `segments` layer,
 * each segment between stops drawn along its line and coloured by the chosen measure, with a dot at each stop in the
 * same colour; segments and stops can be clicked and the picked one is marked; one with no value is drawn grey. With a
 * `lines` layer: each line in its own colour, dashed where asked; a line can be clicked. Frames what it draws whenever
 * `frameKey` changes. Its sources and layers carry `prefix` so they never meet the map's own; they are removed when the
 * page closes. Renders the floating card and the hover name; its parent is the map's own box (positioned, map-sized).
 */

const EMPTY_MODEL: RouteMapModel = { directionId: 0, segments: [], stops: [] };

/** A line's colour: a `var(--token)` is read from the page, anything else is used as given. */
const lineColor = (c: string) => { const m = c.match(/^var\((--[^)]+)\)$/); return m ? cssVarColour(m[1]) : c; };
/** The colour of a step: delay colours for the time-based measures, the bunching purples for bunching, grey when not measured. */
function stepColor(measure: MapMeasure, step: 0 | 1 | 2 | null): string {
  if (step == null) return cssVarColour(NO_READING_COLOUR_VAR);
  return cssVarColour(`--strip-${measure === 'bunching' ? 'bunching' : 'delay'}-${step}`);
}

/** The ring round the picked stop: the --text-primary token's colour for the theme (CIV-4868). */
const pickedStopRing = (light: boolean) => (light ? TEXT_ON_LIGHT : TEXT_ON_DARK);

/** CIV-5717: a page line is the picked one (`pk` 1: the open route's, or the highlighted route's) or a network line, faded (`dim` 1) behind a highlight. */
const PICKED: maplibregl.ExpressionSpecification = ['==', ['get', 'pk'], 1];
const DIMMED: maplibregl.ExpressionSpecification = ['==', ['get', 'dim'], 1];
const lineWidth = pageLineWidth(PICKED, DIMMED) as unknown as maplibregl.ExpressionSpecification;
const haloWidth = pageLineHaloWidth(PICKED) as unknown as maplibregl.ExpressionSpecification;
const lineOffset = pageLineOffset(['get', 'off'], PICKED) as unknown as maplibregl.ExpressionSpecification;

const SOURCES = ['lines', 'segments', 'stops', 'heat'] as const;
const LAYERS = ['line', 'line-dash', 'line-sel', 'seg-halo', 'seg', 'seg-nm', 'seg-sel', 'heat', 'heat-dot', 'stp', 'stp-sel'] as const;

interface Props extends PageMapOverlay {
  /** The map to draw on, once its style has loaded; null until then. */
  map: maplibregl.Map | null;
  /** The basemap's theme: the halos and stop dots follow it. */
  light: boolean;
  /** Put before every source and layer id ('page-' on the main map). */
  prefix?: string;
  /** CIV-5994: whether a live vehicle is under the pointer; its click is the vehicle's, never the line's or an empty one. */
  vehicleAt?: (point: { x: number; y: number }) => boolean;
  /** CIV-6108: the opening link carries its own map position: a route open on that load keeps it, unmoved. */
  linkView?: boolean;
}

export default function PageMapLayer({ map, light, prefix = '', vehicleAt, linkView = false, layer, selected, onPick, routeClicks, anchor = null, card = null, centerOn = null, highlightRoute = null, frameKey, padding, frameCard, framedMemory, holdFrame = false, openRouteLines = null, vehicleCardOpen = false }: Props) {
  const id = (name: string) => `${prefix}${name}`;
  const model = layer.kind === 'segments' ? layer.model : EMPTY_MODEL;
  const measure: MapMeasure = layer.kind === 'segments' ? layer.measure : 'late';
  const heat = layer.kind === 'segments' ? layer.heat ?? null : null;
  const lines = layer.kind === 'lines' ? layer.lines : null;
  const frameTo = layer.kind === 'lines' ? layer.frameTo ?? null : null;
  const [ready, setReady] = useState(false);
  // Handlers in refs: a new callback each render would otherwise re-register the map's listeners every time.
  const pick = useRef(onPick);
  pick.current = onPick;
  const routes = useRef(routeClicks);
  routes.current = routeClicks;
  const onVehicle = useRef(vehicleAt);
  onVehicle.current = vehicleAt;
  const latest = useRef({ model, measure, selected, frameKey, padding, heat, lines, holdFrame, frameTo, openRouteLines, vehicleCardOpen });
  latest.current = { model, measure, selected, frameKey, padding, heat, lines, holdFrame, frameTo, openRouteLines, vehicleCardOpen };
  // CIV-6108: the open route last handled here, and the route open on this mount (a positioned link's route:
  // the first render's key, so a route picked later is never mistaken for the link's).
  const routeHandledRef = useRef<string | null>(null);
  const linkRouteKeyRef = useRef<string | null>(openRouteLines?.key ?? null);
  const ownFramed = useRef<string | null>(null);
  const framed = framedMemory ?? ownFramed;
  const [at, setAt] = useState<MapCardAt | null>(null);
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  const place = () => {
    const a = anchorRef.current;
    if (!map || !a) { setAt(null); return; }
    const p = map.project(a);
    setAt({ x: p.x, y: p.y, w: map.getContainer().clientWidth, h: map.getContainer().clientHeight });
  };
  const placeRef = useRef(place);
  placeRef.current = place;
  const latestHl = useRef(highlightRoute);
  latestHl.current = highlightRoute;

  const draw = () => {
    if (!map || !ready) return;
    // Everything it frames with is read from the latest props.
    const { model: m, measure: me, selected: sel, frameKey: key, padding: pad, heat: hp, lines: ln, holdFrame: hold, frameTo: ft, openRouteLines: open, vehicleCardOpen: vehicleOpen } = latest.current;
    const seg = map.getSource(id('segments')) as maplibregl.GeoJSONSource | undefined;
    const stp = map.getSource(id('stops')) as maplibregl.GeoJSONSource | undefined;
    const hs = map.getSource(id('heat')) as maplibregl.GeoJSONSource | undefined;
    const ls = map.getSource(id('lines')) as maplibregl.GeoJSONSource | undefined;
    if (!seg || !stp || !hs || !ls) return;
    ls.setData({
      type: 'FeatureCollection',
      features: (ln ?? []).map(l => ({
        type: 'Feature' as const,
        properties: { id: l.id, label: l.label ?? '', route: l.route ?? '', color: lineColor(l.color), pk: latestHl.current && l.route === latestHl.current ? 1 : 0, dim: latestHl.current && l.route !== latestHl.current ? 1 : 0, op: (l.opacity ?? 1) * (latestHl.current && l.route !== latestHl.current ? FOCUS_DIM_OPACITY : 1), dashed: l.dashed ? 1 : 0, sel: sel?.kind === 'line' && sel.id === l.id ? 1 : 0 },
        geometry: { type: 'LineString' as const, coordinates: l.coordinates },
      })),
    });
    hs.setData({
      type: 'FeatureCollection',
      features: (hp ?? []).map(p => ({
        type: 'Feature' as const,
        properties: { added: p.addedMin, name: p.name, color: stepColor('delayStarts', mapStep('delayStarts', p.addedMin)), dot: m.stops.length ? 0 : 1 },
        geometry: { type: 'Point' as const, coordinates: p.lonLat },
      })),
    });
    // Other routes fade by the map's one fade amount; under Delay starts every line is already at half, so they fade by half of it.
    const segOpacity: maplibregl.ExpressionSpecification = me === 'delayStarts' ? ['case', ['==', ['get', 'dim'], 1], FOCUS_DIM_OPACITY / 2, 0.5] : ['case', ['==', ['get', 'dim'], 1], FOCUS_DIM_OPACITY, 1];
    map.setPaintProperty(id('seg'), 'line-opacity', segOpacity);
    // CIV-5736: a stretch with no reading is faint (NO_READING_OPACITY of the measured lines').
    map.setPaintProperty(id('seg-nm'), 'line-opacity', ['*', NO_READING_OPACITY, segOpacity]);
    seg.setData({
      type: 'FeatureCollection',
      features: m.segments.map(s => ({
        type: 'Feature' as const,
        properties: { from: s.fromStopId, to: s.toStopId, label: s.label ?? '', route: s.route ?? '', off: s.offset ?? 0, sk: s.rank ?? s.step ?? -1, pk: !s.route || (latestHl.current && s.route === latestHl.current) ? 1 : 0, dim: latestHl.current && s.route !== latestHl.current ? 1 : 0, color: s.color ?? stepColor(me, s.step), nm: s.step == null && !s.color ? 1 : 0, sel: sel?.kind === 'segment' && sel.fromStopId === s.fromStopId && sel.toStopId === s.toStopId ? 1 : 0 },
        geometry: { type: 'LineString' as const, coordinates: s.coordinates },
      })),
    });
    stp.setData({
      type: 'FeatureCollection',
      features: m.stops.map(s => ({
        type: 'Feature' as const,
        properties: { id: s.stopId, name: s.name, color: stepColor(me, s.step), sel: sel?.kind === 'stop' && sel.stopId === s.stopId ? 1 : 0 },
        geometry: { type: 'Point' as const, coordinates: s.lonLat },
      })),
    });
    if (!hold && framed.current !== key && (m.stops.length || m.segments.length || ln?.length || ft?.length)) {
      framed.current = key;
      // A lines map with a highlighted route (Studio's picked route, CIV-1731) frames that route's lines alone.
      const hl = latestHl.current;
      const framedLines = ln && hl && ln.some(l => l.route === hl) ? ln.filter(l => l.route === hl) : ln;
      const drawn = [...m.stops.map(s => s.lonLat), ...m.segments.flatMap(s => s.coordinates), ...(framedLines ?? []).flatMap(l => l.coordinates)];
      const points = drawn.length ? drawn : [...(ft ?? [])];
      // The map can sit in a layout whose size changes after the first paint: measure it again before framing.
      map.resize();
      // No padding: the main map's own route framing, clear of the page's sidebar card where it really is.
      const card = frameCard?.current?.getBoundingClientRect();
      frameRoute(map, 'user-pick', points, { maxZoom: 15, duration: 0, padding: pad ?? routeFramePadding(map, 'left', { card }) });
    }
    // CIV-6108 (replaces CIV-5737's never-for-a-route in Studio Live): opening a route moves the map only when
    // the route is not already on screen, by the shared rule (ensureRouteOnScreen); closing one (openRouteLines
    // null) never moves it, and resets the marker so reopening the same route is checked again. A vehicle card
    // open over the new route wins: handled without moving. A positioned link's opened route keeps its position.
    if (!open) routeHandledRef.current = null;
    else if (!hold && routeHandledRef.current !== open.key && open.lines.some(l => l.length)) {
      routeHandledRef.current = open.key;
      const linkKept = linkView && linkRouteKeyRef.current === open.key;
      if (!linkKept && !vehicleOpen) {
        map.resize();
        const card = frameCard?.current?.getBoundingClientRect();
        ensureRouteOnScreen(map, 'user-pick', open.lines, { maxZoom: 15, duration: 0, card, padding: pad ?? routeFramePadding(map, 'left', { card }) });
      }
    }
  };

  // The sources and layers, added once the map is there and removed when the page closes.
  useEffect(() => {
    if (!map) return;
    const halo = mapHalo(light);
    const empty = { type: 'geojson' as const, data: { type: 'FeatureCollection' as const, features: [] } };
    // Static route lines (a `lines` layer), under everything else.
    map.addSource(id('lines'), empty);
    // CIV-2057, CIV-5717 (Ryan: "Why are these route lines so thick?"): the main map's widths, its route lines' for the network
    // and its selected route's for the picked one (pageLineWidth), with no halo, as the main map draws them.
    map.addLayer({ id: id('line'), type: 'line', source: id('lines'), filter: ['==', ['get', 'dashed'], 0], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], ...lineWidthPaint(lineWidth), 'line-opacity': ['get', 'op'] } });
    map.addLayer({ id: id('line-dash'), type: 'line', source: id('lines'), filter: ['==', ['get', 'dashed'], 1], layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], ...lineWidthPaint(lineWidth), 'line-opacity': ['get', 'op'], 'line-dasharray': DASHED_LINE } });
    map.addLayer({ id: id('line-sel'), type: 'line', source: id('lines'), filter: ['==', ['get', 'sel'], 1], layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], ...lineWidthPaint(SELECTED_ROUTE_GLOW_WIDTH_PX), 'line-opacity': 0.35 } });
    map.addSource(id('segments'), empty);
    map.addSource(id('stops'), empty);
    // #1661, CIV-5717: the open route's segments are the main map's picked-route width with its halo (1 px each side); a
    // network's segments (no route open) are the main map's route width with no halo, both directions on one line (CIV-5735).
    map.addLayer({ id: id('seg-halo'), type: 'line', source: id('segments'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': halo, ...lineWidthPaint(haloWidth, lineOffset)} });
    // CIV-5735: drawn under the measured stretches, so a measured direction shows where the other has no figure on one shared line.
    // CIV-5736: a stretch with no figure is plain faint grey (not dashed, CIV-2912's dashes superseded), so it never reads as step 0's grey ("Under 0.5 min").
    map.addLayer({ id: id('seg-nm'), type: 'line', source: id('segments'), filter: ['==', ['get', 'nm'], 1], layout: { 'line-join': 'round', 'line-sort-key': ['get', 'sk'] }, paint: { 'line-color': ['get', 'color'], 'line-opacity': ['*', NO_READING_OPACITY, ['case', ['==', ['get', 'dim'], 1], FOCUS_DIM_OPACITY, 1]], ...lineWidthPaint(lineWidth, lineOffset) } });
    map.addLayer({ id: id('seg'), type: 'line', source: id('segments'), filter: ['==', ['get', 'nm'], 0], layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'sk'] }, paint: { 'line-color': ['get', 'color'], 'line-opacity': ['case', ['==', ['get', 'dim'], 1], FOCUS_DIM_OPACITY, 1], ...lineWidthPaint(lineWidth, lineOffset)} });
    map.addLayer({ id: id('seg-sel'), type: 'line', source: id('segments'), filter: ['==', ['get', 'sel'], 1], layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], ...lineWidthPaint(SELECTED_ROUTE_GLOW_WIDTH_PX), 'line-opacity': 0.35 } });
    // The heat: one soft dot per stop in its own step colour, bigger the more it adds (never summed with its neighbours,
    // so the colour is always the stop's own figure and matches the key). Hottest drawn on top.
    const [, top] = MAP_STEP_LIMITS.delayStarts;
    map.addSource(id('heat'), empty);
    const size = (z: number) => ['interpolate', ['linear'], ['get', 'added'], 0, 2 + z * 0.3, top, 6 + z, top * 4, 9 + z * 1.5];
    map.addLayer({ id: id('heat'), type: 'circle', source: id('heat'), layout: { 'circle-sort-key': ['get', 'added'] }, paint: {
      'circle-color': ['get', 'color'],
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, size(2), 15, size(8)] as unknown as maplibregl.ExpressionSpecification,
      'circle-blur': ['case', ['>=', ['get', 'added'], 0.25], 0.6, 0],
      'circle-opacity': ['case', ['>=', ['get', 'added'], 0.25], 0.85, 0.7],
    } });
    map.addLayer({ id: id('heat-dot'), type: 'circle', source: id('heat'), filter: ['all', ['==', ['get', 'dot'], 1], ['>=', ['get', 'added'], 0.25]], layout: { 'circle-sort-key': ['get', 'added'] }, paint: { 'circle-color': ['get', 'color'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 15, 5], 'circle-stroke-color': halo, 'circle-stroke-width': 1 } });
    map.addLayer({ id: id('stp'), type: 'circle', source: id('stops'), paint: stopDotPaint(light) as unknown as maplibregl.CircleLayerSpecification['paint'] });
    map.addLayer({ id: id('stp-sel'), type: 'circle', source: id('stops'), filter: ['==', ['get', 'sel'], 1], paint: { 'circle-color': ['get', 'color'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 6, 15, 11], 'circle-stroke-color': pickedStopRing(light), 'circle-stroke-width': 2 } });
    setReady(true);

    // CIV-2189: the main map's hit rule (topMapHit) and hover (the cursor alone, no name at the pointer), so the
    // cursor shows exactly where a click picks something.
    const rules = pageMapHitPriority(id);
    const routesUnder = (point: { x: number; y: number }) => (routes.current ? agencyRoutesUnder(map, point, routes.current.agencySlug) : []);
    const onClick = (e: maplibregl.MapMouseEvent) => {
      if (onVehicle.current?.(e.point)) return;
      const hit = topMapHit(map, e.point, rules);
      const f = hit?.features[0];
      if (hit?.kind === 'stop' && f) { pick.current({ kind: 'stop', stopId: String(f.properties?.id) }, (f.geometry as unknown as { coordinates: [number, number] }).coordinates); return; }
      const route = f?.properties?.route ? String(f.properties.route) : undefined;
      const line: MapPick | null = !hit || !f ? null
        : hit.kind === 'segment' ? { kind: 'segment', fromStopId: String(f.properties?.from), toStopId: String(f.properties?.to), route }
        : { kind: 'line', id: String(f.properties?.id), route };
      // CIV-6392: where several routes' lines meet, the page lists them, by the main map's own rule (useMapClick).
      const keys = routesUnder(e.point);
      if (keys.length > 1 && map.getZoom() < ROUTE_LIST_MIN_ZOOM) { moveMapView(map, 'user-zoom', { fly: { center: e.lngLat, zoom: ROUTE_LIST_MIN_ZOOM, duration: 800 } }); return; }
      if (keys.length > 0 && routes.current?.onRoutes(keys, line)) return;
      pick.current(line, line && [e.lngLat.lng, e.lngLat.lat]);
    };
    // CIV-5734: the page's layers add their test to the map's one cursor (mapPointer.ts).
    const removePointerTest = addMapPointerTest(map, point => topMapHit(map, point, rules) != null || routesUnder(point).length > 0);
    // #1748: Escape dismisses the selection like an empty-map click, as on the main map (Interval's Escape handler).
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') pick.current(null, null); };
    window.addEventListener('keydown', onKey);
    const onPlace = () => placeRef.current();
    map.on('click', onClick);
    map.on('move', onPlace);
    map.on('resize', onPlace);
    return () => {
      setReady(false);
      ownFramed.current = null;
      map.off('click', onClick);
      removePointerTest();
      window.removeEventListener('keydown', onKey);
      map.off('move', onPlace);
      map.off('resize', onPlace);
      // The map may already be gone (a page's own map removed with it).
      try {
        for (const l of [...LAYERS].reverse()) if (map.getLayer(id(l))) map.removeLayer(id(l));
        for (const s of SOURCES) if (map.getSource(id(s))) map.removeSource(id(s));
      } catch { /* removed with its map */ }
    };
  }, [map]); // eslint-disable-line react-hooks/exhaustive-deps

  // The basemap's theme changes without a new style: the halos and stop dots follow it.
  useEffect(() => {
    if (!map || !ready) return;
    const halo = mapHalo(light);
    map.setPaintProperty(id('seg-halo'), 'line-color', halo);
    map.setPaintProperty(id('heat-dot'), 'circle-stroke-color', halo);
    map.setPaintProperty(id('stp-sel'), 'circle-stroke-color', pickedStopRing(light));
    for (const [k, v] of Object.entries(stopDotPaint(light))) map.setPaintProperty(id('stp'), k as Parameters<maplibregl.Map['setPaintProperty']>[1], v as unknown as maplibregl.ExpressionSpecification);
  }, [map, ready, light]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(draw, [map, ready, model, measure, selected, frameKey, heat, lines, holdFrame, frameTo, openRouteLines, vehicleCardOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(place, [map, anchor]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(draw, [highlightRoute]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (centerOn && map) moveMapView(map, 'user-pick', { ease: { center: centerOn.lonLat, duration: 300 } }); }, [centerOn?.k]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {at && card && <FloatingMapCard at={at} padding={padding}>{card}</FloatingMapCard>}
    </>
  );
}

/** The page overlay's drawing on the main map (MapCanvas): whatever page has set one (usePageMapOverlay), else nothing. */
export function PageMapOverlayLayer({ map, light, vehicleAt, linkView }: Pick<Props, 'map' | 'light' | 'vehicleAt' | 'linkView'>) {
  const { overlay, onDismiss } = usePageMapOverlay();
  if (!overlay) return null;
  // CIV-5989: an empty click first closes what the page has open (its picked stop or stretch, then its route); with nothing
  // left open it dismisses the page's panel, as on the main map.
  const onPick: PageMapOverlay['onPick'] = (pick, at) => {
    if (!pick && !overlay.selected && !overlay.closeOpen?.()) onDismiss();
    overlay.onPick(pick, at);
  };
  return <PageMapLayer map={map} light={light} vehicleAt={vehicleAt} linkView={linkView} prefix={PAGE_LAYER_PREFIX} {...overlay} onPick={onPick} />;
}

/** The main map's page layers' id prefix, apart from the map's own ids. */
export const PAGE_LAYER_PREFIX = 'page-';
