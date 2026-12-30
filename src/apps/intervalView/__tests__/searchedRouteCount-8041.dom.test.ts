import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Agency } from '../../../App';
import { useIntervalStats, type AgencyLayers, type IntervalFilters } from '../../../hooks/useIntervalStats';
import { useSearchedRouteCount } from '../useSearchedRouteCount';

const agencies = [{ slug: 'ttc', name: 'TTC' }, { slug: 'yrt', name: 'York Region Transit' }, { slug: 'kingston', name: 'Kingston Transit' }] as Agency[];
const route = (routeId: string, routeLongName: string, over: Record<string, unknown> = {}): GeoJSON.Feature => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[-79.4, 43.65], [-79.39, 43.66]] },
  properties: { day: 'Weekday', routeId, routeShortName: routeId, routeLongName, headway: 10, tier: '10', headwayByPeriod: { midday: 10 }, ...over },
});
const layers: AgencyLayers = {
  // The 504 has a line each way: one route.
  ttc: { type: 'FeatureCollection', features: [route('504', 'King', { directionId: 0 }), route('504', 'King', { directionId: 1 }), route('501', 'Queen'), route('97', 'Yonge')] },
  yrt: { type: 'FeatureCollection', features: [route('99', 'Yonge')] },
};
const bounds = { n: 43.7, s: 43.6, e: -79.3, w: -79.5 };
const count = (typed: string, off = false) => renderHook(() => {
  const on = new Set(['ttc', 'yrt']);
  const { stats, matchingRoutes, q } = useIntervalStats(layers, { query: typed, maxHeadway: Infinity, agencies: on, modes: new Set(), day: 'Weekday', period: 'midday', selectedStop: null, bounds } as IntervalFilters);
  return { shown: useSearchedRouteCount({ off, routes: matchingRoutes, typed: q, agencies, layers, selected: on, bounds }), matching: stats?.matching };
}).result.current;

describe('CIV-8041: the route count follows the search', () => {
  it('counts the routes the map draws for the text, each once', () => {
    expect([count('504').shown, count('King').shown, count('Yonge').shown]).toEqual([1, 1, 2]);
  });
  it('counts all of a named agency\'s routes, as the map keeps them', () => {
    expect(count('York Region').shown).toBe(1);
  });
  it('counts every route with nothing typed, or where the text finds none and the lines stay', () => {
    expect([count('').shown, count('King St').shown, count('9999').shown]).toEqual([4, 4, 4]);
  });
  it('leaves the filters\' own count as it was, and is off where the count comes from the drawn lines', () => {
    expect(count('504').matching).toBe(4);
    expect(count('504', true).shown).toBeNull();
  });
});
