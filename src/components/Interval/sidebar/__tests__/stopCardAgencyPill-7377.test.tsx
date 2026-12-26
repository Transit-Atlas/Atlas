// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { stopCardDataProps, useStopCardData } from '../useStopCardData';
import { stopRoutePeriodBit } from '../../../../../shared/stopRoutePeriods';

vi.mock('../../../../lib/agencyGeo', () => ({ fetchAgencyStopEdges: () => Promise.resolve(null) }));

// CIV-7377: at a stop served by two agencies, one agency's pill stayed applied in a period where it has no routes, so the card
// had no rows, no message and (with one agency left) no pill to clear.
const layer = (slug: string, agencyName: string, bits: number): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-79, 43] },
      properties: { agencySlug: slug, stopId: '1', stopName: 'Main St', hubId: 'h', routeIds: ['10'], routePeriodBits: [bits] },
    },
    {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[-79, 43], [-79, 43.1]] },
      properties: { agencySlug: slug, agencyName, routeId: '10', routeShortName: `${slug}10`, routeType: 3, day: 'Weekday' },
    },
  ],
});
const am = stopRoutePeriodBit('Weekday', 'amPeak');
const midday = stopRoutePeriodBit('Weekday', 'midday');
const layers = { alpha: layer('alpha', 'Alpha', am | midday), beta: layer('beta', 'Beta', midday) };

describe('the stop card agency pill (CIV-7377)', () => {
  const card = () => renderHook(
    ({ period }: { period: 'amPeak' | 'midday' }) => stopCardDataProps(useStopCardData({
      layers, selectedStop: 'alpha::1', currentDay: 'Weekday', period, agencies: [], stopAgencyFilter: 'Beta',
    })),
    { initialProps: { period: 'midday' } },
  );
  const names = (routes: ReadonlyArray<{ agencyName: string }>) => routes.map(r => r.agencyName);

  it('keeps the pick while the picked agency has routes', () => {
    const { result } = card();
    expect(result.current.stopAgencyFilter).toBe('Beta');
    expect(names(result.current.filteredStopRoutes)).toEqual(['Beta']);
  });

  it('shows every agency, pills and rows alike, where the picked agency has none in the new period', () => {
    const { result, rerender } = card();
    rerender({ period: 'amPeak' });
    expect(result.current.stopAgencyFilter).toBeNull();
    expect(names(result.current.filteredStopRoutes)).toEqual(['Alpha']);
  });
});
