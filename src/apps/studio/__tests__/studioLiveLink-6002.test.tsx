// CIV-6002 (Ryan: "i literally asked for these both to be brought up to parity"): a link to Studio's Live reopens the same vehicle or
// direction, through main Live's own link (useLiveViewUrl).
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';

const v = (id: string, routeShortName: string) => ({ id, routeShortName, agencySlug: 'yrt', headsign: 'Finch', directionId: 0, lat: 43.8, lon: -79.4, status: 'on_time', tripId: id, tsEpoch: 1 }) as unknown as LiveVehicle;
const feed = { vehiclesBySlug: { yrt: [v('a', 'blue'), v('c', '99')] }, degradedBySlug: {}, errorBySlug: {} };
vi.mock('../../../hooks/useLiveFeeds', () => ({ useLiveFeeds: () => feed }));
vi.mock('../../../hooks/useAgencyGeo', () => ({ useAgencyGeo: () => undefined }));
vi.mock('../../../hooks/useAgencies', () => ({ useAgencies: () => ({ agencies: [] }) }));
vi.mock('../../../context/LiveVehiclesMapOverlay', async orig => ({ ...(await orig<object>()), useLiveVehiclesMapOverlay: () => ({ overlay: null, setOverlay: () => {} }) }));
vi.mock('../../../context/MapRoutes', () => ({ useMapRoutesFor: () => null, onMapRoutes: (x: unknown) => x }));

import { useStudioLiveVehicles } from '../useStudioLiveVehicles';

const ROWS = [{ route: '601', shortName: 'blue' }];
const at = (query: string) => window.history.replaceState(null, '', `/studio/live/yrt/601?lat=43.8${query}`);
const param = (k: string) => new URLSearchParams(window.location.search).get(k);
const page = () => renderHook(({ route }: { route: string | null }) => useStudioLiveVehicles('yrt', route, () => {}, ROWS), { initialProps: { route: '601' as string | null } });
beforeEach(() => at(''));

describe("Studio's Live keeps the open vehicle and direction in its link (CIV-6002)", () => {
  it('writes them, and takes them out when they close', () => {
    const { result, rerender } = page();
    act(() => result.current.buses.setOpenRow('Finch'));
    expect(param('group')).toBe('Finch');
    act(() => result.current.buses.openVehicle(feed.vehiclesBySlug.yrt[0]));
    expect([param('vehicle'), param('group')]).toEqual(['a', 'Finch']);
    act(() => result.current.buses.closeVehicle());
    expect([param('vehicle'), param('group')]).toEqual([null, 'Finch']);
    rerender({ route: null });
    expect(param('group')).toBeNull();
    expect(param('lat')).toBe('43.8');
    rerender({ route: '601' });
    expect(result.current.buses.openRow).toBeNull();
  });
  it('reopens them from a link', () => {
    at('&vehicle=a&group=Finch');
    const { result } = page();
    expect(result.current.buses.card).toMatchObject({ id: 'a' });
    expect(result.current.buses.openRow).toBe('Finch');
    expect([param('vehicle'), param('group')]).toEqual(['a', 'Finch']);
  });
  it("opens the route alone when the vehicle isn't on it any more", () => {
    at('&vehicle=c');
    const { result } = page();
    expect(result.current.buses.card).toBeNull();
    expect(param('vehicle')).toBeNull();
  });
  it('leaves the address clean when the page closes', () => {
    at('&vehicle=a&group=Finch');
    page().unmount();
    expect([param('vehicle'), param('group'), param('lat')]).toEqual([null, null, '43.8']);
  });
});
