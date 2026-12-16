import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGENCIES_FILTER_LABEL } from '../../../../shared/noticeCopy';
import type { Agency } from '../../../App';
import { ChipMenu, ChipOptions } from '../ChipMenu';
import { AgenciesChip } from '../FilterChips';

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

const AGENCIES = [{ slug: 'ttc', name: 'Toronto Transit Commission', region: 'Ontario' }, { slug: 'halifax', name: 'Halifax Transit', region: 'Nova Scotia' }] as unknown as Agency[];

function AgenciesHarness() {
  const [open, setOpen] = useState(false);
  return <AgenciesChip agencies={AGENCIES} selectedAgencies={new Set(AGENCIES.map(a => a.slug))} setSelectedAgencies={() => {}} bounds={null} open={open} onToggle={() => setOpen(v => !v)} />;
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

  // The map's own Escape listener (Interval's window listener, registered before any menu) must not also
  // fire on the press that closes the menu: one Escape closes the menu only, not the card behind it.
  it('does not let its Escape reach a window listener registered before it', () => {
    const dismiss = vi.fn();
    const onKeyDown = () => dismiss();
    window.addEventListener('keydown', onKeyDown);
    try {
      render(<Harness />);
      const chip = screen.getByRole('button', { name: /Day/ });
      fireEvent.click(chip);
      const option = screen.getByRole('button', { name: 'Saturday' });
      option.focus();
      fireEvent.keyDown(option, { key: 'Escape' });
      expect(chip).toHaveAttribute('aria-expanded', 'false');
      expect(dismiss).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(chip);
    } finally {
      window.removeEventListener('keydown', onKeyDown);
    }
  });

  it('closes the Agencies menu from its search box, and leaves the card behind it alone', () => {
    const dismiss = vi.fn();
    window.addEventListener('keydown', dismiss);
    try {
      render(<AgenciesHarness />);
      const chip = screen.getByRole('button', { name: AGENCIES_FILTER_LABEL });
      fireEvent.click(chip);
      const search = document.querySelector('input')!;
      search.focus();
      fireEvent.keyDown(search, { key: 'Escape' });
      expect(chip).toHaveAttribute('aria-expanded', 'false');
      expect(dismiss).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(chip);
    } finally {
      window.removeEventListener('keydown', dismiss);
    }
  });
});
