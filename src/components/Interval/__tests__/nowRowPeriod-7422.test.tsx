import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW_PERIOD_LABEL } from '../../../../shared/noticeCopy';
import { PERIOD_LABELS } from '../../../../shared/rules/periods';
import { NOW_PERIOD_CHECK_MS, type NowClock } from '../../../utils/nowPeriod';
import { PERIOD_KEYS } from '../../../hooks/useIntervalStats';
import { ChipOptions } from '../ChipMenu';
import { CompareSidePicker } from '../CompareControl';
import { FilterChips } from '../FilterChips';
import { PeriodPicker, periodChoices } from '../pickers';

// CIV-7422: a Time menu's Now row names the part of the day it is now, whatever is picked. Every case here picks Midday late
// at night: 1:30 AM in Toronto and about midnight in Edmonton (both Late), and 10:30 PM in Los Angeles (Evening). Not Vancouver: British
// Columbia keeps UTC-7 all year from 2026, so its hour here depends on how new the machine's time zone data is.
const NOW = new Date('2026-12-25T06:30:00Z');
const EDMONTON: NowClock = { timezone: 'America/Edmonton', needsZone: true };
const nowRow = () => screen.getByRole('button', { name: new RegExp(`^${NOW_PERIOD_LABEL}`) }).textContent;
const noop = () => {};

describe('the Now row names the current part of the day', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
  afterEach(() => vi.useRealTimers());

  const menu = (clock: NowClock) => render(
    <ChipOptions value="midday" onPick={noop} options={periodChoices(PERIOD_KEYS, clock).map(([key, label]) => ({ key, label }))} />,
  );

  it('in the map\'s Time chip, with Midday picked', () => {
    render(<FilterChips variant="side" maxHeadway={15} setMaxHeadway={noop} day="Weekday" setDay={noop} period="midday" setPeriod={noop}
      periodNow={{ active: false, pick: noop, clock: EDMONTON }} selectedModes={new Set<number>()} setSelectedModes={noop}
      agencies={[]} selectedAgencies={new Set<string>()} setSelectedAgencies={noop} bounds={null} />);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(PERIOD_LABELS.midday) }));
    expect(nowRow()).toContain(PERIOD_LABELS.late);
    expect(nowRow()).not.toContain(PERIOD_LABELS.midday);
  });

  it('in the filter panel\'s pills, with Midday picked', () => {
    render(<PeriodPicker withHours value="midday" onChange={noop} now={{ active: false, pick: noop, clock: EDMONTON }} />);
    expect(nowRow()).toBe(`${NOW_PERIOD_LABEL}${PERIOD_LABELS.late}`);
  });

  it('in the agency\'s zone, not the viewer\'s', () => {
    menu({ timezone: 'America/Los_Angeles' });
    expect(nowRow()).toBe(`${NOW_PERIOD_LABEL}${PERIOD_LABELS.evening}`);
  });

  it('and moves on when the clock does', () => {
    menu({ timezone: 'America/Los_Angeles' });
    vi.setSystemTime(new Date('2026-12-25T07:00:30Z'));
    act(() => { vi.advanceTimersByTime(NOW_PERIOD_CHECK_MS); });
    expect(nowRow()).toBe(`${NOW_PERIOD_LABEL}${PERIOD_LABELS.late}`);
  });

  it('or the period Now falls back to, where a list lacks the current one (Studio Fleet)', () => {
    menu({ timezone: 'America/Edmonton', within: { keys: ['amPeak', 'midday'], fallback: 'midday' } });
    expect(nowRow()).toBe(`${NOW_PERIOD_LABEL}${PERIOD_LABELS.midday}`);
  });

  it('and names nothing on the map with no agency\'s clock to read', () => {
    menu({ timezone: null, needsZone: true });
    expect(nowRow()).toBe(NOW_PERIOD_LABEL);
  });

  it('keeps Now greyed out on a Compare side with no clock', () => {
    render(<CompareSidePicker side={{ day: 'Weekday', period: 'midday', maxHeadway: 15 }} onChange={noop} now={{ clock: { timezone: null, needsZone: true }, disabled: true }} />);
    expect((screen.getByRole('button', { name: NOW_PERIOD_LABEL }) as HTMLButtonElement).disabled).toBe(true);
  });
});
