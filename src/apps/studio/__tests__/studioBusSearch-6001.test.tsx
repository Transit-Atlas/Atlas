// CIV-6001 (Ryan: "i literally asked for these both to be brought up to parity"): Studio's Live finds a vehicle by its whole number, by
// main Live's own rule, and opens its card.
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { NO_MATCHING_ROUTES } from '../../../../shared/noticeCopy';
import { isVehicleNumber } from '../../live/liveVehicles/VehicleNumberResults';
import { StudioRouteSearch, StudioSearchProvider } from '../StudioSearch';
import type { StudioBuses } from '../useStudioLiveVehicles';

const bus = { id: 'x1', vehicleLabel: '4503', routeShortName: '33', agencySlug: 'yrt', status: 'on_time' } as unknown as LiveVehicle;
const openVehicle = vi.fn();
const buses = { openVehicle, modeWordFor: () => 'Bus', vehicleNounFor: () => 'Bus' } as unknown as StudioBuses;
function search(query: string, withLive = true) {
  const setQuery = vi.fn();
  const setFocused = vi.fn();
  render(
    <StudioSearchProvider value={{ query, focused: true, setQuery, setFocused }}>
      <StudioRouteSearch agencySlug="yrt" agencyName="York" routes={[{ route: '45', longName: 'Elm' }]} onPick={() => {}} frameStyle={{}} live={withLive ? { vehicles: [bus], buses } : undefined} />
    </StudioSearchProvider>,
  );
  return { setQuery, setFocused };
}

describe("Studio's Live search finds a vehicle (CIV-6001)", () => {
  it('by its whole number, opening it and closing the search', () => {
    const { setQuery, setFocused } = search('4503');
    expect(screen.queryByText(NO_MATCHING_ROUTES)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /4503/ }));
    expect(openVehicle).toHaveBeenCalledWith(bus);
    expect(setQuery).toHaveBeenCalledWith('');
    expect(setFocused).toHaveBeenCalledWith(false);
  });
  it('not by part of it: routes only', () => {
    search('45');
    expect(screen.queryByText(/4503/)).toBeNull();
    expect(screen.getByText('Elm')).toBeTruthy();
  });
  it('a page with no live vehicles (Fleet) finds routes only', () => {
    search('4503', false);
    expect(screen.getByText(NO_MATCHING_ROUTES)).toBeTruthy();
  });
  it('one rule with main Live, on both Studio Live pages', () => {
    expect(isVehicleNumber(bus, ' 4503 ')).toBe(true);
    expect(isVehicleNumber(bus, '')).toBe(false);
    const read = (p: string) => readFileSync(join(import.meta.dirname, '../..', p), 'utf8');
    // CIV-6048: both draw the one list, so a found vehicle is named on both, and both boxes say "Find vehicles…".
    for (const f of ['live/LiveVehicles.tsx', 'studio/StudioSearch.tsx']) expect(read(f), f).toMatch(/useVehiclesByNumber\([\s\S]*<VehicleNumberResults found=/);
    // Every vehicle out, on any route, as on main Live: the map's filters never hide one.
    expect(read('studio/useStudioLiveVehicles.ts')).not.toMatch(/onMapRoutes|useMapRoutesFor/);
    // CIV-2000: a held route (TTC 512) is found by its number too.
    expect(read('studio/Live.tsx')).toMatch(/searchRoutes = useMemo\(\(\) => \[\.\.\.s\.routes, \.\.\.s\.held\]/);
    expect(read('live/LiveVehicles.tsx')).toContain('requestedRouteNote && !query');
    expect(read('../App.tsx')).toContain("inStudio && parseStudioPath(pathname)?.page !== 'live' ? SEARCH_ROUTES_PLACEHOLDER");
    for (const f of ['studio/Live.tsx', 'studio/LiveVehiclesOnly.tsx']) expect(read(f), f).toContain('<StudioRouteSearch live={live}');
  });
});
