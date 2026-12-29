// CIV-5994 (Ryan: "INSIDE SRTUDIO LIVE I CANT SEE INDIVUDAL BUSES but in norma llive i can"): Studio's Live opens a vehicle from its route
// panel and from the map with main Live's own list, card and map overlay, never a copy.
import '../../../test/savedReads';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useState } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveVehicle, LiveVehiclesMapOverlay } from '../../../context/LiveVehiclesMapOverlay';

const v = (id: string, routeShortName: string) => ({ id, routeShortName, agencySlug: 'yrt', headsign: 'Finch', directionId: 0, lat: 43.8, lon: -79.4, status: 'on_time', tripId: id, tsEpoch: 1 }) as unknown as LiveVehicle;
const feed = { vehiclesBySlug: { yrt: [v('a', 'blue'), v('b', 'blue'), v('c', '99')] }, degradedBySlug: {}, errorBySlug: {} };
let overlay: LiveVehiclesMapOverlay | null = null;
const setOverlay = (o: LiveVehiclesMapOverlay | null) => { overlay = o; };
vi.mock('../../../hooks/useLiveFeeds', () => ({ useLiveFeeds: () => feed }));
vi.mock('../../../hooks/useAgencyGeo', () => ({ useAgencyGeo: () => undefined }));
vi.mock('../../../hooks/useAgencies', () => ({ useAgencies: () => ({ agencies: [] }) }));
vi.mock('../../../context/MapRoutes', () => ({ useMapRoutesFor: () => null, onMapRoutes: (x: unknown) => x }));
vi.mock('../../../context/LiveVehiclesMapOverlay', async orig => ({ ...(await orig<object>()), useLiveVehiclesMapOverlay: () => ({ overlay: null, setOverlay }) }));
vi.mock('../../live/components/LiveRoutePerformance', async orig => ({ ...(await orig<object>()), default: () => null }));
// The route's card is built, with no scheduled row for the hour: each destination gets the panel's own row (no route shapes here to schedule one).
vi.mock('../../../../shared/liveScheduledHeadway', async orig => ({ ...(await orig<object>()), liveCardModelNow: () => ({ fixture: true }), liveCardRowKeys: () => [] }));
vi.mock('../../../components/Interval/panels/RouteCardHeadway', async orig => ({ ...(await orig<object>()), RouteCardRows: () => null }));
vi.mock('../../live/liveVehicles/LiveVehicleCard', () => ({ LiveVehicleCard: (p: { cardVehicle: LiveVehicle; backTo: string; onBack: () => void }) => <button onClick={p.onBack}>{`card ${p.cardVehicle.id} back to ${p.backTo}`}</button> }));

import RouteRightNow from '../RouteRightNow';
import { useStudioLiveVehicles, type StudioBuses } from '../useStudioLiveVehicles';

const ROWS = [{ route: '601', shortName: 'blue' }];
const click = (...vs: LiveVehicle[]) => act(() => overlay!.onMapClick!([0, 0], vs, 10));
beforeEach(() => { overlay = null; });

describe('Studio opens a vehicle from the map (CIV-5994)', () => {
  const page = (first: string | null) => renderHook(({ route }) => useStudioLiveVehicles('yrt', route, setRoute, ROWS), { initialProps: { route: first } });
  const setRoute = vi.fn();
  beforeEach(() => setRoute.mockClear());

  it("opens the vehicle and its route, by the page's own key", () => {
    const { result, rerender } = page(null);
    click(feed.vehiclesBySlug.yrt[0]);
    expect(setRoute).toHaveBeenCalledWith('601');
    rerender({ route: '601' });
    expect(result.current.buses.card).toMatchObject({ id: 'a', from: 'map' });
    expect(overlay).toMatchObject({ vehicleCardId: 'a', focus: { agencySlug: 'yrt', routeShortName: 'blue' } });
  });
  it('keeps the open route for a vehicle on it, and closes the card when the route closes', () => {
    const { result, rerender } = page('601');
    click(feed.vehiclesBySlug.yrt[1]);
    expect(setRoute).not.toHaveBeenCalled();
    expect(result.current.buses.card).toMatchObject({ id: 'b', from: 'route' });
    rerender({ route: null as unknown as string });
    expect(result.current.buses.card).toBeNull();
    rerender({ route: '601' });
    expect(result.current.buses.card).toBeNull();
  });
  it('offers a list where vehicles overlap', () => {
    const { result } = page('601');
    click(feed.vehiclesBySlug.yrt[0], feed.vehiclesBySlug.yrt[2]);
    expect(result.current.buses.pickVehicles.map(x => x.id)).toEqual(['a', 'c']);
    expect(result.current.buses.card).toBeNull();
  });
});

describe("Studio's route panel lists and opens its vehicles (CIV-5994)", () => {
  const buses = (over: Partial<StudioBuses> = {}): StudioBuses => ({ feed: { vehicles: feed.vehiclesBySlug.yrt, answered: true, down: false, error: null }, card: null, openVehicle: vi.fn(), closeVehicle: vi.fn(), following: false, toggleFollow: () => {}, setFocusIds: vi.fn(), openRow: null, setOpenRow: () => {}, pickVehicles: [], modeWordFor: () => 'Bus', vehicleNounFor: () => 'Bus', ...over });
  const backOut = vi.fn();
  const card = { back: { to: 'York Region Transit', onClick: backOut }, header: <h2>Viva Blue</h2> };

  it("a destination's row opens its vehicles, and a vehicle opens", () => {
    const b = buses();
    const Page = () => { const [openRow, setOpenRow] = useState<string | null>(null); return <RouteRightNow buses={{ ...b, openRow, setOpenRow }} slug="yrt" routeShortName="blue" card={card} />; };
    render(<Page />);
    const before = screen.queryAllByRole('button').length;
    const row = screen.queryByRole('button', { name: /Finch/ });
    if (!row) throw new Error('the destination row is not a button');
    fireEvent.click(row);
    const listed = screen.getAllByRole('button');
    expect(listed.length).toBe(before + 2);
    fireEvent.click(listed.at(-1)!);
    expect(b.openVehicle).toHaveBeenCalledWith(expect.objectContaining({ routeShortName: 'blue' }));
  });
  it("an open vehicle's card goes back to where it was opened from", () => {
    const b = buses({ card: { id: 'a', from: 'map' } });
    const { rerender } = render(<RouteRightNow buses={b} slug="yrt" routeShortName="blue" card={card} />);
    fireEvent.click(screen.getByText('card a back to York Region Transit'));
    expect(backOut).toHaveBeenCalledTimes(1);
    rerender(<RouteRightNow buses={{ ...b, card: { id: 'a', from: 'route' } }} slug="yrt" routeShortName="blue" card={card} />);
    fireEvent.click(screen.getByText(/^card a back to/));
    expect(b.closeVehicle).toHaveBeenCalledTimes(1);
  });
});

describe('one set of pieces (CIV-5994)', () => {
  const read = (p: string) => readFileSync(join(import.meta.dirname, '../../..', p), 'utf8');
  it('main Live and Studio use the same list, card, readings and map overlay', () => {
    const live = read('apps/live/LiveVehicles.tsx') + read('apps/live/liveVehicles/useLiveSelectedRoute.ts');
    const studio = read('apps/studio/RouteRightNow.tsx') + read('apps/studio/useStudioLiveVehicles.ts') + read('apps/studio/StudioLivePanel.tsx');
    for (const piece of ['<LiveVehicleList', '<LiveVehicleCard', '<PickVehicleList', 'useVehicleCardReadings(', 'useLiveMapOverlay(', 'vehicleCardBack(']) {
      expect(live, piece).toContain(piece);
      expect(studio, piece).toContain(piece);
    }
  });
  it('an empty click closes the list of overlapping vehicles before it hides the panel (CIV-5989)', () => {
    expect(read('components/Interval/map/PageMapLayer.tsx')).toContain('if (!pick && !overlay.selected && !overlay.closeOpen?.()) onDismiss();');
    for (const page of ['Live', 'LiveVehiclesOnly']) expect(read(`apps/studio/${page}.tsx`), page).toContain('closeOpen: closeLists');
  });
  it("a page's lines leave a vehicle's click to the vehicle", () => {
    expect(read('components/Interval/map/PageMapLayer.tsx')).toMatch(/const onClick = [^\n]*\n\s*if \(onVehicle\.current\?\.\(e\.point\)\) return;/);
    expect(read('components/Interval/MapCanvas.tsx')).toMatch(/<PageMapOverlayLayer [^\n]*vehicleAt=\{point => pickLiveVehicles\(/);
  });
});
