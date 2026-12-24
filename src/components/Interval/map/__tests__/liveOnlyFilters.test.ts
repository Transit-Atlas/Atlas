import { describe, expect, it, vi } from 'vitest';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { applyLiveOnlyFilters, applySelectedRouteFilters, LIVE_ONLY_FILTERED_LAYERS, liveRoutesFilter, onlyRoutesFilter } from '../useRouteStyling';
import { hoveredDirectionOf } from '../../../../../shared/routeTileFilter';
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

describe('a hovered card row keeps the section colours to the directions the lines are drawn in (CIV-6749)', () => {
  const hovered = hoveredDirectionOf({ routeKey: 'rideon::F::branch:Orange', directionId: 1 }, null);
  it('filters the section colours only: the hovered route in its direction, every other route in direction 0', () => {
    const map = fakeMap(LIVE_ONLY_FILTERED_LAYERS);
    applyLiveOnlyFilters(map, false, null, null, hovered);
    expect(map.setFilter.mock.calls.map(([id]) => id)).toEqual(['route-segments-layer', 'route-segments-hit-layer']);
    const shows = (routeBranch: string, directionId: number) => featureFilter(map.setFilter.mock.calls[0][1] as never, {} as never)
      .filter({ zoom: 12 } as never, { properties: { agencySlug: 'rideon', routeId: 'F', routeBranch, directionId } } as never);
    expect([shows('Orange', 1), shows('Orange', 0), shows('Blue', 0), shows('Blue', 1)]).toEqual([true, false, true, false]);
    applyLiveOnlyFilters(map, false, null, null, null);
    expect(map.setFilter).toHaveBeenLastCalledWith('route-segments-hit-layer', null);
  });
  it("reads the picked route for a route card's rows, and no direction for a whole-route row", () => {
    expect(hoveredDirectionOf({ directionId: 0 }, 'ttc::7')).toEqual({ routeKey: 'ttc::7', directionId: 0 });
    expect(hoveredDirectionOf({ routeKey: 'ttc::7' }, null)).toBeNull();
  });
});

// CIV-6779: a picked route drawn only by its shared stretch keeps to the hovered row's direction, as a whole line does.
describe("a hovered card row and the picked route's shared stretch", () => {
  const keys = [0, 1].map(directionId => ({ agencySlug: 'ttc', routeId: '123', routeBranch: null, directionId, headsign: 'Kipling', day: 'Weekday' }));
  const drawn = (hovered: Parameters<typeof applySelectedRouteFilters>[4]) => {
    const map = fakeMap(['selected-route-stretch-layer']);
    applySelectedRouteFilters(map, null, 'ttc::123', false, hovered, keys as never);
    const filter = featureFilter(map.setFilter.mock.calls[0][1] as never, {} as never);
    return keys.map(k => filter.filter({ zoom: 12 } as never, { properties: k } as never));
  };
  it('draws both directions at rest and one while a row is hovered', () => {
    expect(drawn(null)).toEqual([true, true]);
    expect(drawn({ routeKey: 'ttc::123', directionId: 1 })).toEqual([false, true]);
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
