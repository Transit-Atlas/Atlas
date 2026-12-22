import { describe, expect, it, vi } from 'vitest';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { applyStopVisibility } from '../useRouteStyling';

// CIV-6694 (#2005): the stops of a clicked hub were matched by "one of these agencies" and "one of these stop IDs" apart, so
// agency B's stop 100 showed when only agency A's stop 100 was part of the hub.
function shown(properties: Record<string, unknown>) {
  const map = { setFilter: vi.fn(), setPaintProperty: vi.fn() };
  applyStopVisibility(map as never, true, {
    showRouteLayers: true, stopZoomTier: 1, selectedStop: 'a::100', lightMode: true,
    routesForStop: { siblingIdsByAgency: { a: new Set(['100', '101']), b: new Set(['7']) } } as never,
  });
  return featureFilter(map.setFilter.mock.calls[0][1] as never, {} as never).filter({ zoom: 12 } as never, { properties } as never);
}

describe('the stops a clicked hub shows when zoomed out (CIV-6694)', () => {
  it("shows the hub's own stops", () => {
    for (const [agencySlug, stopId] of [['a', '100'], ['a', '101'], ['b', '7']]) expect(shown({ agencySlug, stopId })).toBe(true);
  });

  it("leaves out another agency's stop that only shares an ID, and still shows other hubs", () => {
    expect(shown({ agencySlug: 'b', stopId: '100' })).toBe(false);
    expect(shown({ agencySlug: 'a', stopId: '7' })).toBe(false);
    expect(shown({ agencySlug: 'c', stopId: '9', isHub: true })).toBe(true);
  });
});
