// CIV-6003 (Ryan: "i literally asked for these both to be brought up to parity"): Studio's Live follows a vehicle as main Live does, with
// the same state, card icon and map overlay.
import { act, renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveVehicle, LiveVehiclesMapOverlay } from '../../../context/LiveVehiclesMapOverlay';

const v = (id: string) => ({ id, routeShortName: 'blue', agencySlug: 'yrt', headsign: 'Finch', directionId: 0, lat: 43.8, lon: -79.4, status: 'on_time', tripId: id, tsEpoch: 1 }) as unknown as LiveVehicle;
const feed = { vehiclesBySlug: { yrt: [v('a'), v('b')] }, degradedBySlug: {}, errorBySlug: {} };
let overlay: LiveVehiclesMapOverlay | null = null;
const setOverlay = (o: LiveVehiclesMapOverlay | null) => { overlay = o; };
vi.mock('../../../hooks/useLiveFeeds', () => ({ useLiveFeeds: () => feed }));
vi.mock('../../../hooks/useAgencyGeo', () => ({ useAgencyGeo: () => undefined }));
vi.mock('../../../hooks/useAgencies', () => ({ useAgencies: () => ({ agencies: [] }) }));
vi.mock('../../../context/MapRoutes', () => ({ useMapRoutesFor: () => null, onMapRoutes: (x: unknown) => x }));
vi.mock('../../../context/LiveVehiclesMapOverlay', async orig => ({ ...(await orig<object>()), useLiveVehiclesMapOverlay: () => ({ overlay: null, setOverlay }) }));

import { useStudioLiveVehicles } from '../useStudioLiveVehicles';

const ROWS = [{ route: '601', shortName: 'blue' }];
const page = () => renderHook(() => useStudioLiveVehicles('yrt', '601', () => {}, ROWS));
beforeEach(() => { overlay = null; window.history.replaceState(null, '', '/studio/live/yrt/601'); });

describe("Studio's Live follows a vehicle (CIV-6003)", () => {
  it('on and off from the card, and off when the map is dragged', () => {
    const { result } = page();
    act(() => result.current.buses.openVehicle(feed.vehiclesBySlug.yrt[0]));
    expect(result.current.buses.following).toBe(false);
    act(() => result.current.buses.toggleFollow());
    expect(result.current.buses.following).toBe(true);
    expect(overlay!.followVehicle).toEqual({ agencySlug: 'yrt', id: 'a' });
    act(() => overlay!.onFollowEnd!());
    expect(result.current.buses.following).toBe(false);
    act(() => result.current.buses.toggleFollow());
    act(() => result.current.buses.toggleFollow());
    expect(overlay!.followVehicle).toBeNull();
  });
  it("ends when the vehicle's card closes or another opens", () => {
    const { result } = page();
    act(() => result.current.buses.openVehicle(feed.vehiclesBySlug.yrt[0]));
    act(() => result.current.buses.toggleFollow());
    act(() => result.current.buses.openVehicle(feed.vehiclesBySlug.yrt[1]));
    expect(result.current.buses.following).toBe(false);
    act(() => result.current.buses.toggleFollow());
    act(() => result.current.buses.closeVehicle());
    expect(overlay!.followVehicle).toBeNull();
  });
  it('one Follow for both pages, on the same card', () => {
    const read = (p: string) => readFileSync(join(import.meta.dirname, '../..', p), 'utf8');
    for (const f of ['live/liveVehicles/useLiveSelectedRoute.ts', 'studio/useStudioLiveVehicles.ts']) expect(read(f), f).toContain('useFollowVehicle(');
    for (const f of ['live/LiveVehicles.tsx', 'studio/RouteRightNow.tsx']) expect(read(f), f).toMatch(/onFollow=\{/);
  });
});
