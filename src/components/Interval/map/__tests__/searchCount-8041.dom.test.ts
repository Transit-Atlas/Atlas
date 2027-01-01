// CIV-8041: typing "504" drew one route while the corner still said "105 routes". While a text narrows the lines, the routes drawn are counted.
import { act, renderHook } from '@testing-library/react';
import type * as maplibregl from 'maplibre-gl';
import { describe, expect, it, vi } from 'vitest';
import type { Agency } from '../../../../App';
import { useMapContext } from '../useMapContext';

const agencies = [{ slug: 'ttc', name: 'TTC', region: 'Ontario' }] as Agency[];
const line = (routeId: string, layer = 'routes-layer') => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, layer: { id: layer, paint: { 'line-opacity': 1 } }, properties: { agencySlug: 'ttc', routeId, routeShortName: routeId } });
const setup = (countsSearch: boolean, showMapContext = false) => {
  const on: Record<string, () => void> = {}, drawn = { now: [line('504'), line('501'), line('40')] };
  const map = {
    on: (name: string, run: () => void) => { on[name] = run; }, off: (name: string) => { delete on[name]; }, triggerRepaint: vi.fn(),
    getLayer: () => ({}), getLayoutProperty: () => 'visible', queryRenderedFeatures: () => drawn.now, isStyleLoaded: () => true, areTilesLoaded: () => true, loaded: () => true,
  };
  const ref = { current: map as unknown as maplibregl.Map };
  const hook = renderHook((p: { countsSearch: boolean }) => useMapContext(ref, true, { agencies, showMapContext, countsSearch: p.countsSearch }), { initialProps: { countsSearch } });
  const count = () => (hook.result.current.mapContextMeasured ? hook.result.current.mapContextAgencies.reduce((n, a) => n + a.routeCount, 0) : null);
  return { map, drawn, count, idle: () => act(() => on.idle?.()), search: (is: boolean) => hook.rerender({ countsSearch: is }) };
};

describe('the route count while a text narrows the lines', () => {
  it('is the routes drawn, each once, taken after the map has drawn them', () => {
    const s = setup(true);
    expect(s.count()).toBeNull();
    expect(s.map.triggerRepaint).toHaveBeenCalled();
    s.drawn.now = [line('504'), line('504')];
    s.idle();
    expect(s.count()).toBe(1);
  });
  it('counts a route drawn only by its frequent stretch, and none over an empty map', () => {
    const s = setup(true);
    s.drawn.now = [line('40', 'frequency-qualifying-segments-layer')];
    s.idle();
    expect(s.count()).toBe(1);
    s.drawn.now = [];
    s.idle();
    expect(s.count()).toBe(0);
  });
  it('is given up with the search, and starts again with no count', () => {
    const s = setup(true);
    s.idle();
    expect(s.count()).toBe(3);
    s.search(false);
    expect(s.count()).toBeNull();
    s.search(true);
    expect(s.count()).toBeNull();
  });
  it('measures nothing with no search and no panel, and at once for the panel', () => {
    expect(setup(false).count()).toBeNull();
    expect(setup(false, true).count()).toBe(3);
  });
});
