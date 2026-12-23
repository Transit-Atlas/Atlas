import { render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { liveLineText, type LiveRowGap } from '../../shared/liveWording';

/**
 * CIV-3188 guard (Ryan, 2026-11-29: "Shouldn't it be showing the destinations and ranges too?"): Studio Live's route rows
 * (RouteRightNow, drawn for every route on a vehicles-only city's panel and on a route's panel) carry each destination's
 * live range from Live's reading. Fixture: YRT Viva Blue, 3 buses to Finch, gaps 10–13 min.
 */
const GAP: LiveRowGap = { from: 10, longest: 13, median: 11 };
const veh = (id: string) => ({ id, routeShortName: 'blue', agencySlug: 'yrt', directionId: 1 });
vi.mock('../hooks/useAgencies', () => ({ useAgencies: () => ({ agencies: [] }) }));
vi.mock('../hooks/useAgencyGeo', () => ({ useAgencyGeo: () => ({ type: 'FeatureCollection', features: [] }) }));
vi.mock('../hooks/useLiveTripDirections', () => ({ useLiveTripDirections: () => ({ byVehicle: null, settled: true }) }));
vi.mock('../utils/liveResolveVehicles', () => ({ resolveLiveVehicles: (vs: unknown[]) => vs }));
vi.mock('../../shared/liveScheduledHeadway', () => ({
  liveCardModelNow: () => ({ fixture: true }),
  liveCardRowKeys: () => [{ key: 'Finch' }],
  liveCardDirections: () => new Set([0, 1]),
  liveCardEstimatedOf: () => () => undefined,
  liveScheduledRowsNow: () => null,
}));
vi.mock('../../shared/liveGrouping', async orig => ({
  ...(await orig<typeof import('../../shared/liveGrouping')>()),
  routeDirectionLabels: () => new Map(),
  groupVehiclesByDirection: (vs: unknown[]) => new Map([['Finch', vs]]),
  mergeIntoCardRows: (g: unknown) => g,
  rowDirectionKey: () => 'Finch',
}));
// Live's reading hands each destination's gaps up, as it does from the route's analysis file.
vi.mock('../apps/live/components/LiveRoutePerformance', () => ({
  default: function LiveRoutePerformanceMock({ onDestinationGaps }: { onDestinationGaps?: (d: number, g: ReadonlyMap<string, LiveRowGap>) => void }) {
    useEffect(() => { onDestinationGaps?.(1, new Map([['Finch', GAP]])); }, [onDestinationGaps]);
    return null;
  },
}));
// The card's rows: draws what the panel gives each destination row (its live line).
vi.mock('../components/Interval/panels/RouteCardHeadway', () => ({
  RouteCardRows: ({ rowLive }: { rowLive: (f: { headsign: string }) => { gap?: LiveRowGap } | null }) => {
    const live = rowLive({ headsign: 'Finch' });
    return <div>{live?.gap ? liveLineText(live.gap) : 'no range'}</div>;
  },
}));

import RouteRightNow from '../apps/studio/RouteRightNow';
import type { StudioBuses } from '../apps/studio/useStudioLiveVehicles';

import type { LiveVehicle } from '../context/LiveVehiclesMapOverlay';
const noBuses: StudioBuses = { feed: { vehicles: [veh('a'), veh('b'), veh('c')] as unknown as LiveVehicle[], answered: true, down: false, error: null }, card: null, openVehicle: () => {}, closeVehicle: () => {}, following: false, toggleFollow: () => {}, setFocusIds: () => {}, openRow: null, setOpenRow: () => {}, pickVehicles: [], modeWordFor: () => 'Bus', vehicleNounFor: () => 'Bus' };

describe("Studio Live's route rows show each destination's live range (CIV-3188)", () => {
  it('draws the range the live reading measured on the destination row', async () => {
    render(<RouteRightNow buses={noBuses} slug="yrt" routeShortName="blue" />);
    expect(await screen.findByText(liveLineText(GAP))).toBeTruthy();
    expect(screen.queryByText('no range')).toBeNull();
  });
});
