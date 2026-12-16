// CIV-6094: with Streetcar picked on Studio's Live the list left 10 routes while the map still drew every vehicle.
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { LiveVehicle, LiveVehiclesMapOverlay } from '../../../context/LiveVehiclesMapOverlay';

const v = (id: string, routeShortName: string) => ({ id, routeShortName, agencySlug: 'ttc', headsign: 'East', directionId: 0, lat: 43.6, lon: -79.4, status: 'on_time', tripId: id, tsEpoch: 1 }) as unknown as LiveVehicle;
const feed = { vehiclesBySlug: { ttc: [v('a', '504'), v('b', '7')] }, degradedBySlug: {}, errorBySlug: {} };
let overlay: LiveVehiclesMapOverlay | null = null;
const setOverlay = (o: LiveVehiclesMapOverlay | null) => { overlay = o; };
vi.mock('../../../hooks/useLiveFeeds', () => ({ useLiveFeeds: () => feed }));
vi.mock('../../../hooks/useAgencyGeo', () => ({ useAgencyGeo: () => undefined }));
vi.mock('../../../hooks/useAgencies', () => ({ useAgencies: () => ({ agencies: [] }) }));
vi.mock('../../../context/LiveVehiclesMapOverlay', async orig => ({ ...(await orig<object>()), useLiveVehiclesMapOverlay: () => ({ overlay: null, setOverlay }) }));

import { useStudioLiveVehicles } from '../useStudioLiveVehicles';

const ROWS: [] = [];
const drawn = () => overlay!.vehicles.map(x => x.id);
beforeEach(() => { overlay = null; window.history.replaceState(null, '', '/studio/live/ttc'); });

it('a picked mode leaves only its vehicles and lines on the map, and the pills still count from every vehicle', () => {
  const { result } = renderHook(() => useStudioLiveVehicles('ttc', null, () => {}, ROWS));
  expect(drawn()).toEqual(['a', 'b']);
  expect(overlay!.onlyRoutes).toBeNull();
  act(() => result.current.setModeRoutes(new Set(['504', '501'])));
  expect(drawn()).toEqual(['a']);
  expect(overlay!.onlyRoutes).toEqual({ agencySlug: 'ttc', names: ['501', '504'] });
  expect(result.current.vehicles).toHaveLength(2);
  act(() => result.current.setModeRoutes(null));
  expect(drawn()).toEqual(['a', 'b']);
  expect(overlay!.onlyRoutes).toBeNull();
});
