// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useStopCardData } from '../useStopCardData';

vi.mock('../../../../lib/agencyGeo', () => ({ fetchAgencyStopEdges: () => Promise.resolve(null) }));

// CIV-7749: the stop card's Nearby routes lists a route with a trip or two only where its own stop card gives it no wait. Made-up stops.
const point = (stopId: string, routeIds: string[], lat: number): GeoJSON.Feature => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-79, lat] }, properties: { agencySlug: 't', stopId, stopName: `${stopId} St`, routeIds } });
const row = (routeId: string, over: Record<string, unknown> = {}): GeoJSON.Feature => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[-79, 43], [-79, 43.01]] },
  properties: { agencySlug: 't', routeId, routeShortName: routeId, routeType: 3, day: 'Weekday', agencyName: 'T', directionId: 0, headsign: 'Downtown', headway: null, periodHeadways: {}, departuresByHour: { 12: 1 }, stopOrder: ['Oak', 'END'], stopOwnDepartures: { Oak: { midday: 1, amPeak: 1 } }, ...over },
});
const wait = { stopHeadways: { Oak: 15 }, stopPeriodHeadways: { Oak: { midday: 15 } }, stopOwnPeriodHeadways: { Oak: { midday: 15 } }, stopOwnDepartures: { Oak: { midday: 4, amPeak: 1 } }, departuresByHour: { 7: 1, 12: 1 } };

describe('the stop card\'s Nearby routes and a route with a trip or two (CIV-7749)', () => {
  const nearby = (over: Record<string, unknown>) => {
    const layers = { t: { type: 'FeatureCollection' as const, features: [point('Main', ['9'], 43), point('Oak', ['1'], 43.0015), row('9', { stopOrder: ['Main', 'END'], stopOwnDepartures: { Main: { midday: 1 } } }), row('1', over)] } };
    return renderHook(({ period }: { period: 'amPeak' | 'midday' }) => useStopCardData({ layers, selectedStop: 't::Main', currentDay: 'Weekday', period, agencies: [], stopAgencyFilter: null }), { initialProps: { period: 'midday' } });
  };
  const names = (hook: ReturnType<typeof nearby>) => hook.result.current.nearbyConnections.map(c => c.routeShortName);
  it('lists it where its card gives a trip count', () => expect(names(nearby({}))).toEqual(['1']));
  it('leaves it out where its card gives a wait, and only in that part of the day', () => {
    const hook = nearby(wait);
    expect(names(hook)).toEqual([]);
    hook.rerender({ period: 'amPeak' });
    expect(names(hook)).toEqual(['1']);
  });
});
