import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SelectionLoadPanel, { SelectionNoticePanel } from '../SelectionLoadPanel';
import { STOP_NOT_FOUND } from '../../../../shared/noticeCopy';

describe('not-found and load-error notes close like a card (CIV-1145)', () => {
  it('a not-found note has the cards\' "← Map", not a "Close →" link', () => {
    const onClose = vi.fn();
    render(<SelectionNoticePanel message={STOP_NOT_FOUND} onClose={onClose} />);
    expect(screen.getByText(STOP_NOT_FOUND)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Close/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '← Back to map' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a load-error note does too', () => {
    const onClose = vi.fn();
    render(<SelectionLoadPanel kind="route" failed onClose={onClose} />);
    expect(screen.queryByRole('button', { name: /Close/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '← Back to map' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

it('with keys, a route that couldn’t load, or wasn’t found, takes lost focus (CIV-7391)', () => {
  fireEvent.keyDown(document.body, { key: 'Enter' });
  const load = render(<SelectionLoadPanel kind="route" failed onClose={() => {}} />);
  expect(document.activeElement).toBe(load.container.firstElementChild);
  load.unmount();
  const missing = render(<SelectionNoticePanel message={STOP_NOT_FOUND} onClose={() => {}} />);
  expect(document.activeElement).toBe(missing.container.firstElementChild);
});
