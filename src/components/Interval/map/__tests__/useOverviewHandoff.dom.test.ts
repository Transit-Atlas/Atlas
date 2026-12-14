import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import { useOverviewHandoff } from '../useOverviewHandoff';
import { ROUTE_DETAIL_MIN_ZOOM } from '../routeStyle';

// CIV-4676 (#1499): routes vanished for 0.5-1 s past zoom 8, the overview stopping before the detailed tiles had loaded.
function fakeMap(zoom: number, loaded: boolean) {
  const handlers: Record<string, ((e?: unknown) => void)[]> = {};
  const ranges: Record<string, [number, number]> = { 'overview-routes-layer': [0, 8], 'routes-layer': [8, 24] };
  const state = { zoom, loaded };
  const map = {
    getLayer: (id: string) => (ranges[id] ? {} : undefined),
    getZoom: () => state.zoom,
    isSourceLoaded: () => state.loaded,
    setLayerZoomRange: (id: string, min: number, max: number) => { ranges[id] = [min, max]; },
    on: (type: string, fn: (e?: unknown) => void) => { (handlers[type] ??= []).push(fn); },
    off: (type: string, fn: (e?: unknown) => void) => { handlers[type] = (handlers[type] ?? []).filter(h => h !== fn); },
  };
  const fire = (type: string, e?: unknown) => (handlers[type] ?? []).forEach(h => h(e));
  /** Which line layer draws at the current zoom. */
  const drawing = () => Object.entries(ranges).filter(([, [min, max]]) => state.zoom >= min && state.zoom < max).map(([id]) => id);
  return { map: map as unknown as maplibregl.Map, state, fire, drawing };
}

describe('the overview-to-detail handover (CIV-4676)', () => {
  it('keeps the overview drawing past the handover until the detailed tiles load, then hands over once', () => {
    const m = fakeMap(5, false);
    renderHook(() => useOverviewHandoff({ current: m.map }, true));
    expect(m.drawing()).toEqual(['overview-routes-layer']);
    m.state.zoom = ROUTE_DETAIL_MIN_ZOOM + 0.3;
    m.fire('zoom');
    expect(m.drawing()).toEqual(['overview-routes-layer']); // was: nothing drawn
    m.fire('sourcedata', { sourceId: 'atlas-pmtiles', tile: {}, isSourceLoaded: false });
    expect(m.drawing()).toEqual(['overview-routes-layer']);
    m.state.loaded = true;
    m.fire('sourcedata', { sourceId: 'atlas-pmtiles', tile: {}, isSourceLoaded: true });
    // Tiles in: the detailed layer comes back in range while MapLibre re-reads them, the overview still under it.
    expect(m.drawing()).toEqual(['overview-routes-layer', 'routes-layer']);
    m.fire('sourcedata', { sourceId: 'atlas-pmtiles', isSourceLoaded: true }); // not a tile: no step
    expect(m.drawing()).toEqual(['overview-routes-layer', 'routes-layer']);
    m.fire('sourcedata', { sourceId: 'atlas-pmtiles', tile: {}, isSourceLoaded: true });
    expect(m.drawing()).toEqual(['routes-layer']);
    // Panning at that zoom into unloaded tiles never brings the overview back.
    m.state.loaded = false;
    m.fire('zoom');
    m.fire('idle');
    expect(m.drawing()).toEqual(['routes-layer']);
  });

  it('arms again after zooming back out', () => {
    const m = fakeMap(10, true);
    renderHook(() => useOverviewHandoff({ current: m.map }, true));
    expect(m.drawing()).toEqual(['routes-layer']);
    m.state.zoom = 6;
    m.fire('zoom');
    expect(m.drawing()).toEqual(['overview-routes-layer']);
    m.state.loaded = false;
    m.state.zoom = 9;
    m.fire('zoom');
    expect(m.drawing()).toEqual(['overview-routes-layer']);
    m.state.loaded = true;
    m.fire('idle');
    m.fire('idle');
    expect(m.drawing()).toEqual(['routes-layer']);
  });

  it('never leaves the overview over the detailed lines for more than a second', () => {
    vi.useFakeTimers();
    const m = fakeMap(5, false);
    renderHook(() => useOverviewHandoff({ current: m.map }, true));
    m.state.zoom = 9;
    m.state.loaded = true;
    m.fire('sourcedata', { sourceId: 'atlas-pmtiles', tile: {}, isSourceLoaded: true });
    expect(m.drawing()).toEqual(['overview-routes-layer', 'routes-layer']);
    vi.advanceTimersByTime(1000);
    expect(m.drawing()).toEqual(['routes-layer']);
    vi.useRealTimers();
  });
});
