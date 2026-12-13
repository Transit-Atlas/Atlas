/** CIV-4766 (Atlas-Internal#1477): a "Not in Service" notice naming a route that loses no trip is flagged. */
import { describe, expect, it } from 'vitest';
import { staleNonRevenueNoticeRoutes } from '../filterGtfs';
import type { GtfsData } from '../../types/gtfs';

const gtfs = {
  routes: [
    { route_id: 'r12', route_short_name: '12' },
    { route_id: 'r47', route_short_name: '47' },
    { route_id: '914', route_short_name: 'Event-Green' },
  ],
  trips: [
    { trip_id: 'a', route_id: 'r12', service_id: 's', trip_headsign: 'Carrollton' },
    { trip_id: 'b', route_id: 'r47', service_id: 's', trip_headsign: 'Not in Service' },
    { trip_id: 'c', route_id: '914', service_id: 's', trip_headsign: ' NOT IN SERVICE ' },
  ],
} as unknown as GtfsData;

describe('stale "Not in Service" correction notices (CIV-4766)', () => {
  it('names the routes the notice lists that lose no trip, by short name or route id', () => {
    const notices = [{ type: 'excludedNonRevenueTrips' as const, routeShortNames: ['12', '47'], routeIds: ['914', 'gone'] }];
    expect(staleNonRevenueNoticeRoutes(gtfs, ['Not in Service'], notices)).toEqual(['12', 'gone']);
  });

  it('ignores other notice types and agencies without notices', () => {
    expect(staleNonRevenueNoticeRoutes(gtfs, ['Not in Service'], [{ type: 'removedPlaceholderDestination', routeIds: ['x'] }])).toEqual([]);
    expect(staleNonRevenueNoticeRoutes(gtfs, ['Not in Service'])).toEqual([]);
  });

  it('with no agency list, the every-agency rule still counts: 47 loses its trip, 12 has none (CIV-4946)', () => {
    expect(staleNonRevenueNoticeRoutes(gtfs, [], [{ type: 'excludedNonRevenueTrips', routeShortNames: ['47', '12'] }])).toEqual(['12']);
  });
});
