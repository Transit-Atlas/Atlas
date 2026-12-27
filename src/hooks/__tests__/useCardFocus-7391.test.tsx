// CIV-7391: focus was lost when a card opened or closed.
import { fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CARD_FOCUS_RETURN_MS, useCardFocus } from '../useCardFocus';

function Page({ card }: { card: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useCardFocus(ref, card);
  return (
    <>
      <button type="button">opener</button>
      {card && <div ref={ref} tabIndex={-1} data-testid="card"><button type="button">close</button></div>}
    </>
  );
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('with keys, an opened card takes lost focus and hands it back on closing', () => {
  const { rerender } = render(<Page card={null} />);
  const opener = screen.getByText('opener');
  opener.focus();
  fireEvent.keyDown(opener, { key: 'Enter' });
  opener.blur();
  rerender(<Page card="a" />);
  expect(document.activeElement).toBe(screen.getByTestId('card'));
  screen.getByText('close').focus();
  fireEvent.keyDown(screen.getByText('close'), { key: 'Enter' });
  rerender(<Page card={null} />);
  vi.advanceTimersByTime(CARD_FOCUS_RETURN_MS);
  expect(document.activeElement).toBe(opener);
});

it('after a press, focus is left alone', () => {
  const { rerender } = render(<Page card={null} />);
  fireEvent.pointerDown(screen.getByText('opener'));
  rerender(<Page card="a" />);
  expect(document.activeElement).toBe(document.body);
  rerender(<Page card={null} />);
  vi.advanceTimersByTime(CARD_FOCUS_RETURN_MS);
  expect(document.activeElement).toBe(document.body);
});
