import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ShapeProperties } from '../../../../hooks/useIntervalStats';

const spies = vi.hoisted(() => ({ reading: 0, facts: 0 }));
vi.mock('../../../../../shared/routeReading', async importOriginal => {
  const real = await importOriginal<typeof import('../../../../../shared/routeReading')>();
  return { ...real, routeReading: (...args: Parameters<typeof real.routeReading>) => { spies.reading++; return real.routeReading(...args); } };
});
vi.mock('../../../../../shared/routeFacts', async importOriginal => {
  const real = await importOriginal<typeof import('../../../../../shared/routeFacts')>();
  return { ...real, buildRouteFacts: (...args: Parameters<typeof real.buildRouteFacts>) => { spies.facts++; return real.buildRouteFacts(...args); } };
});

import { useSuggestedRoutes } from '../useSuggestedRoutes';

// CIV-4184 (#2188): focusing the search box and typing froze the page while the suggestions rescanned every route's
// features once per feature. The scan stays linear, reads each route once, and doesn't rerun for the same agencies.
const ROUTES = 40;
const SHAPES_PER_ROUTE = 6;
const layer = (): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: Array.from({ length: ROUTES * SHAPES_PER_ROUTE }, (_, i) => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
    properties: { routeId: `r${i % ROUTES}`, routeShortName: String(i % ROUTES), routeLongName: `Route ${i % ROUTES}`, headway: 10, day: 'Weekday' } as Partial<ShapeProperties>,
  })),
});

const props = (drawn: readonly string[], layers: Record<string, GeoJSON.FeatureCollection>) => ({
  nonCorridorLayers: layers, searchFocused: true, drawnAgencySlugs: drawn, currentDay: 'Weekday' as const, period: 'midday' as const,
  recentlyViewed: [], compareActive: false, compareSideB: null,
});

describe('search suggestions stay cheap on focus and while typing', () => {
  it('reads each route once and builds route facts a bounded number of times per feature', () => {
    spies.reading = 0; spies.facts = 0;
    const layers = { demo: layer() };
    const { result } = renderHook(() => useSuggestedRoutes(props(['demo'], layers)));
    expect(result.current.notableRoutes.length).toBeGreaterThan(0);
    expect(spies.reading).toBe(ROUTES);
    expect(spies.facts).toBeLessThanOrEqual(2 * ROUTES * SHAPES_PER_ROUTE);
  });

  it('a re-render with a new array of the same agencies (a keystroke) does not rescan', () => {
    const layers = { demo: layer() };
    const { rerender } = renderHook(({ drawn }) => useSuggestedRoutes(props(drawn, layers)), { initialProps: { drawn: ['demo'] as readonly string[] } });
    spies.reading = 0; spies.facts = 0;
    rerender({ drawn: ['demo'] });
    rerender({ drawn: ['demo'] });
    expect(spies.reading).toBe(0);
    expect(spies.facts).toBe(0);
  });
});
