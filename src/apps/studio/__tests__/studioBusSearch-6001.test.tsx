// CIV-6001 (Ryan: "i literally asked for these both to be brought up to parity"): Studio's Live finds a vehicle by its whole number, by
// main Live's own rule, and opens its card. CIV-6048: its search is main Live's: the routes running on screen, narrowed by the words.
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { LIVE_NO_ROUTE_MATCHES, NO_MATCHING_ROUTES } from '../../../../shared/noticeCopy';

vi.mock('../../../hooks/useAgencyGeo', () => ({ useAgencyGeo: () => ({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: null, properties: { routeShortName: '33', routeLongName: 'Elm' } }] }) }));
vi.mock('../../../context/ViewportContext', () => ({ useViewport: () => ({ bounds: null }) }));
vi.mock('../../../hooks/useAgencies', () => ({ useAgencies: () => ({ agencies: [] }) }));

import { isVehicleNumber } from '../../live/liveVehicles/VehicleNumberResults';
import { StudioLiveSearch, StudioRouteSearch, StudioSearchProvider } from '../StudioSearch';
import type { StudioBuses } from '../useStudioLiveVehicles';

const bus = { id: 'x1', vehicleLabel: '4503', routeShortName: '33', agencySlug: 'yrt', status: 'on_time' } as unknown as LiveVehicle;
const openVehicle = vi.fn();
const buses = { openVehicle, modeWordFor: () => 'Bus', vehicleNounFor: () => 'Bus' } as unknown as StudioBuses;
function search(query: string, onPick: (r: string) => void = () => {}) {
  const setQuery = vi.fn();
  const setFocused = vi.fn();
  render(
    <StudioSearchProvider value={{ query, focused: true, setQuery, setFocused }}>
      <StudioLiveSearch agencySlug="yrt" live={{ vehicles: [bus], buses }} onPick={onPick} frameStyle={{}} />
    </StudioSearchProvider>,
  );
  return { setQuery, setFocused };
}

describe("Studio's Live search finds a vehicle (CIV-6001)", () => {
  it('by its whole number, opening it and closing the search', () => {
    const { setQuery, setFocused } = search('4503');
    expect(screen.queryByText(LIVE_NO_ROUTE_MATCHES)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /4503/ }));
    expect(openVehicle).toHaveBeenCalledWith(bus);
    expect(setQuery).toHaveBeenCalledWith('');
    expect(setFocused).toHaveBeenCalledWith(false);
  });
  it("a route's number lists its running row, as main Live's list draws it, and a click opens it (CIV-6048)", () => {
    const onPick = vi.fn();
    search('33', onPick);
    expect(screen.queryByText(/4503/)).toBeNull();
    const row = screen.getByRole('button', { name: /Elm/ });
    expect(row.textContent).toContain('1 vehicle');
    fireEvent.click(row);
    expect(onPick).toHaveBeenCalledWith('33');
  });
  it("nothing running matches: main Live's words (CIV-6048)", () => {
    search('zzz');
    expect(screen.getByText(LIVE_NO_ROUTE_MATCHES)).toBeTruthy();
  });
  it('a page with no live vehicles (Fleet) finds routes only', () => {
    render(
      <StudioSearchProvider value={{ query: '4503', focused: true, setQuery: () => {}, setFocused: () => {} }}>
        <StudioRouteSearch agencySlug="yrt" agencyName="York" routes={[{ route: '45', longName: 'Elm' }]} onPick={() => {}} frameStyle={{}} />
      </StudioSearchProvider>,
    );
    expect(screen.getByText(NO_MATCHING_ROUTES)).toBeTruthy();
  });
  it('one rule with main Live, on both Studio Live pages', () => {
    expect(isVehicleNumber(bus, ' 4503 ')).toBe(true);
    expect(isVehicleNumber(bus, '')).toBe(false);
    const read = (p: string) => readFileSync(join(import.meta.dirname, '../..', p), 'utf8');
    // CIV-6048: both draw the one list, so a found vehicle is named on both, and both boxes say "Find vehicles…".
    for (const f of ['live/LiveVehicles.tsx', 'studio/StudioSearch.tsx']) expect(read(f), f).toMatch(/useVehiclesByNumber\([\s\S]*<VehicleNumberResults found=/);
    // Both search the running routes with main Live's own hook and list them with its own list.
    expect(read('studio/StudioSearch.tsx')).toMatch(/useLiveRouteGroups\(live\.vehicles, query[\s\S]*<RouteGroupList/);
    // Every vehicle out, on any route, as on main Live: the map's filters never hide one.
    expect(read('studio/useStudioLiveVehicles.ts')).not.toMatch(/onMapRoutes|useMapRoutesFor/);
    expect(read('live/LiveVehicles.tsx')).toContain('requestedRouteNote && !query');
    expect(read('../App.tsx')).toContain("inStudio && parseStudioPath(pathname)?.page !== 'live' ? SEARCH_ROUTES_PLACEHOLDER");
    expect(read('studio/Live.tsx')).toContain('<StudioLiveSearch live={live}');
    expect(read('studio/LiveVehiclesOnly.tsx')).toContain('<StudioLiveSearch live={searchLive}');
  });
});
