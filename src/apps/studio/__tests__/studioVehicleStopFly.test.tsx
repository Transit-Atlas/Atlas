// A stop opened from a vehicle card, when it is off screen, moves the map to it as opening the vehicle did and ends
// Follow, so the map does not go straight back to the bus, on Studio's Live and on main Live alike; a stop already in
// view asks for no fly at all on either page, and Follow ends all the same.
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
import { useSelectionFraming } from '../../../components/Interval/map/useSelectionFraming';

const ROWS = [{ route: '601', shortName: 'blue' }];
beforeEach(() => { overlay = null; window.history.replaceState(null, '', '/studio/live/yrt/601'); });

describe("a stop opened from Studio's vehicle card (off screen)", () => {
  it('flies the map to the stop and ends Follow', () => {
    const { result } = renderHook(() => useStudioLiveVehicles('yrt', '601', () => {}, ROWS));
    act(() => result.current.buses.openVehicle(feed.vehiclesBySlug.yrt[0]));
    act(() => result.current.buses.toggleFollow());
    expect(result.current.buses.following).toBe(true);
    act(() => result.current.buses.flyToStop?.([-79.5, 43.9]));
    expect(overlay!.stopFly).toMatchObject({ lon: -79.5, lat: 43.9 });
    expect(typeof overlay!.stopFly!.ts).toBe('number');
    expect(result.current.buses.following).toBe(false);
    expect(overlay!.followVehicle).toBeNull();
  });
  it('ends Follow with no fly when the stop is already in view', () => {
    const { result } = renderHook(() => useStudioLiveVehicles('yrt', '601', () => {}, ROWS));
    act(() => result.current.buses.openVehicle(feed.vehiclesBySlug.yrt[0]));
    act(() => result.current.buses.toggleFollow());
    expect(result.current.buses.following).toBe(true);
    act(() => result.current.buses.endFollow?.());
    expect(result.current.buses.following).toBe(false);
    expect(overlay!.stopFly ?? null).toBeNull();
  });
  it('Studio asks for the fly only when the stop is outside the map bounds, and main Live ends Follow on its stop click', () => {
    const read = (p: string) => readFileSync(join(import.meta.dirname, '../..', p), 'utf8');
    const live = read('studio/Live.tsx');
    const open = live.slice(live.indexOf('const openVehicleStop'), live.indexOf('const figures'));
    expect(open).toContain('bounds.w');
    expect(open).toContain('bounds.e');
    expect(open).toContain('bounds.s');
    expect(open).toContain('bounds.n');
    expect(open).toContain('flyToStop?.(stop.lonLat)');
    expect(open).toContain('endFollow?.()');
    const layer = readFileSync(join(import.meta.dirname, '../../../components/Interval/map/useLiveVehiclesLayer.ts'), 'utf8');
    const fly = layer.slice(layer.indexOf('liveOverlay?.stopFly'));
    expect(fly.slice(0, fly.indexOf('}, ['))).toContain('frameRoute(');
    const main = read('live/LiveVehicles.tsx');
    expect(main).toMatch(/const handleStopClick = \(compositeId: string\) => \{ endFollow\(\); onStopClick\?\.\(compositeId\); \};/);
    expect(main).toContain('onStopClick={handleStopClick}');
  });
});

describe('main Live frames a picked stop only when it is off screen', () => {
  const stopLayers = { ttc: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [-79.4, 43.65] }, properties: { stopId: 'S1' } }] } } as never;
  const frameStop = (inside: boolean) => {
    const map = { flyTo: vi.fn(), getZoom: () => 10, getBounds: () => ({ contains: () => inside }) };
    renderHook(() => useSelectionFraming({ current: map } as never, true, { agencies: [], layers: stopLayers, selectedRoute: null, selectedStop: 'ttc::S1', initialOnDemandSlug: null, regionalView: undefined as never }));
    return map;
  };
  it('a stop already in view does not move or zoom the map', () => {
    expect(frameStop(true).flyTo).not.toHaveBeenCalled();
  });
  it('a stop off screen flies the map to it at street level', () => {
    expect(frameStop(false).flyTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-79.4, 43.65], zoom: 16 }));
  });
});
