// CIV-7391: the results closed 150 ms after focus left the search box, so no key could reach them or "Show more results".
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SearchResultsList } from '../../components/Interval/SearchResultsList';
import { SHOW_MORE_RESULTS_LABEL } from '../../../shared/noticeCopy';
import { useSearchKeyboard } from '../useSearchKeyboard';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const wait = () => act(() => { vi.advanceTimersByTime(200); });
const none = { inView: [], elsewhere: [] };

function Rig() {
  const [query, setQuery] = useState('to');
  const [focused, setFocused] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onBlur = useSearchKeyboard({ boxRef, inputRef, query, searchFocused: focused, setSearchFocused: setFocused, blurTimer });
  return (
    <>
      <div ref={boxRef}>
        <input ref={inputRef} aria-label="box" value={query} onChange={e => setQuery(e.target.value)} onFocus={() => { clearTimeout(blurTimer.current); setFocused(true); }} onBlur={onBlur} />
        {query && <button type="button">clear</button>}
      </div>
      <button type="button">outside</button>
      {focused && <SearchResultsList
        query={query} areaResults={[{ slug: 'toronto', name: 'Toronto', agencyCount: 2 } as never]} onSelectArea={() => {}}
        displayAgencyGroups={[]} displayRouteResults={[]} agencySections={none} routeSections={none} routesFirst={false}
        agencyResultsHeadLabel="" routeResultsHeadLabel="" matchedAgencyGroups={[]} selectedRoute={null} setSelectedRoute={() => {}}
        setQuery={setQuery} saveRecentSearch={() => {}} displayForRouteKey={() => ({ headway: null, limited: false })}
        hasMoreResults onShowMoreResults={() => {}}
      />}
    </>
  );
}

const box = () => screen.getByRole('textbox', { name: 'box' });
const first = () => screen.getByRole('button', { name: /Toronto/ });
const open = () => { render(<Rig />); act(() => box().focus()); };

it('Tab moves into the results and on to "Show more results", which stay open', () => {
  open();
  // The box's X comes first, and a slow reader may stay on it: the results wait.
  const clear = screen.getByRole('button', { name: 'clear' });
  act(() => clear.focus());
  act(() => { vi.advanceTimersByTime(5000); });
  fireEvent.keyDown(clear, { key: 'Tab' });
  expect(document.activeElement).toBe(first());
  wait();
  const more = screen.getByRole('button', { name: SHOW_MORE_RESULTS_LABEL });
  act(() => more.focus());
  wait();
  expect(document.activeElement).toBe(more);
});

it('the down arrow moves in, Shift+Tab comes back, and focus leaving the results closes them', () => {
  open();
  fireEvent.keyDown(box(), { key: 'ArrowDown' });
  expect(document.activeElement).toBe(first());
  fireEvent.keyDown(first(), { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'clear' }));
  fireEvent.keyDown(box(), { key: 'ArrowDown' });
  fireEvent.keyDown(first(), { key: 'Tab' });
  act(() => screen.getByRole('button', { name: 'outside' }).focus());
  wait();
  expect(screen.queryByRole('button', { name: /Toronto/ })).toBeNull();
});

it('Tab backwards out of the box closes them', () => {
  open();
  act(() => screen.getByRole('button', { name: 'outside' }).focus());
  wait();
  expect(screen.queryByRole('button', { name: /Toronto/ })).toBeNull();
});

it('a mouse press away from the box still closes them', () => {
  open();
  const outside = screen.getByRole('button', { name: 'outside' });
  fireEvent.mouseDown(outside);
  act(() => outside.focus());
  wait();
  expect(screen.queryByRole('button', { name: /Toronto/ })).toBeNull();
});

it('Escape closes the results and leaves the card behind them', () => {
  const card = vi.fn();
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') card(); };
  window.addEventListener('keydown', onKey);
  open();
  fireEvent.keyDown(box(), { key: 'ArrowDown' });
  fireEvent.keyDown(first(), { key: 'Escape' });
  wait();
  expect(screen.queryByRole('button', { name: /Toronto/ })).toBeNull();
  expect(document.activeElement).toBe(box());
  expect(card).not.toHaveBeenCalled();
  // With the results closed, the next press is the card's.
  fireEvent.keyDown(box(), { key: 'Escape' });
  expect(card).toHaveBeenCalledTimes(1);
  window.removeEventListener('keydown', onKey);
});
