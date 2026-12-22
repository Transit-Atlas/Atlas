import { describe, expect, it, vi } from 'vitest';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { applyLiveOnlyFilters, LIVE_ONLY_FILTERED_LAYERS, liveRoutesFilter, onlyRoutesFilter } from '../useRouteStyling';
import { DRAWN_ROUTE_LAYERS } from '../drawnRoutes';

function fakeMap(layers: readonly string[]) {
  const map = { getLayer: vi.fn((id: string) => (layers.includes(id) ? { id } : undefined)), setFilter: vi.fn() };
  return map as typeof map & Parameters<typeof applyLiveOnlyFilters>[0];
}

const matches = (properties: Record<string, unknown>) =>
  featureFilter(liveRoutesFilter() as never, {} as never).filter({ zoom: 12 } as never, { properties } as never);

describe('Live draws only its own routes (CIV-1090)', () => {
  it('keeps the section colours and the frequency pieces to Live routes, not only the lines', () => {
    const map = fakeMap(LIVE_ONLY_FILTERED_LAYERS);
    applyLiveOnlyFilters(map, true);
    expect(map.setFilter.mock.calls.map(([id]) => id)).toEqual([...LIVE_ONLY_FILTERED_LAYERS]);
    for (const [, filter] of map.setFilter.mock.calls) expect(filter).toEqual(liveRoutesFilter());
  });

  it('leaving Live clears only the filters it set, and skips layers the map does not have', () => {
    const map = fakeMap(['route-segments-layer']);
    applyLiveOnlyFilters(map, true);
    map.setFilter.mockClear();
    applyLiveOnlyFilters(map, false);
    expect(map.setFilter.mock.calls).toEqual([['route-segments-layer', null]]);
    // Already cleared: a second pass outside Live leaves the layer alone.
    map.setFilter.mockClear();
    applyLiveOnlyFilters(map, false);
    expect(map.setFilter).not.toHaveBeenCalled();
  });

  it('never touches a filter outside Live when Live never filtered the layer', () => {
    const map = fakeMap(LIVE_ONLY_FILTERED_LAYERS);
    applyLiveOnlyFilters(map, false);
    expect(map.setFilter).not.toHaveBeenCalled();
  });

  it('matches every route of an analyse-all agency and nothing else (CIV-6170)', () => {
    expect(matches({ agencySlug: 'ttc', routeShortName: '504' })).toBe(true);
    // Outside the old hand lists (the 10 checked streetcars and the 33): Live follows every TTC route since CIV-6088.
    expect(matches({ agencySlug: 'ttc', routeShortName: '96' })).toBe(true);
    expect(matches({ agencySlug: 'ttc', routeShortName: '86' })).toBe(true);
    expect(matches({ agencySlug: 'go', routeShortName: '41' })).toBe(false);
    expect(matches({ agencySlug: 'miway', routeShortName: '30' })).toBe(false);
  });

  it('covers every drawn route layer that has no filter of its own', () => {
    // routeFilter covers these; the selected-route and Night / Frequent Service layers draw their own sets.
    const ownFilter = new Set(['overview-routes-layer', 'routes-layer', 'part-period-routes-layer', 'selected-route-layer', 'selected-local-route-layer',
      'selected-route-segments-layer', 'selected-route-stretch-layer', 'night-service-routes-layer', 'frequent-service-routes-layer']);
    const rest = DRAWN_ROUTE_LAYERS.filter(id => !ownFilter.has(id));
    expect(rest.every(id => (LIVE_ONLY_FILTERED_LAYERS as readonly string[]).includes(id))).toBe(true);
  });
});

describe('a picked mode keeps the map to its routes (CIV-6094)', () => {
  const only = { agencySlug: 'ttc', names: ['501', '504'] };
  it("keeps that agency's routes of the mode, and every other agency's", () => {
    const shows = (properties: Record<string, unknown>) => featureFilter(onlyRoutesFilter(only) as never, {} as never).filter({ zoom: 12 } as never, { properties } as never);
    expect(shows({ agencySlug: 'ttc', routeShortName: '504' })).toBe(true);
    expect(shows({ agencySlug: 'ttc', routeShortName: '7' })).toBe(false);
    expect(shows({ agencySlug: 'miway', routeShortName: '7' })).toBe(true);
  });
  it('filters the layers beside the route lines too, and lets them go when unpicked', () => {
    const map = fakeMap(['route-segments-layer']);
    applyLiveOnlyFilters(map, false, only);
    expect(map.setFilter.mock.calls).toEqual([['route-segments-layer', onlyRoutesFilter(only)]]);
    applyLiveOnlyFilters(map, false, null);
    expect(map.setFilter).toHaveBeenLastCalledWith('route-segments-layer', null);
  });
});
