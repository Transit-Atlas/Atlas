// CIV-8040: on beta, the "In view" list opened behind the open card, so pressing "2 agencies" seemed to do nothing. The card closes for it, as it does for search.
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useSelectionClearing, useWhenOpened } from '../useSelectionState';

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
