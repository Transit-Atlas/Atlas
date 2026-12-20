import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../../hooks/useIntervalStats';
import { useAgencyModePills } from '../../../components/Interval/agencyCard/useAgencyModePills';
import { NO_LIST_FILTERS } from '../../../components/Interval/agencyCard/agencyRoutes';
import { LIVE_MODE_NO_LIVE_DATA, LIVE_MODE_NO_VEHICLES_IN_VIEW } from '../../../../shared/noticeCopy';
import { ROUTE_TYPE } from '../../../../shared/rules/modes';

// CIV-6087 on Studio Live's vehicles-only page: its pills count the routes running now and grey a mode with none (CIV-6094,
// Ryan picked greyed out over gone), as Live's full card does, so a pill never picks an empty list.
const SLUG = 'demo';
const route = (shortName: string, routeType: number) => ({
  type: 'Feature' as const,
  geometry: { type: 'LineString' as const, coordinates: [[-79.4, 43.65], [-79.39, 43.66]] },
  properties: {
    routeId: `R-${shortName}`, directionId: 0, tier: '15', serviceClass: 'regular', headway: 10,
    headwayByPeriod: { amPeak: 10, midday: 10, pmPeak: 10, evening: 10, late: null, overnight: null },
    routeShortName: shortName, routeLongName: `Route ${shortName}`, routeType, day: 'Weekday', headsign: 'Downtown',
  } as unknown as ShapeProperties,
});
const layers = { [SLUG]: { type: 'FeatureCollection' as const, features: [route('1', ROUTE_TYPE.BUS), route('501', ROUTE_TYPE.TRAM), route('504', ROUTE_TYPE.TRAM)] } };
const pills = (listed: string[], sent: string[]) => renderHook(() => useAgencyModePills({
  layers: layers as never, slug: SLUG, day: 'Weekday', period: 'all', filters: NO_LIST_FILTERS,
  live: { listed: new Set(listed), sent: new Set(sent) },
}));

describe('vehicles-only pills count and grey like Live\'s full card (CIV-6087, CIV-6094)', () => {
  it('a mode with nothing running is greyed with no count, and picking it filters nothing', () => {
    const { result } = pills(['1'], ['1']);
    const tram = result.current.routeFilters.find(f => f.count === 0);
    expect(tram).toBeDefined();
    expect(tram).toMatchObject({ disabled: true, reason: LIVE_MODE_NO_LIVE_DATA });
    act(() => result.current.setActiveFilter(tram!.key));
    expect(result.current.activeFilter).toBeNull();
    expect(result.current.filteredRoutes.map(r => r.shortName).sort()).toEqual(['1', '501', '504']);
  });
  it('says no vehicle is out where the feed sends the mode but none is running now', () => {
    const { result } = pills(['1'], ['1', '501']);
    expect(result.current.routeFilters.find(f => f.count === 0)).toMatchObject({ disabled: true, reason: LIVE_MODE_NO_VEHICLES_IN_VIEW });
  });
  it('a mode with a vehicle out counts only the routes running, and picking it keeps to them', () => {
    const { result } = pills(['1', '501'], ['1', '501', '504']);
    const tram = result.current.routeFilters.find(f => !('disabled' in f && f.disabled) && f.count === 1);
    expect(tram).toBeDefined();
    act(() => result.current.setActiveFilter(tram!.key));
    expect(result.current.activeFilter).toBe(tram!.key);
    expect(result.current.filteredRoutes.every(r => r.shortName === '501' || r.shortName === '504')).toBe(true);
  });
});
