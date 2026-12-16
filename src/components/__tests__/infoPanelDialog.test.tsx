import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import InfoPanel from '../InfoPanel';
import { CLOSE_PLACES, closeLabel } from '../../../shared/noticeCopy';
import { PAGE_NAMES } from '../../../shared/pageNames';

afterEach(cleanup);

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open about</button>
      <InfoPanel open={open} onClose={() => setOpen(false)} agencies={[]} />
    </>
  );
}

// CIV-6113: the About panel is a modal dialog (role and the showing title as its name), focus moves inside it
// on open and returns to its opener on close, and Escape closes it.
describe('InfoPanel dialog (CIV-6113)', () => {
  it('is a named dialog that takes and returns focus', () => {
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open about' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: PAGE_NAMES.aboutPage });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: closeLabel(CLOSE_PLACES.aboutAtlas) }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
