import { renderHook } from '@testing-library/react';
import { anyFeaturePassesRouteFilter, passesRouteFilter, useIntervalStats, featureBbox, inViewport } from '../useIntervalStats';
import type { AgencyLayers } from '../useAgencyData';
import type { ViewportBounds } from '../useIntervalStats';
import { describe, it, expect } from 'vitest';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import cta35 from '../../../shared/__tests__/fixtures/cta-35-weekday.json';

const mockLayers: AgencyLayers = {
  'ttc': {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
        properties: {
          day: 'Weekday',
          routeId: '504',
          routeShortName: '504',
          routeLongName: 'King',
          headway: 10,
          tier: '10',
          agencyName: 'TTC'
        }
      },
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
        properties: {
          day: 'Weekday',
          routeId: '501',
          routeShortName: '501',
          routeLongName: 'Queen',
          headway: 20,
          tier: '20',
          agencyName: 'TTC'
        }
      }
    ]
  }
};

describe('useIntervalStats', () => {
  const defaultFilters: any = {
    query: '',
    maxHeadway: 60,
    // CIV-1135: the agencies on, as the app passes them (an empty set means none, as on the map).
    agencies: new Set(['ttc', 'test', 'metz', 'halifax', 'kingston', 'nashville', 'yrt', 'sacrt', 'kalamazoo']),
    modes: new Set(),
    day: 'Weekday',
    bounds: { s: -90, w: -180, n: 90, e: 180 },
  };

  it('counts a route the map draws faded, and not under a frequency grade (CIV-6342, Chicago 35 weekday Late)', () => {
    const fc = structuredClone(cta35) as unknown as GeoJSON.FeatureCollection;
    normalizeRouteFilterFeatures(fc.features.filter(f => f.geometry?.type === 'LineString') as never);
    const layers: AgencyLayers = { cta: { ...fc, features: fc.features.map(f => ({ ...f, properties: { ...f.properties, day: 'Weekday' } })) } };
    const late = { ...defaultFilters, agencies: new Set(['cta']), period: 'late' };
    const stats = (maxHeadway: number) => renderHook(() => useIntervalStats(layers, { ...late, maxHeadway })).result.current.stats;
    expect(stats(Infinity)).toMatchObject({ total: 1, matching: 1 });
    expect(stats(30)).toMatchObject({ total: 1, matching: 0, matchingAnyFrequency: 1 });
  });

  it('keeps selected-route visibility separate from the active filter explanation', () => {
    const route = { routeId: '12', agencySlug: 'kalamazoo', headway: 60, tier: '60' } as any;
    const filters = { ...defaultFilters, maxHeadway: 20, agencies: new Set(['kalamazoo']) };
    // Selection opens route details but must never make an out-of-filter route
    // appear on the map.
    expect(passesRouteFilter(route, 'kalamazoo', { ...filters, selectedRoute: 'kalamazoo::12' }, null)).toBe(false);
    expect(passesRouteFilter(route, 'kalamazoo', { ...filters, selectedRoute: null }, null)).toBe(false);
  });

  it('matches a selected route when any direction qualifies for the active period', () => {
    const features = [
      {
        type: 'Feature',
        geometry: null,
        properties: {
          routeId: '111',
          agencySlug: 'metz',
          day: 'Weekday',
          headway: 68,
          headwayByPeriod: { evening: null },
        },
      },
      {
        type: 'Feature',
        geometry: null,
        properties: {
          routeId: '111',
          agencySlug: 'metz',
          day: 'Weekday',
          headway: 67,
          headwayByPeriod: { evening: 60 },
        },
      },
    ] as unknown as GeoJSON.Feature[];

    expect(anyFeaturePassesRouteFilter(features, 'metz', {
      maxHeadway: 60,
      agencies: new Set(['metz']),
      modes: new Set(),
      day: 'Weekday',
      period: 'evening',
      hideSpan: true,
      livePollingOnly: false,
      showCorridorBand: false,
      selectedRoute: null,
    }, null)).toBe(true);
  });

  it('does not treat a route with explicit no-service period rows as a match', () => {
    const features = [0, 1].map(() => ({
      type: 'Feature' as const,
      geometry: null,
      properties: {
        routeId: '16',
        agencySlug: 'metz',
        day: 'Weekday',
        headway: 40,
        headwayByPeriod: { evening: null },
      },
    })) as unknown as GeoJSON.Feature[];

    expect(anyFeaturePassesRouteFilter(features, 'metz', {
      maxHeadway: 60,
      agencies: new Set(['metz']),
      modes: new Set(),
      day: 'Weekday',
      period: 'evening',
      hideSpan: true,
      livePollingOnly: false,
      showCorridorBand: false,
      selectedRoute: null,
    }, null)).toBe(false);
  });

  it('hideSpan also hides a route whose other direction has no sustained pattern at all (Halifax 330, #318)', () => {
    // Eastbound: real 13-min tier, but the pipeline flagged the route because Westbound is span-only.
    const eastbound = {
      routeId: '330', agencySlug: 'halifax', headway: 13, tier: 'infrequent', day: 'Weekday',
      routeHasIrregularDirection: true,
    } as any;
    const filters = { ...defaultFilters, maxHeadway: 20, agencies: new Set(['halifax']), hideSpan: true };
    expect(passesRouteFilter(eastbound, 'halifax', filters, null)).toBe(false);
    expect(passesRouteFilter(eastbound, 'halifax', { ...filters, hideSpan: false }, null)).toBe(true);
  });

  it('hideSpan does not hide a route where every direction has some real pattern (Kingston 701, #318)', () => {
    const viaDowntown = {
      routeId: '701', agencySlug: 'kingston', headway: 30, tier: '60', day: 'Weekday',
      routeHasIrregularDirection: undefined,
    } as any;
    const filters = { ...defaultFilters, maxHeadway: 60, agencies: new Set(['kingston']), hideSpan: true };
    expect(passesRouteFilter(viaDowntown, 'kingston', filters, null)).toBe(true);
  });

  it('hideLimitedService hides time-limited routes but keeps regular infrequent routes visible', () => {
    const filters = { ...defaultFilters, maxHeadway: Infinity, agencies: new Set(['nashville']), hideLimitedService: true };
    expect(passesRouteFilter({ routeId: '87', day: 'Weekday', serviceClass: 'time-limited', tier: '60', headway: 60 } as any, 'nashville', filters, null)).toBe(false);
    expect(passesRouteFilter({ routeId: '56', day: 'Weekday', serviceClass: 'regular', tier: 'infrequent', headway: 90 } as any, 'nashville', filters, null)).toBe(true);
    expect(passesRouteFilter({ routeId: '87', day: 'Weekday', serviceClass: 'time-limited', tier: '60', headway: 60 } as any, 'nashville', { ...filters, hideLimitedService: false }, null)).toBe(true);
  });

  it('does not let an unselected span-route cluster pass frequency filtering', () => {
    const route = {
      routeId: '446',
      routeShortName: '446',
      agencySlug: 'yrt',
      tier: 'span',
      headway: null,
      headwayByPeriod: { midday: null },
      maxGapByPeriod: { midday: 3 },
    } as any;
    const filters = {
      ...defaultFilters,
      maxHeadway: 15,
      period: 'midday',
      agencies: new Set(['yrt']),
      hideSpan: false,
      hideLimitedService: false,
    };

    expect(passesRouteFilter(route, 'yrt', filters, null)).toBe(false);
    expect(passesRouteFilter(route, 'yrt', { ...filters, selectedRoute: 'yrt::446' }, null)).toBe(false);
  });

  it('should return correct stats for default filters', () => {
    const { result } = renderHook(() => useIntervalStats(mockLayers, defaultFilters));
    
    expect(result.current.stats).toEqual({
      total: 2,
      matching: 2,
      limitedService: 0,
      limitedServiceRoutes: [],
    });
    expect(result.current.searchMatches).toBeNull();
  });

  it('should filter by maxHeadway', () => {
    const { result } = renderHook(() => useIntervalStats(mockLayers, { ...defaultFilters, maxHeadway: 15 }));
    
    expect(result.current.stats).toEqual({
      total: 2,
      matching: 1, // Only the 504 matches (10m headway)
      limitedService: 0,
      limitedServiceRoutes: [],
    });
  });

  it('should filter by agency slug', () => {
    const { result } = renderHook(() => useIntervalStats(mockLayers, { 
      ...defaultFilters, 
      agencies: new Set(['not-ttc']) 
    }));
    
    expect(result.current.stats).toEqual({
      total: 2,
      matching: 0,
      // CIV-5801: no route at any frequency either: the agency filter empties the view.
      matchingAnyFrequency: 0,
      limitedService: 0,
      limitedServiceRoutes: [],
    });

    const { result: resultMatch } = renderHook(() => useIntervalStats(mockLayers, { 
      ...defaultFilters, 
      agencies: new Set(['ttc']) 
    }));
    expect(resultMatch.current.stats?.matching).toBe(2);
  });

  // CIV-5801: the frequency filter alone empties the view, so the routes every other filter keeps are counted.
  it('counts the routes in view at any frequency where the frequency filter leaves none', () => {
    const { result } = renderHook(() => useIntervalStats(mockLayers, { ...defaultFilters, maxHeadway: 1, agencies: new Set(['ttc']) }));
    expect(result.current.stats?.matching).toBe(0);
    expect(result.current.stats?.matchingAnyFrequency).toBe(2);
  });

  it('counts the routes in view with any mode where the mode filter leaves none', () => {
    const { result } = renderHook(() => useIntervalStats(mockLayers, { ...defaultFilters, modes: new Set([4]) }));
    expect(result.current.stats?.matching).toBe(0);
    expect(result.current.stats?.matchingAnyMode).toBe(2);
  });

  it('should filter by route mode (routeType)', () => {
    const layersWithModes: AgencyLayers = {
      'ttc': {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
            properties: {
          day: 'Weekday', routeId: '1', headway: 10, agencyName: 'TTC', routeType: 1 }
          },
          {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
            properties: {
          day: 'Weekday', routeId: '2', headway: 10, agencyName: 'TTC', routeType: 3 }
          }
        ]
      }
    };

    const { result } = renderHook(() => useIntervalStats(layersWithModes, {
      ...defaultFilters,
      modes: new Set([1]),
    }));

    expect(result.current.stats?.matching).toBe(1);
  });

  it('should filter by route mode when routeType is a string', () => {
    const layersWithModes: AgencyLayers = {
      'ttc': {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
            properties: {
          day: 'Weekday', routeId: '1', headway: 10, agencyName: 'TTC', routeType: '3' }
          },
          {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
            properties: {
          day: 'Weekday', routeId: '2', headway: 10, agencyName: 'TTC', routeType: '1' }
          }
        ]
      }
    };

    const { result } = renderHook(() => useIntervalStats(layersWithModes, {
      ...defaultFilters,
      modes: new Set([3]),
    }));

    expect(result.current.stats?.matching).toBe(1);
  });

  it('tileFilter includes mode clause when modes are selected', () => {
    const { result } = renderHook(() => useIntervalStats(mockLayers, {
      ...defaultFilters,
      agencies: new Set(['ttc']),
      modes: new Set([1]),
    }));

    expect(JSON.stringify(result.current.tileFilter)).toContain('"any"');
    expect(JSON.stringify(result.current.tileFilter)).toContain('"routeType"');
  });

  it('should filter by day', () => {
    const layersWithDays: AgencyLayers = {
      'ttc': {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
            properties: { routeId: '1', headway: 10, agencyName: 'TTC', day: 'Weekday' }
          },
          {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
            properties: { routeId: '2', headway: 10, agencyName: 'TTC', day: 'Saturday' }
          }
        ]
      }
    };

    const { result } = renderHook(() => useIntervalStats(layersWithDays, { 
      ...defaultFilters, 
      day: 'Saturday' 
    }));
    
    expect(result.current.stats?.matching).toBe(1);
  });

  it('should filter by search query', () => {
    const { result } = renderHook(() => useIntervalStats(mockLayers, { ...defaultFilters, query: 'King' }));
    
    expect(result.current.searchMatches).toBe(1);
    expect(result.current.matchesQuery(mockLayers['ttc'].features[0].properties as any)).toBe(true);
    expect(result.current.matchesQuery(mockLayers['ttc'].features[1].properties as any)).toBe(false);
  });

  it('should be case-insensitive in search', () => {
    const { result } = renderHook(() => useIntervalStats(mockLayers, { ...defaultFilters, query: 'kInG' }));
    expect(result.current.searchMatches).toBe(1);
  });

  it('should match by route number', () => {
    const { result } = renderHook(() => useIntervalStats(mockLayers, { ...defaultFilters, query: '501' }));
    expect(result.current.searchMatches).toBe(1);
  });

  it('should match route short names by substring', () => {
    const layersWithSuffix: AgencyLayers = {
      ttc: {
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
          properties: {
          day: 'Weekday',
            routeId: '6x',
            routeShortName: '6X',
            routeLongName: 'Express',
            headway: 10,
            tier: '10',
            agencyName: 'TTC',
          },
        }],
      },
    };
    const { result } = renderHook(() => useIntervalStats(layersWithSuffix, { ...defaultFilters, query: 'x' }));
    expect(result.current.searchMatches).toBe(1);
  });

  it('should handle empty layers gracefully', () => {
    const { result } = renderHook(() => useIntervalStats({}, defaultFilters));
    expect(result.current.stats).toBeNull();
    expect(result.current.searchMatches).toBeNull();
  });

  it('should scope stats to the viewport bounds', () => {
    const layersSpread: AgencyLayers = {
      'ttc': {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: [[-79.4, 43.6], [-79.3, 43.7]] }, // Toronto
            properties: {
          day: 'Weekday', routeId: '504', headway: 10, agencyName: 'TTC' }
          },
          {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: [[-80.5, 43.4], [-80.4, 43.5]] }, // Waterloo
            properties: {
          day: 'Weekday', routeId: '201', headway: 10, agencyName: 'GRT' }
          }
        ]
      }
    };

    // Viewport over Toronto only
    const { result } = renderHook(() => useIntervalStats(layersSpread, {
      ...defaultFilters,
      bounds: { s: 43.5, w: -79.6, n: 43.8, e: -79.1 }
    }));
    expect(result.current.stats).toEqual({ total: 1, matching: 1, limitedService: 0, limitedServiceRoutes: [] });

    // No bounds → wait for the map rather than counting every loaded route.
    const { result: unscoped } = renderHook(() => useIntervalStats(layersSpread, {
      ...defaultFilters,
      bounds: null,
    }));
    expect(unscoped.current.stats).toBeNull();
  });

  it('period filter requires worstDirectionHeadwayByPeriod to qualify, not just this branch\'s own headByPeriod (#314)', () => {
    const layers: AgencyLayers = {
      'test': {
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
          properties: {
            routeId: '1',
            day: 'Weekday',
            headway: 10,
            tier: '10',
            headwayByPeriod: { midday: 10 },
            worstDirectionHeadwayByPeriod: { midday: 45 },
          },
        }],
      },
    };
    const base = { ...defaultFilters, maxHeadway: 30, period: 'midday' as const };

    // All-day check has no period-specific worstDirectionHeadway to fall back on here, so it
    // uses the branch's own headway (10) and passes.
    const { result: passes } = renderHook(() => useIntervalStats(layers, { ...base, period: 'all' }));
    expect(passes.current.stats?.matching).toBe(1);

    // Kingston 701 case: this branch's own midday headway (10) would pass a 30-min filter on
    // its own, but the route's worst direction (45) doesn't -- the route must fail entirely,
    // not show based on one direction's optimistic number.
    const { result: fails } = renderHook(() => useIntervalStats(layers, base));
    expect(fails.current.stats?.matching).toBe(0);
  });

  it('filteredLayers includes worst-direction-failing routes for the #317 overlay to inspect (skipFrequency)', () => {
    // Same Kingston 701 shape as the #314 test above: this route correctly fails the plain
    // frequency filter (visibleFeatures/stats), but the #317 qualifying-segment overlay still
    // needs to see it in filteredLayers so it can find/clip a real qualifying sub-stretch.
    const layers: AgencyLayers = {
      test: {
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
          properties: {
            routeId: '701',
            day: 'Weekday',
            headway: 10,
            tier: '10',
            headwayByPeriod: { midday: 10 },
            worstDirectionHeadwayByPeriod: { midday: 45 },
          },
        }],
      },
    };
    const filters = { ...defaultFilters, maxHeadway: 30, period: 'midday' as const };

    const { result } = renderHook(() => useIntervalStats(layers, filters));
    // Fails the plain filter (mirrors the #314 test)...
    expect(result.current.stats?.matching).toBe(0);
    // ...but is still present in filteredLayers for the overlay to look at.
    expect(result.current.filteredLayers['test']?.features.length).toBe(1);
  });

  it('tileFilter uses flat period keys and fails closed without period data', () => {
    const layers: AgencyLayers = {
      'test': {
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
          properties: {
          day: 'Weekday',
            routeId: '1',
            headway: 10,
            worstDirectionHeadway: 45,
            tier: '10',
          },
        }],
      },
    };
    const filters = {
      ...defaultFilters,
      agencies: new Set(['test']),
      maxHeadway: 30,
      period: 'midday' as const,
    };
    const { result } = renderHook(() => useIntervalStats(layers, filters));
    const tf = JSON.stringify(result.current.tileFilter);
    // Flat period keys (post-PMTiles-build), not nested object access
    expect(tf).toContain('wdpch_midday');
    expect(tf).toContain('wdph_midday');
    expect(tf).not.toContain('minStopHeadwayByPeriod');
  });

  it('does not force an out-of-period selected route into the tile filter', () => {
    const { result } = renderHook(() => useIntervalStats({}, {
      ...defaultFilters,
      agencies: new Set(['sacrt']),
      maxHeadway: Infinity,
      period: 'evening' as const,
      selectedRoute: 'sacrt::010',
    }));
    expect(JSON.stringify(result.current.tileFilter)).not.toContain('sacrt::010');
  });

  it('keeps the active period filter when Frequency is set to All', () => {
    const { result } = renderHook(() => useIntervalStats({}, {
      ...defaultFilters,
      agencies: new Set(['ttc']),
      maxHeadway: Infinity,
      period: 'overnight' as const,
    }));
    const tf = JSON.stringify(result.current.tileFilter);
    expect(tf).toContain('hph_overnight');
    // Frequency "All" uses an exclusive upper bound (< NO_PERIOD_SERVICE_TILE_VALUE / 999999)
    // so MapLibre 6 never compares a boolean period predicate with numeric <=.
    expect(tf).toContain('999999');
  });

  // Matches the map: a period filter fails closed when an artifact has no period data, rather
  // than borrowing an hourly or all-day value the PMTiles filter cannot see.
  it('period filter fails closed like the map when period data is missing', () => {
    const layers: AgencyLayers = {
      'test': {
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
          properties: {
          day: 'Weekday',
            routeId: '1',
            headway: 20,
            worstDirectionHeadway: 20,
            headwayByHour: {
              5: null, 6: null, 7: null, 8: null,
              9: null, 10: 12, 11: null, 12: null, 13: null, 14: null,
              15: null
            }
          },
        }],
      },
    };

    const { result } = renderHook(() => useIntervalStats(layers, {
      ...defaultFilters,
      agencies: new Set(['test']),
      maxHeadway: 15,
      period: 'midday' as const,
    }));
    expect(result.current.stats?.matching).toBe(0);
  });

  it('does not count routes with explicit no-service period data as active matches', () => {
    const layers: AgencyLayers = {
      'test': {
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
          properties: {
          day: 'Weekday',
            routeId: '1',
            headway: 20,
            tier: '20',
            headwayByPeriod: { late: null },
          },
        }],
      },
    };

    const { result } = renderHook(() => useIntervalStats(layers, {
      ...defaultFilters,
      agencies: new Set(['test']),
      maxHeadway: 60,
      period: 'late' as const,
    }));
    expect(result.current.stats?.matching).toBe(0);
  });
});

describe('featureBbox / inViewport', () => {
  it('handles MultiLineString and caches bbox', () => {
    const f: GeoJSON.Feature = {
      type: 'Feature',
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [[-79.4, 43.6], [-79.3, 43.65]],
          [[-79.35, 43.7], [-79.2, 43.75]],
        ],
      },
      properties: {},
    };
    const bbox = featureBbox(f);
    expect(bbox[0]).toBeCloseTo(-79.4);
    expect(bbox[1]).toBeCloseTo(43.6);
    expect(bbox[2]).toBeCloseTo(-79.2);
    expect(bbox[3]).toBeCloseTo(43.75);
    expect(featureBbox(f)).toBe(bbox); // same cached array
  });

  it('reports features whose bbox intersects the viewport', () => {
    const f: GeoJSON.Feature = {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[-79.4, 43.6], [-79.3, 43.7]] },
      properties: {},
    };
    const view: ViewportBounds = { s: 43.5, w: -79.6, n: 43.8, e: -79.1 };
    const far: ViewportBounds = { s: 40, w: -90, n: 41, e: -89 };
    expect(inViewport(f, view)).toBe(true);
    expect(inViewport(f, far)).toBe(false);
  });
});
