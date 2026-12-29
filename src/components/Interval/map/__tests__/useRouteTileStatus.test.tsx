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
    // "Yonge" and "Route 2" name an agency that isn't on the map; it must not take the others' lines away.
    const agencies = [{ slug: 'kingston', name: 'Kingston Transit' }, { slug: 'yonge-shuttle', name: 'Route 2 Shuttle' }, { slug: 'ttc', name: 'TTC' }, { slug: 'citylink-edmond', name: 'Citylink Edmond' }] as Agency[];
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
    expect(drawn('King')).toEqual(['504']);
    expect(drawn('TTC')).toEqual(['1', '504']);
    // Nothing to narrow to: a stop's name, or an agency that isn't on the map.
    expect(drawn('King St')).toEqual(['1', '504', '6048', '6053']);
    expect(drawn('Kingston')).toEqual(['1', '504', '6048', '6053']);
  });

  it('stays empty where the route the text finds doesn\'t run in the part of the day', () => {
    const agencies = [{ slug: 'citylink-edmond', name: 'Citylink Edmond' }] as Agency[];
    const of = (...names: string[]) => ({ type: 'FeatureCollection' as const, features: names.map(n => line({ routeId: n, routeShortName: '', routeLongName: n })) });
    const { result } = renderHook(() => useRouteTileStatus({ current: null }, false, {
      agencies, layers: { 'citylink-edmond': of('Route 2', 'Route 100X Expresslink') }, mapFilteredLayers: { 'citylink-edmond': of('Route 2') },
      period: 'midday', colorMode: 'default', q: '100X', onTileLoadingChangeRef: { current: undefined },
    }));
    expect(result.current.localRouteData.features).toEqual([]);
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

  // CIV-7755: unpacking every route in every loaded tile took over a second on a phone, only to learn that there is one.
  describe('reads the tiles themselves only when no route is on screen', () => {
    const check = (onScreen: string[], inTiles: number, holder = 'atlas-pmtiles') => {
      const handlers: Record<string, () => void> = {}, onLoading = vi.fn();
      const querySourceFeatures = vi.fn((source: string) => (source === holder ? Array(inTiles).fill({}) : []));
      const map = {
        on: (event: string, fn: () => void) => { handlers[event] = fn; }, off: () => {}, querySourceFeatures,
        queryRenderedFeatures: () => onScreen.map(agencySlug => ({ properties: { agencySlug } })),
        getLayer: () => ({}), isSourceLoaded: () => true, getZoom: () => 10,
      };
      const layers = Object.fromEntries(['a', 'b'].map(slug => [slug, { type: 'FeatureCollection' as const, features: [line({ routeId: slug, routeShortName: slug })] }]));
      const agencies = [{ slug: 'a' }, { slug: 'b' }] as Agency[];
      const { result, unmount } = renderHook(() => useRouteTileStatus({ current: map as never }, true, {
        agencies, layers, period: 'all', colorMode: 'default', onTileLoadingChangeRef: { current: onLoading },
      }));
      const answer = () => ({ available: result.current.pmtilesRoutesAvailable, fromFiles: result.current.localRouteData.features.map(f => f.properties?.routeId) });
      return { handlers, querySourceFeatures, onLoading, answer, unmount };
    };

    it('a route on screen: the tiles are drawing, that agency comes from them, and no tile is read', () => {
      const t = check(['a'], 5);
      act(() => t.handlers.moveend());
      expect(t.answer()).toEqual({ available: true, fromFiles: ['b'] });
      expect(t.querySourceFeatures).not.toHaveBeenCalled();
      t.unmount();
    });

    it('nothing on screen: the tiles are read, and say whether they have routes', () => {
      for (const [inTiles, available, holder] of [[5, true, 'atlas-pmtiles'], [5, true, 'atlas-overview-pmtiles'], [0, false, 'atlas-pmtiles']] as const) {
        const t = check([], inTiles, holder);
        act(() => t.handlers.moveend());
        expect(t.answer()).toEqual({ available, fromFiles: ['a', 'b'] });
        expect(t.querySourceFeatures).toHaveBeenCalled();
        t.unmount();
      }
    });

    it('five seconds with no route in the tiles: every agency is drawn from its file and the loading sign ends', () => {
      vi.useFakeTimers();
      try {
        const none = check([], 0), some = check([], 5);
        act(() => { vi.advanceTimersByTime(5000); });
        expect(none.answer()).toEqual({ available: false, fromFiles: ['a', 'b'] });
        expect(none.onLoading).toHaveBeenCalledWith(false);
        expect(some.answer().available).toBe(true);
        expect(some.onLoading).not.toHaveBeenCalled();
        none.unmount(); some.unmount();
      } finally { vi.useRealTimers(); }
    });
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
