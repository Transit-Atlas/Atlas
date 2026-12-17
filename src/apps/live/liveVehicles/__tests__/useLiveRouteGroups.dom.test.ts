/**
 * Live's route list relearns its routes' long names from the layers only when the layers change: a poll
 * (new vehicles) or a keystroke in the search box must not rescan every feature of every loaded agency,
 * which is what grouping by (allVehicles, query, layers) did on every poll and keystroke.
 */
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useLiveRouteGroups } from '../useLiveRouteGroups';
import type { LiveVehicle } from '../../../../context/LiveVehiclesMapOverlay';

let nameReads = 0;
const routeFeature = (routeShortName: string, routeLongName: string) => {
  const properties = { routeLongName };
  Object.defineProperty(properties, 'routeShortName', { get: () => { nameReads += 1; return routeShortName; } });
  return { type: 'Feature', geometry: null, properties } as unknown as GeoJSON.Feature;
};
const layers = { ttc: { type: 'FeatureCollection', features: [routeFeature('7', 'Bathurst')] } } as unknown as Record<string, GeoJSON.FeatureCollection>;
const NO_LAYERS: Record<string, GeoJSON.FeatureCollection> = {};
const vehicle = (id: string, status = 'on_time') => ({ id, agencySlug: 'ttc', routeShortName: '7', status }) as unknown as LiveVehicle;

describe('useLiveRouteGroups reads the route names once per layers change', () => {
  it('a poll and a search keystroke with the same layers do not rescan the features', () => {
    const { result, rerender } = renderHook(
      ({ vehicles, query }: { vehicles: LiveVehicle[]; query: string }) => useLiveRouteGroups(vehicles, query, layers, NO_LAYERS),
      { initialProps: { vehicles: [vehicle('v1')], query: '' } },
    );
    expect(result.current).toHaveLength(1);
    expect(result.current[0].lateCount).toBe(0);
    expect(result.current[0].displayName).toContain('Bathurst');
    const readsAfterFirstRender = nameReads;
    expect(readsAfterFirstRender).toBeGreaterThan(0);

    // A poll hands over new vehicles, and typing narrows the query; the layers (and their names) are untouched.
    rerender({ vehicles: [vehicle('v2', 'late'), vehicle('v3')], query: '7' });

    expect(result.current[0].vehicles.map(v => v.id)).toEqual(['v2', 'v3']);
    expect(result.current[0]).toMatchObject({ lateCount: 1, dominantStatus: 'late' });
    expect(result.current[0].displayName).toContain('Bathurst');
    expect(nameReads).toBe(readsAfterFirstRender);
  });
});
