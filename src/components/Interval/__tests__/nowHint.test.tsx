import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOW_PERIOD_HINT, NOW_PERIOD_LABEL } from '../../../../shared/noticeCopy';
import { NOW_PERIOD } from '../../../utils/nowPeriod';
import { ChipOptions } from '../ChipMenu';
import { NOW_HINT_SHUT_DELAY_MS, NowPeriodHint, PeriodPicker, periodChoices } from '../pickers';
import { PERIOD_KEYS } from '../../../hooks/useIntervalStats';

// CIV-4570 (Ryan, 2026-12-08): Now's hint sits directly under the Now option, only while Now is hovered or selected.
const nowButton = () => screen.getByRole('button', { name: new RegExp(`^${NOW_PERIOD_LABEL}`) });

describe('Now\'s hint in the pill picker', () => {
  afterEach(() => vi.useRealTimers());
  // CIV-4920: the hint stays in place and eases open and shut (data-open) on its own line right after Now.
  const hint = () => screen.getByText(NOW_PERIOD_HINT).closest('[data-open]')!;
  it('is shut until Now is hovered, and open while Now is picked', () => {
    vi.useFakeTimers();
    const { rerender } = render(<PeriodPicker value="midday" onChange={() => {}} now={{ active: false, clock: {}, pick: () => {} }} />);
    expect(hint().getAttribute('data-open')).toBe('false');
    expect(nowButton().nextElementSibling?.textContent).toBe(NOW_PERIOD_HINT);
    fireEvent.mouseEnter(nowButton());
    expect(hint().getAttribute('data-open')).toBe('true');
    fireEvent.mouseLeave(nowButton());
    act(() => { vi.advanceTimersByTime(NOW_HINT_SHUT_DELAY_MS + 1); });
    expect(hint().getAttribute('data-open')).toBe('false');
    rerender(<PeriodPicker value="midday" onChange={() => {}} now={{ active: true, clock: {}, pick: () => {} }} />);
    expect(hint().getAttribute('data-open')).toBe('true');
  });
  it('stays open while the pointer crosses from Now onto the hint (CIV-4920)', () => {
    vi.useFakeTimers();
    render(<PeriodPicker value="midday" onChange={() => {}} now={{ active: false, clock: {}, pick: () => {} }} />);
    fireEvent.mouseEnter(nowButton());
    fireEvent.mouseLeave(nowButton());
    act(() => { vi.advanceTimersByTime(NOW_HINT_SHUT_DELAY_MS / 2); });
    fireEvent.mouseEnter(nowButton().nextElementSibling!);
    act(() => { vi.advanceTimersByTime(NOW_HINT_SHUT_DELAY_MS * 2); });
    expect(hint().getAttribute('data-open')).toBe('true');
  });
});

describe('Now greyed out with no agency clock to read', () => {
  it('the pill picker disables Now', () => {
    render(<PeriodPicker value="midday" onChange={() => {}} now={{ active: false, clock: {}, pick: () => {}, disabled: true }} />);
    const button = nowButton() as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.className).toMatch(/opacity-40/);
  });
  it('the chip menu disables its Now row', () => {
    render(
      <ChipOptions value="midday" onPick={() => {}}
        options={periodChoices(PERIOD_KEYS, {}).map(([key, label]) => ({ key, label, ...(key === NOW_PERIOD ? { disabled: true } : {}) }))} />
    );
    const button = nowButton() as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.className).toMatch(/opacity-40/);
  });
  it('Now stays enabled where a clock can be read', () => {
    render(<PeriodPicker value="midday" onChange={() => {}} now={{ active: false, clock: {}, pick: () => {} }} />);
    expect((nowButton() as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('Now\'s hint in the chip menu', () => {
  const menu = (value: string) => (
    <ChipOptions value={value} onPick={() => {}}
      options={periodChoices(PERIOD_KEYS, {}).map(([key, label]) => ({ key, label, ...(key === NOW_PERIOD ? { below: <NowPeriodHint /> } : {}) }))} />
  );

  // CIV-4920: the line stays in place and eases open and shut (data-open), so the rows below glide rather than jump.
  const line = () => nowButton().nextElementSibling!;
  it('sits directly under Now, open only while Now is hovered or picked', () => {
    const { rerender } = render(menu('evening'));
    expect(line().textContent).toBe(NOW_PERIOD_HINT);
    expect(line().getAttribute('data-open')).toBe('false');
    expect(line().getAttribute('aria-hidden')).toBe('true');
    fireEvent.mouseEnter(nowButton());
    expect(line().getAttribute('data-open')).toBe('true');
    fireEvent.mouseLeave(nowButton());
    expect(line().getAttribute('data-open')).toBe('false');
    rerender(menu(NOW_PERIOD));
    expect(line().getAttribute('data-open')).toBe('true');
  });
  it('stays open while the pointer moves down from Now onto its line (CIV-4920)', () => {
    render(menu('evening'));
    fireEvent.mouseEnter(nowButton());
    // Moving from the button to the line beneath stays inside the row's wrapper, so no leave fires on it.
    fireEvent.mouseOver(line());
    expect(line().getAttribute('data-open')).toBe('true');
    expect(line().className).toMatch(/transition-\[grid-template-rows,opacity\]/);
  });
});
