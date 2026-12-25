/**
 * CIV-6693 (Atlas-Internal#2004): in History's year view many drawn lines took no click. Lines on their year's own shape had
 * no click target at all (none of the TTC's 167 in 2016), and today's lines kept today's zoom and frequency gate on the
 * target while being drawn without it (174 of the TTC's 209 overnight).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { addMapLayers } from '../mapLayers';
import { MAP_HIT_PRIORITY } from '../mapHitTargets';
import { ROUTE_LINE_LAYER_FADE, setRouteLayerFade } from '../routeStyle';
import { FOCUS_DIM_OPACITY } from '../../../../utils/routeFocus';
import { agencyFocusShown, routeHitFilter, zoomGateApplies } from '../routeHitFilter';
import { selectedRouteFadeMatch, type SelectedRouteFadeState } from '../selectedRouteFadeMatch';
import { nearestLineHit } from '../nearestLineHit';
import { historyOwnShapeFeatures } from '../useHistoryLayer';
import { historyFeatureKey } from '../../../../../shared/historyYearMap';

const NONE: SelectedRouteFadeState = { historyOverlay: null, selectedRoute: null, hoveredSearchRoute: null, onDemandFocus: null };
const history = (routeShortName = ''): SelectedRouteFadeState => ({ ...NONE, historyOverlay: { slug: 'ttc', routeShortName } });
const all = ['has', 'agencySlug'];
/** Whether a click at this zoom reaches a route whose headway today is `hw` (99999: no service in the period). */
const clickable = (state: SelectedRouteFadeState, hw: number, zoom: number, routeShortName = '102', routeFilter: unknown = all) =>
  featureFilter(routeHitFilter(routeFilter, ['get', 'hw'], state) as never, {} as never).filter({ zoom } as never, { properties: { agencySlug: 'ttc', routeShortName, hw } } as never);

describe('the click target follows what is drawn (CIV-6693)', () => {
  it("History's year view: a line with no service today, or infrequent at a low zoom, takes the click", () => {
    expect(clickable(history(), 99999, 10)).toBe(true);
    expect(clickable(history(), 60, 6)).toBe(true);
    // Still only the lines the year draws.
    expect(clickable(history(), 99999, 10, '102', ['==', ['get', 'routeShortName'], '1'])).toBe(false);
  });
  it('with a History route picked, the rest are faded, not hidden, and still take the click (CIV-6796)', () => {
    for (const route of ['102', '39']) for (const hw of [5, 99999]) expect(clickable(history('102'), hw, 10, route)).toBe(true);
    const painted = new Map<string, unknown>();
    const map = { getLayer: () => ({}), setPaintProperty: (id: string, prop: string, value: unknown) => { painted.set(`${id} ${prop}`, value); } };
    setRouteLayerFade(map as never, selectedRouteFadeMatch(history('102')));
    // No zoom or frequency in the strength: the pick at full, every other line at the shared fade.
    const opacity = painted.get('routes-layer line-opacity');
    expect(opacity).toEqual(['case', selectedRouteFadeMatch(history('102')), 1, FOCUS_DIM_OPACITY]);
  });
  it('the main map keeps its gate: no invisible target over a route with no service (GO 37 at midday)', () => {
    expect(clickable(NONE, 99999, 10)).toBe(false);
    expect(clickable({ ...NONE, selectedRoute: 'ttc::39' }, 99999, 10)).toBe(false);
    expect(clickable(NONE, 5, 10)).toBe(true);
  });
  it('the gate hides lines on the main map and never in History', () => {
    expect([NONE, { ...NONE, selectedRoute: 'ttc::39' }, history(), history('102')].map(zoomGateApplies)).toEqual([true, true, false, false]);
  });
  it('an agency focus is shown for an open History agency with no route picked, and never on the plain map', () => {
    expect([agencyFocusShown(history()), agencyFocusShown(history('102')), agencyFocusShown(NONE)]).toEqual([true, false, false]);
    expect(agencyFocusShown({ ...NONE, focusAgencySlugs: ['ttc'] })).toBe(true);
  });
});

describe('a click opens the line under it (CIV-6693)', () => {
  // Two lines about 5 px apart at zoom 10, both within the 12 px click distance, and a third on the first one's street.
  const line = (id: string, lat: number) => ({ id, geometry: { type: 'LineString' as const, coordinates: [[-79.5, lat], [-79.3, lat]] } });
  const a = line('80', 43.7), b = line('66', 43.703), shared = line('80B', 43.7);
  it('the closest line wins, whatever order the map lists them in', () => {
    for (const hits of [[a, b], [b, a]]) {
      expect(nearestLineHit({ lat: 43.703, lng: -79.4 }, 10, hits).id).toBe('66');
      expect(nearestLineHit({ lat: 43.7, lng: -79.4 }, 10, hits).id).toBe('80');
    }
  });
  it('routes on one street keep the map order, and a line in several parts is read whole', () => {
    expect(nearestLineHit({ lat: 43.7, lng: -79.4 }, 10, [shared, a]).id).toBe('80B');
    const parts = { id: 'parts', geometry: { type: 'MultiLineString' as const, coordinates: [[[-79.5, 44], [-79.3, 44]], b.geometry.coordinates] } };
    expect(nearestLineHit({ lat: 43.703, lng: -79.4 }, 10, [a, parts]).id).toBe('parts');
  });
  it("a year's own line carries the agency and route a click opens, a parent's first feed included", () => {
    const [f, ...rest] = historyOwnShapeFeatures({ slug: 'mta', slugs: ['mta-bus', 'mta-subway'], routeShortName: '', yearRoutes: [
      { routeShortName: 'B1', color: '#111', headway: 10, coordinates: [[0, 0], [1, 1]] }, { routeShortName: 'B2', color: '#222', headway: 10 }] });
    expect(rest).toEqual([]);
    expect([f.properties.agencySlug, historyFeatureKey(f.properties)]).toEqual(['mta-bus', 'B1']);
  });
});

describe('guard: every drawn route line has a click target', () => {
  const layers: { id: string; type: string; source?: string }[] = [];
  addMapLayers(new Proxy({}, {
    get: (_t, name) => name === 'addLayer' ? (l: typeof layers[number]) => { layers.push(l); }
      : name === 'getLayer' ? (id: string) => layers.find(l => l.id === id) : () => undefined,
  }) as unknown as maplibregl.Map, { lightMode: true, colorMode: 'default', highlightRoutes: [] });
  const targets = MAP_HIT_PRIORITY.find(r => r.kind === 'route')!.layers as readonly string[];

  it('each line layer that fades behind a pick shares its source with a layer clicks read', () => {
    const clicked = new Set(layers.filter(l => targets.includes(l.id)).map(l => l.source));
    const drawn = layers.filter(l => ROUTE_LINE_LAYER_FADE[l.id] === 'selected-route-fade');
    expect(drawn.length).toBeGreaterThan(5);
    expect(drawn.filter(l => !clicked.has(l.source)).map(l => l.id)).toEqual([]);
  });
  it('every click-target layer is one clicks read', () => {
    expect(Object.entries(ROUTE_LINE_LAYER_FADE).filter(([, kind]) => kind === 'click-target').map(([id]) => id).filter(id => !targets.includes(id))).toEqual([]);
  });
  it('the paint and the click target read one rule for when the gate is off, and the gate is applied to clicks in one place', () => {
    const styling = readFileSync(join(import.meta.dirname, '../useRouteStyling.ts'), 'utf8');
    expect(styling).toContain('} else if (agencyFocusShown(fadeState)) {');
    expect(styling).toContain('routeHitFilter(routeFilter, gateHeadwayExpr, fadeState)');
    expect(styling).toContain('const headway = zoomGateApplies(fadeState) ? ');
    expect(styling).not.toContain('buildZoomHeadwayGateExpression');
  });
});
