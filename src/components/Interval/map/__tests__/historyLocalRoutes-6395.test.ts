import { describe, expect, it, vi } from 'vitest';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { applyLiveOnlyFilters } from '../useRouteStyling';
import type { HistoryMapOverlay } from '../../../../context/HistoryMapOverlay';

// CIV-6395 (#1942): an agency whose routes load as local (non-tile) routes drew all of today's lines over History's
// past year, because History's year filter reached only the tile layers.
const overlay = {
  slug: 'a', day: 'Weekday',
  yearRoutes: [
    { routeShortName: '1', color: '#111', coordinates: [[0, 0], [1, 1]] },
    { routeShortName: '2', color: '#222' },
  ],
} as unknown as HistoryMapOverlay;

function localFilter(o: HistoryMapOverlay | null) {
  const map = { getLayer: vi.fn(() => ({})), setFilter: vi.fn() };
  applyLiveOnlyFilters(map as never, false, null, o);
  const call = map.setFilter.mock.calls.find(([id]) => id === 'local-routes-layer');
  return call?.[1] ?? null;
}
const shows = (filter: unknown, properties: Record<string, unknown>) =>
  featureFilter(filter as never, {} as never).filter({ zoom: 12 } as never, { properties } as never);

describe("History's year on local routes (CIV-6395)", () => {
  it("shows only the year's routes without their own shape, on that day's line", () => {
    const f = localFilter(overlay);
    expect(f).not.toBeNull();
    expect(shows(f, { agencySlug: 'a', routeShortName: '2', day: 'Weekday' })).toBe(true);
    // Route 1 draws its own 2013 shape; today's line stays off.
    expect(shows(f, { agencySlug: 'a', routeShortName: '1', day: 'Weekday' })).toBe(false);
    // A route that didn't run that year, and another day's copy, stay off.
    expect(shows(f, { agencySlug: 'a', routeShortName: '9', day: 'Weekday' })).toBe(false);
    expect(shows(f, { agencySlug: 'a', routeShortName: '2', day: 'Saturday' })).toBe(false);
    // Other agencies are left alone.
    expect(shows(f, { agencySlug: 'b', routeShortName: '1', day: 'Weekday' })).toBe(true);
  });

  it('leaves the local lines unfiltered outside History', () => {
    expect(localFilter(null)).toBeNull();
  });
});
