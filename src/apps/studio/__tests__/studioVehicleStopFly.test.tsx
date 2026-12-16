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
    expect(open).toContain('flyToStop?.(lonLat)');
    expect(open).toContain('endFollow?.()');
    // A vehicle going the other way than the shown direction pill: its direction becomes the shown one, so the
    // pick resolves there. The direction is read from the analysis's own stop list (the pills' numbering), with
    // the vehicle's direction as a fallback, and the stop's place from that list when the shown model has none.
    expect(open).toContain('m.v3?.stops.find(s => s.stopId === stopId)');
    expect(open).toContain('setDir(analysisStop.directionId)');
    expect(open).toContain('m.ids.includes(directionId)');
    expect(open).toContain('setDir(directionId)');
    expect(open).toContain('f.properties?.stopId === stopId');
    expect(open).toContain('geoPoint.coordinates');
    const card = read('live/liveVehicles/LiveVehicleCard.tsx');
    expect(card).toContain('onStopClick(compositeId, cardVehicle.directionId ?? null)');
    const layer = readFileSync(join(import.meta.dirname, '../../../components/Interval/map/useLiveVehiclesLayer.ts'), 'utf8');
    const fly = layer.slice(layer.indexOf('liveOverlay?.stopFly'));
    expect(fly.slice(0, fly.indexOf('}, ['))).toContain('frameRoute(');
    const main = read('live/LiveVehicles.tsx');
    expect(main).toMatch(/const handleStopClick = \(compositeId: string\) => \{ endFollow\(\); onStopClick\?\.\(compositeId\); \};/);
    expect(main).toContain('onStopClick={handleStopClick}');
  });
});

describe('main Live frames a picked stop; only a vehicle card pick already in view stays put', () => {
  const stopLayers = { ttc: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [-79.4, 43.65] }, properties: { stopId: 'S1' } }] } } as never;
  const frameStop = (inside: boolean, fromVehicleCard = false) => {
    const map = { flyTo: vi.fn(), getZoom: () => 10, getBounds: () => ({ contains: () => inside }) };
    renderHook(() => useSelectionFraming({ current: map } as never, true, { agencies: [], layers: stopLayers, selectedRoute: null, selectedStop: 'ttc::S1', initialOnDemandSlug: null, regionalView: undefined as never, stopFromVehicleCard: fromVehicleCard ? 'ttc::S1' : null }));
    return map;
  };
  it('an ordinary pick already in view still flies and zooms to it, as before CIV-6092', () => {
    expect(frameStop(true).flyTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-79.4, 43.65], zoom: 16 }));
  });
  it("a vehicle card's pick already in view does not move or zoom the map", () => {
    expect(frameStop(true, true).flyTo).not.toHaveBeenCalled();
  });
  it('a vehicle card pick off screen flies the map to it at street level', () => {
    expect(frameStop(false, true).flyTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-79.4, 43.65], zoom: 16 }));
  });
  it('a stop off screen flies the map to it at street level', () => {
    expect(frameStop(false).flyTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-79.4, 43.65], zoom: 16 }));
  });
});
