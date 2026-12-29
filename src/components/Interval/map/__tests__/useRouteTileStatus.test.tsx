import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Agency } from '../../../../App';
import { routeFilterColourHeadway } from '../../../../../shared/routeHeadwayFilter';
import { localRouteHeadwayColor } from '../routeStyle';
import { useRouteTileStatus } from '../useRouteTileStatus';
import { paintColorToHex } from '../useMapExport';

const line = (properties: Record<string, unknown> | null, type: 'LineString' | 'Point' = 'LineString'): GeoJSON.Feature => ({
  type: 'Feature',
  properties,
  geometry: type === 'LineString' ? { type, coordinates: [[0, 0], [1, 1]] } : { type, coordinates: [0, 0] },
});

describe('useRouteTileStatus (CIV-4091)', () => {
  it('before any tile check, draws every agency from the loaded GeoJSON, routes with a name only', () => {
    const agencies = [{ slug: 'a' }, { slug: 'b' }] as Agency[];
    const routeA = { routeId: '1', routeShortName: '1', headway: 10 };
    const layers = {
      a: { type: 'FeatureCollection' as const, features: [line(routeA), line({ routeId: '2' }), line({ routeId: '3', routeShortName: '3' }, 'Point')] },
      b: { type: 'FeatureCollection' as const, features: [line({ routeId: '4', routeShortName: '4', agencySlug: 'own' })] },
    };
    const mapRef = { current: null };
    const { result } = renderHook(() => useRouteTileStatus(mapRef, false, {
      agencies, layers, period: 'all', colorMode: 'default', onTileLoadingChangeRef: { current: undefined },
    }));
    expect(result.current.pmtilesRoutesAvailable).toBeNull();
    const features = result.current.localRouteData.features;
    expect(features.map(f => f.properties?.routeId)).toEqual(['1', '4']);
    expect(features[0].properties?.agencySlug).toBe('a');
    expect(features[1].properties?.agencySlug).toBe('own');
    expect(features[0].properties?.localHeadwayColor).toBe(localRouteHeadwayColor(routeFilterColourHeadway(routeA, 'all'), 'default'));
  });

  it('prefers the map-filtered layers over the unfiltered ones', () => {
    const agencies = [{ slug: 'a' }] as Agency[];
    const collection = (id: string) => ({ type: 'FeatureCollection' as const, features: [line({ routeId: id, routeShortName: id })] });
    const { result } = renderHook(() => useRouteTileStatus({ current: null }, false, {
      agencies, layers: { a: collection('raw') }, filteredLayers: { a: collection('filtered') }, mapFilteredLayers: { a: collection('map') },
      period: 'all', colorMode: 'default', onTileLoadingChangeRef: { current: undefined },
    }));
    expect(result.current.localRouteData.features.map(f => f.properties?.routeId)).toEqual(['map']);
  });

  // CIV-7896: a search that left an agency no line in the tiles brought back its whole network from here, numbered routes only.
  it('keeps only the lines the typed text finds, a route with no number included', () => {
    const agencies = [{ slug: 'ttc', name: 'TTC' }, { slug: 'citylink-edmond', name: 'Citylink Edmond' }] as Agency[];
    const of = (...routes: Array<[string, string, string]>) => ({ type: 'FeatureCollection' as const, features: routes.map(([routeId, routeShortName, routeLongName]) => line({ routeId, routeShortName, routeLongName })) });
    const layers = { ttc: of(['1', '1', 'Yonge-University'], ['504', '504', 'King']), 'citylink-edmond': of(['6048', '', 'Route 2'], ['6053', '', 'Route 100X Expresslink']) };
    const { result, rerender } = renderHook(({ q }) => useRouteTileStatus({ current: null }, false, {
      agencies, layers, period: 'all', colorMode: 'default', q, onTileLoadingChangeRef: { current: undefined },
    }), { initialProps: { q: '' } });
    const drawn = (q: string) => { rerender({ q }); return result.current.localRouteData.features.map(f => f.properties?.routeId); };
    expect(drawn('')).toEqual(['1', '504', '6048', '6053']);
    expect(drawn('Yonge')).toEqual(['1']);
    expect(drawn('Route 2')).toEqual(['6048']);
    expect(drawn('2')).toEqual(['6048']);
    expect(drawn('TTC')).toEqual(['1', '504']);
    expect(drawn('no such route')).toEqual([]);
  });

  // CIV-4184 (#2188): each search keystroke restyles the map, and the 'idle' after it ran the tile check (tens of ms of tile
  // reads) at once, right as the next key landed. It now waits for a free moment, and a burst of idles runs it once.
  it('runs the tile check after map idle only when the browser is free, once per burst', () => {
    const handlers: Record<string, Array<() => void>> = {};
    const querySourceFeatures = vi.fn(() => []);
    const map = {
      on: (event: string, fn: () => void) => { (handlers[event] ??= []).push(fn); },
      off: (event: string, fn: () => void) => { handlers[event] = (handlers[event] ?? []).filter(h => h !== fn); },
      querySourceFeatures,
      queryRenderedFeatures: vi.fn(() => []),
      getLayer: () => undefined,
      isSourceLoaded: () => false,
      getZoom: () => 10,
    };
    const pending: Array<() => void> = [];
    const original = { ric: window.requestIdleCallback, cic: window.cancelIdleCallback };
    window.requestIdleCallback = ((fn: () => void) => pending.push(fn)) as typeof window.requestIdleCallback;
    window.cancelIdleCallback = (() => {}) as typeof window.cancelIdleCallback;
    try {
      const { unmount } = renderHook(() => useRouteTileStatus({ current: map as never }, true, {
        agencies: [], period: 'all', colorMode: 'default', onTileLoadingChangeRef: { current: undefined },
      }));
      for (let i = 0; i < 3; i++) handlers.idle.forEach(h => h());
      expect(querySourceFeatures).not.toHaveBeenCalled();
      expect(pending).toHaveLength(1);
      act(() => pending.shift()!());
      expect(querySourceFeatures).toHaveBeenCalledTimes(2); // the overview and detailed sources, once
      unmount();
      expect(handlers.idle).toHaveLength(0);
    } finally {
      window.requestIdleCallback = original.ric;
      window.cancelIdleCallback = original.cic;
    }
  });
});

describe('paintColorToHex (map export)', () => {
  it('reads strings as they are and un-premultiplies MapLibre colours', () => {
    expect(paintColorToHex('red')).toBe('red');
    expect(paintColorToHex({ r: 1, g: 0, b: 0, a: 1 })).toBe('#ff0000');
    expect(paintColorToHex({ r: 0.5, g: 0.25, b: 0, a: 0.5 })).toBe('#ff8000');
    expect(paintColorToHex({ r: 1, g: 1 })).toBeNull();
    expect(paintColorToHex(null)).toBeNull();
  });
});
