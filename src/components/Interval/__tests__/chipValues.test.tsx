import { createRef } from 'react';
import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChipMenu, ChipValues, chipRowFits, useChipValuesFit } from '../ChipMenu';
import { FilterChips } from '../FilterChips';
import { agencyNames } from '../../../../shared/agencyName';
import { headwayAmount, headwayOrBetter, capitalizeFirst } from '../../../../shared/headwayText';
import { countOf } from '../../../../shared/overflowText';
import { AGENCIES_FILTER_LABEL, DAY_LABEL, FREQUENCY_LABEL, MODE_LABEL, NOW_PERIOD_LABEL, PILL_VALUE_SEPARATOR, nowPeriodChipLabel } from '../../../../shared/noticeCopy';
import { PERIOD_LABELS } from '../../../../shared/config';
import { PHONE_MEDIA_QUERY } from '../../../hooks/useMediaQuery';
import type { Agency } from '../../../App';

// A picked filter shows in its pill, light after the separator, with no dot; in the short form (a row with no
// room, or a phone) the pill reads as before with dot, and its spoken name still says the full value. Time is the
// exception: its period is in its label, so it reads its Now period in both forms, dot as on main.
const agencies = [
  { slug: 'ttc', name: 'Toronto Transit Commission', region: 'Ontario' },
  { slug: 'halifax', name: 'Halifax Transit', region: 'Nova Scotia' },
  { slug: 'spokane', name: 'Spokane Transit', region: 'Washington' },
] as unknown as Agency[];

const props = {
  maxHeadway: 15,
  setMaxHeadway: () => {},
  selectedModes: new Set([0]),
  setSelectedModes: () => {},
  day: 'Saturday' as const,
  setDay: () => {},
  period: 'evening' as const,
  setPeriod: () => {},
  periodNow: { active: true, pick: () => {}, disabled: false },
  agencies,
  selectedAgencies: new Set(['ttc']),
  setSelectedAgencies: () => {},
  bounds: null,
};

const dotOf = (button: HTMLElement) => button.querySelector('span[class*="-top-0.5"]');

describe('filter pills show the picked value', () => {
  it('Frequency shows the shared amount, Day the day, Time its Now period, Mode the one mode and Agencies the one short name', () => {
    render(<FilterChips {...props} variant="full" />);
    const shown = (name: string) => screen.getByRole('button', { name });
    expect(shown(`${FREQUENCY_LABEL}: ${capitalizeFirst(headwayOrBetter(15))}`).textContent).toContain(`${FREQUENCY_LABEL} ${PILL_VALUE_SEPARATOR} ${headwayAmount(15)}`);
    expect(shown(`${DAY_LABEL}: Saturday`).textContent).toContain(`${DAY_LABEL} ${PILL_VALUE_SEPARATOR} Saturday`);
    expect(shown(nowPeriodChipLabel(PERIOD_LABELS.evening)).textContent).toContain(`Now ${PILL_VALUE_SEPARATOR} ${PERIOD_LABELS.evening}`);
    expect(shown(`${MODE_LABEL}: Streetcar`).textContent).toContain(`${MODE_LABEL} ${PILL_VALUE_SEPARATOR} Streetcar`);
    const ttc = agencyNames(agencies[0]);
    const agenciesButton = shown(`${AGENCIES_FILTER_LABEL}: ${ttc.full}`);
    expect(agenciesButton.textContent).toContain(`${AGENCIES_FILTER_LABEL} ${PILL_VALUE_SEPARATOR} ${ttc.name}`);
    expect(agenciesButton.querySelector(`span[title="${ttc.full}"]`)).toBeTruthy();
    for (const name of [`${FREQUENCY_LABEL}: ${capitalizeFirst(headwayOrBetter(15))}`, `${DAY_LABEL}: Saturday`, `${MODE_LABEL}: Streetcar`, `${AGENCIES_FILTER_LABEL}: ${ttc.full}`]) {
      expect(dotOf(shown(name))?.className).toContain('opacity-0');
    }
    expect(dotOf(shown(nowPeriodChipLabel(PERIOD_LABELS.evening)))?.className).toContain('opacity-100');
  });

  it('Mode and Agencies show a count with several picked, and say the full values aloud', () => {
    render(<FilterChips {...props} selectedModes={new Set([0, 3])} selectedAgencies={new Set(['ttc', 'halifax'])} variant="full" />);
    expect(screen.getByRole('button', { name: `${MODE_LABEL}: Streetcar, Bus` }).textContent).toContain(`${MODE_LABEL} ${PILL_VALUE_SEPARATOR} 2`);
    expect(screen.getByRole('button', { name: `${AGENCIES_FILTER_LABEL}: ${countOf(2, 'agency', 'agencies')}` }).textContent).toContain(`${AGENCIES_FILTER_LABEL} ${PILL_VALUE_SEPARATOR} 2`);
  });

  it('shows nothing extra at the defaults', () => {
    render(<FilterChips {...props} maxHeadway={Infinity} day="Weekday" period="all" periodNow={undefined} selectedModes={new Set<number>()} selectedAgencies={new Set(agencies.map(a => a.slug))} variant="full" />);
    expect(screen.getByRole('button', { name: FREQUENCY_LABEL }).textContent?.trim()).toBe(FREQUENCY_LABEL);
    expect(screen.getByRole('button', { name: DAY_LABEL }).textContent?.trim()).toBe(DAY_LABEL);
    expect(dotOf(screen.getByRole('button', { name: DAY_LABEL }))?.className).toContain('opacity-100');
    expect(screen.getByRole('button', { name: MODE_LABEL }).textContent?.trim()).toBe(MODE_LABEL);
    expect(screen.getByRole('button', { name: AGENCIES_FILTER_LABEL }).textContent?.trim()).toBe(AGENCIES_FILTER_LABEL);
  });

  it('in the short form the pill keeps its dot and its spoken name still says the full value', () => {
    const fitRef = createRef<HTMLDivElement>();
    render(
      <ChipValues fitRef={fitRef} enabled={false} frozen={false}>
        <ChipMenu label={FREQUENCY_LABEL} value={headwayAmount(15)} ariaLabel={`${FREQUENCY_LABEL}: ${capitalizeFirst(headwayOrBetter(15))}`} active open={false} onToggle={() => {}} panelClassName="w-36">{null}</ChipMenu>
      </ChipValues>,
    );
    const button = screen.getByRole('button', { name: `${FREQUENCY_LABEL}: ${capitalizeFirst(headwayOrBetter(15))}` });
    expect(button.textContent?.trim()).toBe(FREQUENCY_LABEL);
    expect(dotOf(button)?.className).toContain('opacity-100');
  });

  it('in a tight row Time still reads its Now period while the other pills go short', () => {
    // Phone width turns the fit answer off (the short form a tight row falls back to); Frequency going short
    // proves the row really is in that form, so a bare Now here would fail.
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === PHONE_MEDIA_QUERY, media: query, addEventListener() {}, removeEventListener() {} }));
    try {
      render(<FilterChips {...props} variant="full" />);
      const time = screen.getByRole('button', { name: nowPeriodChipLabel(PERIOD_LABELS.evening) });
      expect(time.textContent).toContain(`${NOW_PERIOD_LABEL} ${PILL_VALUE_SEPARATOR} ${PERIOD_LABELS.evening}`);
      const frequency = screen.getByRole('button', { name: `${FREQUENCY_LABEL}: ${capitalizeFirst(headwayOrBetter(15))}` });
      expect(frequency.textContent?.trim()).toBe(FREQUENCY_LABEL);
      expect(dotOf(frequency)?.className).toContain('opacity-100');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('the row fit answer (useChipValuesFit)', () => {
  let fireResize: () => void = () => {};
  afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

  it('chipRowFits keeps 1px of slack and no more', () => {
    const room = { left: 208, right: 1000, anchorRight: 900 };
    expect(chipRowFits({ left: 207, right: 1001 }, room)).toBe(true);
    expect(chipRowFits({ left: 206, right: 900 }, room)).toBe(false);
    expect(chipRowFits({ left: 300, right: 1002 }, room)).toBe(false);
  });

  it('drops to the short form together when the long row spills, comes back with room, and never moves while a menu is open', () => {
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { fireResize = cb; } observe() {} disconnect() {} });
    const bar = document.createElement('div');
    bar.setAttribute('data-map-overlay', 'top-bar');
    const keep = document.createElement('div');
    const row = document.createElement('div');
    bar.append(keep, row);
    document.body.append(bar);
    const rect = { left: 300, right: 900, width: 600, top: 0, bottom: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) };
    let scrollWidth = 600;
    Object.defineProperty(row, 'getBoundingClientRect', { configurable: true, value: () => rect });
    Object.defineProperty(row, 'scrollWidth', { configurable: true, get: () => scrollWidth });
    Object.defineProperty(keep, 'getBoundingClientRect', { configurable: true, value: () => ({ ...rect, left: 24, right: 200, width: 176 }) });
    let barRight = 1000;
    Object.defineProperty(bar, 'getBoundingClientRect', { configurable: true, value: () => ({ ...rect, left: 24, right: barRight, width: barRight - 24 }) });
    const ref: { current: HTMLElement | null } = { current: row };
    const { result, rerender } = renderHook(({ frozen }: { frozen: boolean }) => useChipValuesFit(ref, { enabled: true, frozen }), { initialProps: { frozen: false } });
    expect(result.current).toBe(true);
    // The long row spills past the left group: every pill goes short together.
    rect.left = 150; rect.width = 750;
    scrollWidth = 750;
    act(() => fireResize());
    expect(result.current).toBe(false);
    // Still short while the room is smaller than the long row was.
    act(() => fireResize());
    expect(result.current).toBe(false);
    // Wider window: the anchored right edge moves out and the room fits the long row again.
    barRight = 1200;
    rect.left = 500; rect.right = 1100; rect.width = 600;
    act(() => fireResize());
    expect(result.current).toBe(true);
    // With a menu open the answer is frozen even when the room shrinks.
    rerender({ frozen: true });
    rect.left = 100; rect.width = 1000;
    act(() => fireResize());
    expect(result.current).toBe(true);
    // Closing the menu measures the room as it stands.
    rerender({ frozen: false });
    expect(result.current).toBe(false);
  });
});
