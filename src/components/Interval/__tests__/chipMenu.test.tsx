import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ChipMenu, ChipOptions } from '../ChipMenu';

afterEach(cleanup);

function Harness() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('Weekday');
  return (
    <ChipMenu label="Day" active={false} open={open} onToggle={() => setOpen(v => !v)} panelClassName="w-36">
      <ChipOptions
        value={value}
        onPick={key => { setValue(key); setOpen(false); }}
        options={[{ key: 'Weekday', label: 'Weekday' }, { key: 'Saturday', label: 'Saturday' }]}
      />
    </ChipMenu>
  );
}

// CIV-6113: a chip menu carries its popup state like the shared MenuButton, and Escape closes it with focus
// back on the chip.
describe('ChipMenu popup (CIV-6113)', () => {
  it('announces closed, then open with its panel, and Escape returns focus to the chip', () => {
    render(<Harness />);
    const chip = screen.getByRole('button', { name: /Day/ });
    expect(chip).toHaveAttribute('aria-haspopup', 'true');
    expect(chip).toHaveAttribute('aria-expanded', 'false');
    expect(chip).not.toHaveAttribute('aria-controls');

    fireEvent.click(chip);
    expect(chip).toHaveAttribute('aria-expanded', 'true');
    const panelId = chip.getAttribute('aria-controls');
    expect(panelId).toBeTruthy();
    const panel = document.getElementById(panelId!);
    expect(panel?.textContent).toContain('Saturday');

    const option = screen.getByRole('button', { name: 'Saturday' });
    option.focus();
    fireEvent.keyDown(option, { key: 'Escape' });
    expect(chip).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById(panelId!)).toBeNull();
    expect(document.activeElement).toBe(chip);
  });
});
