// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useRouteStyling, type RouteStylingInput } from '../useRouteStyling';

// CIV-6691 (#2002): a second default paint ran after the styling effect whenever a selection cleared, so the
// colour-vision-friendly widths (and a selected stop's focus) were lost. After a route is picked and let go, the map must
// be painted exactly as it was before the pick.
const LAYERS = ['routes-layer', 'overview-routes-layer', 'local-routes-layer'];

function fakeMap() {
  const paint: Record<string, unknown> = {};
  const map = {
    getLayer: (id: string) => (LAYERS.includes(id) ? { id } : undefined),
    getSource: () => undefined,
    setFilter: () => {}, setLayoutProperty: () => {},
    setPaintProperty: (id: string, prop: string, value: unknown) => { paint[`${id} ${prop}`] = value; },
  };
  return { map, paint: () => JSON.stringify(paint) };
}

const base = {
  agencies: [], layers: {}, q: '', period: 'all', maxHeadway: 60, tileFilter: null, selectedRoute: null,
  hoveredSearchRoute: null, hoveredBranch: null, selectedStop: null, routesForStop: null, lightMode: true, stopZoomTier: 0,
  showRouteLayers: true, liveRoutesOnly: false, filterToAgencies: false, agencyFilterSlugs: [], nightServiceView: false,
  frequentServiceView: false, historyOverlay: null, frequencySegmentOverlay: { segments: [], partialMatches: [], sharedStretchRoutes: [] },
  colorMode: 'default', colorVisionFriendly: false, onDemandFocus: null,
} as unknown as RouteStylingInput;

function pickAndClear(input: Partial<RouteStylingInput>) {
  const { map, paint } = fakeMap();
  const ref = { current: map as never };
  const { rerender } = renderHook((p: RouteStylingInput) => useRouteStyling(ref, true, p), { initialProps: { ...base, ...input } });
  const before = paint();
  rerender({ ...base, ...input, selectedRoute: 'a::1' });
  const picked = paint();
  rerender({ ...base, ...input });
  return { before, picked, after: paint() };
}

describe('a cleared selection paints the map as it was (CIV-6691)', () => {
  it('keeps the colour-vision-friendly widths', () => {
    const plain = pickAndClear({});
    const friendly = pickAndClear({ colorVisionFriendly: true });
    expect(friendly.before).not.toBe(plain.before);
    expect(friendly.picked).not.toBe(friendly.before);
    expect(friendly.after).toBe(friendly.before);
    expect(plain.after).toBe(plain.before);
  });

  it("keeps a selected stop's routes standing out", () => {
    const stop = pickAndClear({
      selectedStop: 'a::s1', routesForStop: { siblingIdsByAgency: { a: new Set(['s1']) } } as never,
    });
    expect(stop.before).not.toBe(pickAndClear({}).before);
    expect(stop.after).toBe(stop.before);
  });
});
