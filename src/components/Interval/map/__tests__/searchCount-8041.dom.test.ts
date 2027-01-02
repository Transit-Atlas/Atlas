// CIV-8041: typing "504", or picking it, drew one route while the corner still said "105 routes". The corner counts the routes drawn.
import { act, renderHook } from '@testing-library/react';
import type * as maplibregl from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import type { Agency } from '../../../../App';
import { useMapContext } from '../useMapContext';

const agencies = [{ slug: 'ttc', name: 'TTC', region: 'Ontario' }] as Agency[];
const line = (routeId: string, layer = 'routes-layer') => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, layer: { id: layer, paint: { 'line-opacity': 1 } }, properties: { agencySlug: 'ttc', routeId, routeShortName: routeId } });
const setup = (countsRoutes: boolean, showMapContext = false) => {
  const on: Record<string, () => void> = {}, drawn = { now: [line('504'), line('501'), line('40')], loaded: true };
  const map = {
    on: (name: string, run: () => void) => { on[name] = run; }, off: (name: string) => { delete on[name]; },
    getLayer: () => ({}), getLayoutProperty: () => 'visible', queryRenderedFeatures: () => drawn.now, loaded: () => drawn.loaded,
  };
  const ref = { current: map as unknown as maplibregl.Map };
  const hook = renderHook(() => useMapContext(ref, true, { agencies, showMapContext, countsRoutes }));
  const count = () => (hook.result.current.mapContextMeasured ? hook.result.current.mapContextAgencies.reduce((n, a) => n + a.routeCount, 0) : null);
  return { drawn, count, agencies: () => hook.result.current.mapContextAgencies, fire: (name: 'idle' | 'moveend') => act(() => on[name]?.()) };
};

describe('the route count in the corner of the map', () => {
  it.each([
    ['nothing typed', [line('504'), line('501'), line('40')], 3],
    ['"TTC", which every line matches', [line('504'), line('501'), line('40')], 3],
    ['"504", its line in two parts', [line('504'), line('504')], 1],
    ['"9999", which narrows nothing', [line('504'), line('501'), line('40')], 3],
    ['the 504 picked', [line('504', 'selected-route-layer')], 1],
    ['a route drawn only by its frequent stretch', [line('40', 'frequency-qualifying-segments-layer')], 1],
    ['an empty map', [], 0],
  ])('is the routes drawn: %s', (_, lines, routes) => {
    const s = setup(true);
    s.drawn.now = lines;
    s.fire('idle');
    expect(s.count()).toBe(routes);
    s.drawn.now = [line('504'), line('501'), line('40')];
    s.fire('idle');
    expect(s.count()).toBe(3);
  });
  it('keeps the last number while lines are still arriving, so it never climbs', () => {
    const s = setup(true);
    s.drawn.loaded = false;
    s.drawn.now = [line('504')];
    s.fire('moveend');
    expect(s.count()).toBe(3);
    s.drawn.loaded = true;
    s.fire('idle');
    expect(s.count()).toBe(1);
  });
  // An agency whose file or tiles failed is done loading, so the map says it has loaded (Strategy's ruling, January 1).
  it('counts what is drawn without an agency that failed, on first load and after a move', () => {
    const s = setup(true);
    s.drawn.now = [line('504'), line('501')];
    s.fire('idle');
    expect(s.count()).toBe(2);
    s.drawn.now = [line('40')];
    s.fire('moveend');
    expect(s.count()).toBe(1);
  });
  it('draws nothing anew while the same routes are in view', () => {
    const s = setup(true), before = s.agencies();
    s.fire('moveend');
    expect(s.agencies()).toBe(before);
  });
  it('is not taken where nothing shows it, and is for the panel', () => {
    expect(setup(false).count()).toBeNull();
    expect(setup(false, true).count()).toBe(3);
  });
});
