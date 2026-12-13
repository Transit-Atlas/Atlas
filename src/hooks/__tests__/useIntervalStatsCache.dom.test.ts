import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ irregular: 0 }));
vi.mock('../../../shared/irregularRoutes', async importOriginal => {
  const real = await importOriginal<typeof import('../../../shared/irregularRoutes')>();
  return {
    ...real,
    isHiddenByIrregularFilter: (...args: Parameters<typeof real.isHiddenByIrregularFilter>) => { calls.irregular++; return real.isHiddenByIrregularFilter(...args); },
  };
});

import { useIntervalStats } from '../useIntervalStats';
import type { AgencyLayers } from '../useAgencyData';

// CIV-4193: an agency joining the map (search prefetches while typing) filters only itself. The route filter and the
// irregular-route check (isHiddenByIrregularFilter, read by both) don't rerun over agencies already on the map.
const FEATURES = 50;
const agencyLayer = (slug: string): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: Array.from({ length: FEATURES }, (_, i) => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
    properties: { day: 'Weekday', routeId: `${slug}-${i}`, routeShortName: String(i), headway: 10, tier: '10', agencySlug: slug },
  })),
});

const filters = {
  query: '', maxHeadway: 60, agencies: new Set(['a', 'b', 'c', 'solo']), modes: new Set<number>(), day: 'Weekday', period: 'midday',
  hideSpan: true, bounds: { s: -90, w: -180, n: 90, e: 180 },
} as unknown as Parameters<typeof useIntervalStats>[1];

describe('agencies joining the map filter only themselves', () => {
  it('adding agency b does not refilter agency a', () => {
    // One agency's worth: a hook that sees only one agency.
    calls.irregular = 0;
    renderHook(() => useIntervalStats({ solo: agencyLayer('solo') } as AgencyLayers, filters));
    const oneAgency = calls.irregular;
    expect(oneAgency).toBeGreaterThan(0);

    const a = agencyLayer('a');
    const b = agencyLayer('b');
    const { rerender } = renderHook(({ layers }) => useIntervalStats(layers, filters), { initialProps: { layers: { a, b } as AgencyLayers } });
    calls.irregular = 0;
    rerender({ layers: { a, b, c: agencyLayer('c') } });
    // Each reader (the counts, the two filtered layers, the irregular lines) reads only the newcomer: a third agency costs
    // one agency's worth. Without the caches every reader rescanned all three (three times as many reads).
    expect(calls.irregular).toBeLessThanOrEqual(oneAgency);
  });
});
