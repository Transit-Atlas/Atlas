// CIV-7391: a screen reader heard nothing when results arrived or nothing matched.
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NO_SEARCH_MATCHES_NEAR_MAP, searchGroupHeadLabel } from '../../../../shared/noticeCopy';
import { SearchResultsList } from '../SearchResultsList';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const none = { inView: [], elsewhere: [] };
const list = (areas: number, searchPending = false) => (
  <SearchResultsList
    query="to" areaResults={Array.from({ length: areas }, (_, i) => ({ slug: `a${i}`, name: `Area ${i}`, agencyCount: 2 }) as never)} onSelectArea={() => {}}
    displayAgencyGroups={[]} displayRouteResults={[]} agencySections={none} routeSections={none} routesFirst={false}
    agencyResultsHeadLabel="" routeResultsHeadLabel="" matchedAgencyGroups={[]} selectedRoute={null} setSelectedRoute={() => {}}
    setQuery={() => {}} saveRecentSearch={() => {}} displayForRouteKey={() => ({ headway: null, limited: false })} searchPending={searchPending}
  />
);
const wait = () => act(() => { vi.advanceTimersByTime(600); });

it('reads out the headings of what arrived, then that nothing matched, each in the words on screen', () => {
  const { rerender } = render(list(2));
  const status = screen.getByRole('status');
  expect(status.textContent).toBe('');
  wait();
  expect(status.textContent).toBe(searchGroupHeadLabel('areas', 2));
  rerender(list(0, true));
  wait();
  expect(status.textContent).toBe('');
  rerender(list(0));
  wait();
  expect(status.textContent).toBe(NO_SEARCH_MATCHES_NEAR_MAP);
});
