import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ExpandDialog from '../ExpandDialog';

afterEach(cleanup);

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open chart</button>
      {open && (
        <ExpandDialog title="Hour chart" ariaLabel="Hour chart" closeLabel="Close" onClose={() => setOpen(false)}>
          <button type="button">Alpha</button>
          <button type="button">Beta</button>
        </ExpandDialog>
      )}
    </>
  );
}

// CIV-6113: the shared chart dialog is a real dialog: focus moves in on open, Tab stays inside, and closing
// (Escape here) returns focus to the button that opened it.
describe('ExpandDialog focus (CIV-6113)', () => {
  it('moves focus in on open, traps Tab, and returns it on Escape', () => {
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open chart' });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole('dialog', { name: 'Hour chart' })).toBeTruthy();
    const close = screen.getByRole('button', { name: 'Close' });
    const beta = screen.getByRole('button', { name: 'Beta' });
    expect(document.activeElement).toBe(close);
    beta.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  // Escape pressed inside the dialog must not also reach a window listener registered before it (the
  // map's selection clearing, which would unmount the card holding the opener and strand the returned
  // focus on the page). The press is sent on a control inside the dialog, as a real key press is.
  it('closes on an inside Escape without letting it reach an earlier window listener, focus back on the opener', () => {
    const dismiss = vi.fn();
    const onKeyDown = () => dismiss();
    window.addEventListener('keydown', onKeyDown);
    try {
      render(<Harness />);
      const opener = screen.getByRole('button', { name: 'Open chart' });
      opener.focus();
      fireEvent.click(opener);
      const beta = screen.getByRole('button', { name: 'Beta' });
      beta.focus();
      fireEvent.keyDown(beta, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(dismiss).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(opener);
    } finally {
      window.removeEventListener('keydown', onKeyDown);
    }
  });
});
