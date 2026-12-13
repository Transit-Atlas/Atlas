import { fireEvent, render, screen } from '@testing-library/react';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SearchResultsList } from '../SearchResultsList';

// CIV-4607 (Ryan: "every route line is sometimes thin and pale, and sometimes normal thickness"): hovering a search
// result fades every other line; clearing the query under the pointer removed the row with no mouseleave, so the fade
// stayed on with nothing selected until the map was clicked.
describe('search result hover', () => {
  const route = { key: 'calgary::1-20800', label: { primary: '1', secondary: 'Bowness/Forest Lawn' }, agencyName: 'Calgary Transit' };
  const props = (routes: unknown[], onRouteHover: (key: string | null) => void) => ({
    query: routes.length ? '1' : '', displayAgencyGroups: [], displayRouteResults: routes, agencySections: { inView: [], elsewhere: [] },
    routeSections: { inView: routes, elsewhere: [] }, stopSections: { inView: [], elsewhere: [] }, routesFirst: true,
    agencyResultsHeadLabel: '', routeResultsHeadLabel: '', matchedAgencyGroups: [], selectedRoute: null,
    setSelectedRoute: () => {}, setQuery: () => {}, saveRecentSearch: () => {}, displayForRouteKey: () => ({ headway: 5, limited: false }),
    onRouteHover,
  }) as unknown as React.ComponentProps<typeof SearchResultsList>;

  it('ends the map highlight when the hovered result disappears', () => {
    const onRouteHover = vi.fn();
    const { rerender } = render(<SearchResultsList {...props([route], onRouteHover)} />);
    fireEvent.mouseEnter(screen.getByTitle('1 Bowness/Forest Lawn').closest('button')!);
    expect(onRouteHover).toHaveBeenLastCalledWith(route.key);
    rerender(<SearchResultsList {...props([], onRouteHover)} />);
    expect(onRouteHover).toHaveBeenLastCalledWith(null);
  });
});
