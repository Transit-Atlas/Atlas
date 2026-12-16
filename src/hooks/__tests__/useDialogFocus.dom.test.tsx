import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { useDialogFocus } from '../useDialogFocus';

afterEach(cleanup);

function Harness({ open, buttons = true, trigger = true }: { open: boolean; buttons?: boolean; trigger?: boolean }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, open);
  return (
    <>
      {trigger && <button type="button">Opener</button>}
      {open && (
        <div ref={dialogRef} tabIndex={-1} role="dialog" aria-label="Test dialog">
          {buttons ? <><button type="button">First</button><button type="button">Last</button></> : <p>Nothing to tab to</p>}
        </div>
      )}
    </>
  );
}

// CIV-6113: a modal dialog takes focus on open, keeps Tab inside, and gives it back to the opener on close.
describe('useDialogFocus (CIV-6113)', () => {
  it('moves focus to the first control when the dialog opens', () => {
    const { rerender } = render(<Harness open={false} />);
    screen.getByRole('button', { name: 'Opener' }).focus();
    rerender(<Harness open />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
  });

  it('keeps Tab inside, wrapping at both ends', () => {
    render(<Harness open />);
    const first = screen.getByRole('button', { name: 'First' });
    const last = screen.getByRole('button', { name: 'Last' });
    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('wraps Shift+Tab from the dialog container itself to the last control', () => {
    render(<Harness open />);
    const dialog = screen.getByRole('dialog', { name: 'Test dialog' });
    dialog.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Last' }));
  });

  it('returns focus to the opener on close', () => {
    const { rerender } = render(<Harness open={false} />);
    const opener = screen.getByRole('button', { name: 'Opener' });
    opener.focus();
    rerender(<Harness open />);
    rerender(<Harness open={false} />);
    expect(document.activeElement).toBe(opener);
  });

  it('leaves focus on the page when the opener is gone by close', () => {
    const { rerender } = render(<Harness open={false} />);
    screen.getByRole('button', { name: 'Opener' }).focus();
    rerender(<Harness open />);
    rerender(<Harness open trigger={false} />);
    rerender(<Harness open={false} trigger={false} />);
    expect(document.activeElement).toBe(document.body);
  });

  it('focuses the dialog itself when it has no controls, and Tab stays there', () => {
    render(<Harness open buttons={false} />);
    const dialog = screen.getByRole('dialog', { name: 'Test dialog' });
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(dialog);
  });
});
