import type * as maplibregl from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import type { HoveredBranch } from '../../../../hooks/useIntervalStats';
import { applyRoutePaint } from '../useRouteStyling';

/** CIV-6814: under a Shared stretch row's hover only the highlight stays bright, not the picked route's own layers. */
describe('hovering a Shared stretch row (CIV-6814)', () => {
  const opacityOf = (hoveredBranch: HoveredBranch) => {
    const opacity: Record<string, unknown> = {};
    const map = {
      getLayer: (id: string) => ({ id }),
      setPaintProperty: (id: string, name: string, value: unknown) => { if (name === 'line-opacity') opacity[id] = value; },
      setLayoutProperty: () => undefined,
      getZoom: () => 12,
    } as unknown as maplibregl.Map;
    applyRoutePaint(map, { hasRoutes: true, hasOverviewRoutes: true } as never, {
      selectedRoute: 'ttc::123', hoveredBranch, colorMode: 'default', fadeState: {}, fadeMatch: true, gateHeadwayExpr: 10,
    } as never);
    return opacity;
  };
  const row: HoveredBranch = { directionId: 0, headsigns: ['A', 'B'], isCore: true, sharedStopIds: ['a', 'b'], sharedHeadway: 10 };

  it('fades the picked route and its section colours', () => {
    const o = opacityOf(row);
    expect(o['selected-route-layer']).toBe(0.25);
    expect(o['selected-route-segments-layer']).toBe(0.25);
    // Nothing matches its full-strength case.
    expect((o['route-segments-layer'] as unknown[]).slice(0, 2)).toEqual(['case', false]);
  });

  it('leaves the route at full strength when the row has no stretch to light', () => {
    expect(opacityOf({ ...row, sharedStopIds: undefined })['selected-route-layer']).toBe(1);
    expect(opacityOf({ ...row, sharedStopIds: [] })['selected-route-layer']).toBe(1);
  });
});
