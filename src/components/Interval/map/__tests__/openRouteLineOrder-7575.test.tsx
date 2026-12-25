// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { expression as styleExpression } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import { ROUTE_LINE_LAYER_FADE } from '../routeStyle';
import { useRouteStyling, type RouteStylingInput } from '../useRouteStyling';

// CIV-7575: with a route open, a line of it with no steady frequency (grey) covered its frequent line, because the open
// route's own layer had no draw order. It takes the main map's: the most frequent line on top.
function drawOrders(input: Partial<RouteStylingInput> = {}): Record<string, unknown> {
  const orders: Record<string, unknown> = {};
  const map = {
    getLayer: (id: string) => ({ id }), getSource: () => undefined, setFilter: () => {}, setPaintProperty: () => {},
    setLayoutProperty: (id: string, prop: string, value: unknown) => { if (prop === 'line-sort-key') orders[id] = value; },
  };
  renderHook(() => useRouteStyling({ current: map as never }, true, {
    agencies: [], layers: {}, q: '', period: 'overnight', maxHeadway: Infinity, tileFilter: null, selectedRoute: 'ttc::320',
    hoveredSearchRoute: null, hoveredBranch: null, selectedStop: null, routesForStop: null, lightMode: true, stopZoomTier: 0,
    showRouteLayers: true, liveRoutesOnly: false, filterToAgencies: false, agencyFilterSlugs: [], nightServiceView: false,
    frequentServiceView: false, historyOverlay: null, frequencySegmentOverlay: { segments: [], partialMatches: [], sharedStretchRoutes: [] },
    colorMode: 'default', colorVisionFriendly: false, onDemandFocus: null, ...input,
  } as unknown as RouteStylingInput));
  return orders;
}
const rankIn = (order: unknown) => (properties: Record<string, unknown>): number => {
  const made = styleExpression.createExpression(order as never, 'layers[0].layout.line-sort-key');
  if (made.result !== 'success') throw new Error('the layer has no draw order');
  return made.value.evaluate({ zoom: 12 }, { type: 'LineString', properties } as never) as number;
};

// Pieces of the open route: each holds only its colour, no frequency to order by, as the main map's own pieces do.
const PIECES = ['selected-route-segments-layer', 'selected-route-stretch-layer', 'shared-hover-segments-layer'];
const openRouteLayers = Object.entries(ROUTE_LINE_LAYER_FADE).filter(([id, kind]) => kind === 'the-selection' && !PIECES.includes(id)).map(([id]) => id);

// TTC 320, weekdays 2 to 6 AM, as the live tiles hold it (release-my307ee9).
const route = { agencySlug: 'ttc', routeId: '320', day: 'Weekday', tier: '15', nightService: true, wdpch_overnight: 15, rv_overnight: 15, rr_overnight: true, tv_overnight: 15 };
const toSteeles = { ...route, hps_overnight: false, hph_overnight: 5, pch_overnight: 89 };
const toEglinton = { ...route, hph_overnight: 999999, pch_overnight: 999999 };

describe("an open route's lines are ordered as on the main map (CIV-7575)", () => {
  it.each(openRouteLayers)('%s draws the line every 15 minutes over the one with no steady frequency', id => {
    const rank = rankIn(drawOrders()[id]);
    expect(rank(toSteeles)).toBeGreaterThan(rank(toEglinton));
  });

  it.each([['the schedule', {}], ['Live', { liveRoutesOnly: true, liveGaps: {} }]])('every layer of the open route has the main map\'s own order (%s)', (_view, input) => {
    const orders = drawOrders(input as Partial<RouteStylingInput>);
    expect(openRouteLayers).toEqual(expect.arrayContaining(['selected-route-layer', 'selected-local-route-layer']));
    expect(orders['routes-layer']).toBeDefined();
    for (const id of openRouteLayers) expect(orders[id], `${id} has no draw order`).toEqual(orders['routes-layer']);
  });
});
