// CIV-8040: on beta, the "In view" list opened behind the open card, so pressing "2 agencies" seemed to do nothing. The card closes for it, as it does for search.
import { useCallback, useState } from 'react';
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useListClosesCards, useMissingSelection, useSelectionClearing, useWhenOpened } from '../useSelectionState';

const noop = () => {};
const setup = () => {
  const set = { setSelectedRoute: vi.fn(), setSelectedStop: vi.fn(), setDisambiguationRoutes: vi.fn(), setHoveredBranch: vi.fn(), setOnDemandStopAgencySlug: vi.fn(), onAgencyCardClose: vi.fn(), clearUserLocation: vi.fn(), onMapDismiss: vi.fn() };
  const hook = renderHook(({ search, list }) => {
    const { closeRouteAndStopCards, clearMapSelection } = useSelectionClearing(set);
    useWhenOpened(search, closeRouteAndStopCards);
    useWhenOpened(list, clearMapSelection);
  }, { initialProps: { search: false, list: false } });
  return { ...set, show: (search: boolean, list: boolean) => hook.rerender({ search, list }) };
};
const calls = (s: ReturnType<typeof setup>) => [s.setSelectedRoute, s.setSelectedStop, s.setDisambiguationRoutes, s.setOnDemandStopAgencySlug, s.onAgencyCardClose].map(f => f.mock.calls.length);

describe('a card closes for what opens in its place (CIV-8040)', () => {
  it('closes every kind of card when the list opens, once', () => {
    const s = setup();
    expect(calls(s)).toEqual([0, 0, 0, 0, 0]);
    s.show(false, true);
    s.show(false, true);
    expect(calls(s)).toEqual([1, 1, 1, 1, 1]);
    expect(s.setSelectedStop).toHaveBeenCalledWith(null);
    expect(s.clearUserLocation).not.toHaveBeenCalled();
  });
  it('leaves a card picked from the list alone as the list closes', () => {
    const s = setup();
    s.show(false, true);
    s.show(false, false);
    expect(calls(s)).toEqual([1, 1, 1, 1, 1]);
  });
  it('closes the same cards as before when search opens: route, stop and "which route?"', () => {
    const s = setup();
    s.show(true, false);
    expect(calls(s)).toEqual([1, 1, 1, 0, 0]);
  });
});

describe('the note that a card can’t be shown closes for the list too', () => {
  const line = (weekday: number | null, saturday: number | null) => ({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
    properties: { agencySlug: 'ttc', routeId: '1', routeShortName: '1', directionId: 0, day: saturday == null ? 'Weekday' : 'Saturday', headwayMin: weekday ?? saturday } }] }) as unknown as GeoJSON.FeatureCollection;
  const agencies = [{ slug: 'ttc', name: 'TTC' }] as unknown as Parameters<typeof useMissingSelection>[0]['agencies'];
  const layers = { ttc: line(10, null) };
  const open = (link: { route?: string; stop?: string }) => renderHook(({ list }) => {
    const [selectedRoute, setSelectedRoute] = useState<string | null>(link.route ?? null);
    const [selectedStop, setSelectedStop] = useState<string | null>(link.stop ?? null);
    const clearMapSelection = useCallback(() => { setSelectedRoute(null); setSelectedStop(null); }, []);
    const missing = useMissingSelection({ agencies, allAgencies: agencies, selectedRoute, selectedStop, selectedAgencySlug: null, searchFocused: false, onDemandStopAgencySlug: null, layers, day: 'Saturday', clearMapSelection, onLiveRouteSelected: undefined, setSelectedRoute, setSelectedStop, setOnDemandStopAgencySlug: noop, onMovedRoute: noop });
    useListClosesCards(list, { clearMapSelection, ...missing });
    return missing;
  }, { initialProps: { list: false } });
  it.each([['no trips that day', 'ttc::1', true], ['not found', 'ttc::999', false], ['no such agency', 'nowhere::1', false]])('a route: %s', (_, route, found) => {
    const h = open({ route });
    expect(h.result.current.missingRoute).toMatchObject({ found });
    h.rerender({ list: true });
    expect(h.result.current.missingRoute).toBeNull();
  });
  it('a stop link with no such agency', () => {
    const h = open({ stop: 'nowhere::1' });
    expect(h.result.current.missingLinkCard).toBe('stop');
    h.rerender({ list: true });
    expect(h.result.current.missingLinkCard).toBeNull();
  });
});
