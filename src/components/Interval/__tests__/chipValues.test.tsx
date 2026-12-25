import { createRef } from 'react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChipMenu, ChipRowsTogether, ChipValues, useChipValuesFit } from '../ChipMenu';
import { AgenciesChip, FilterChips } from '../FilterChips';
import { agencyNames } from '../../../../shared/agencyName';
import { headwayAmount, headwayOrBetter, capitalizeFirst } from '../../../../shared/headwayText';
import { countOf } from '../../../../shared/overflowText';
import { AGENCIES_FILTER_LABEL, DAY_LABEL, FREQUENCY_LABEL, MODE_LABEL, NOW_PERIOD_LABEL, TIME_LABEL, PILL_VALUE_SEPARATOR, nowPeriodChipLabel } from '../../../../shared/noticeCopy';
import { PERIOD_LABELS } from '../../../../shared/config';
import { ENDED_SCHEDULE_HIDE_DAYS } from '../../../../shared/rules/limits';
import { addDaysYmd } from '../../../../shared/ymdDates';
import { PHONE_MEDIA_QUERY } from '../../../hooks/useMediaQuery';
import type { Agency } from '../../../App';

// A picked filter shows in its pill, light after the separator, with no dot; in the short form (a row with no
// room, or a phone) the pill reads as before with dot, and its spoken name still says the full value. Time is the
// exception: its period is in its label, so it reads its Now period in both forms; its dot goes and stays with the others'.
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
  periodNow: { active: true, pick: () => {}, disabled: false, clock: {} },
  agencies,
  selectedAgencies: new Set(['ttc']),
  setSelectedAgencies: () => {},
  bounds: null,
};

const dotOf = (button: HTMLElement) => button.querySelector('span[class*="-top-0.5"]');

describe('filter pills show the picked value', () => {
  it('Frequency shows the shared amount, Day the day, Time its Now period, Mode the one mode and Agencies its count', () => {
    render(<FilterChips {...props} variant="full" />);
    const shown = (name: string) => screen.getByRole('button', { name });
    expect(shown(`${FREQUENCY_LABEL}: ${capitalizeFirst(headwayOrBetter(15))}`).textContent).toContain(`${FREQUENCY_LABEL} ${PILL_VALUE_SEPARATOR} ${headwayAmount(15)}`);
    expect(shown(`${DAY_LABEL}: Saturday`).textContent).toContain(`${DAY_LABEL} ${PILL_VALUE_SEPARATOR} Saturday`);
    expect(shown(nowPeriodChipLabel(PERIOD_LABELS.evening)).textContent).toContain(`Now ${PILL_VALUE_SEPARATOR} ${PERIOD_LABELS.evening}`);
    expect(shown(`${MODE_LABEL}: Streetcar`).textContent).toContain(`${MODE_LABEL} ${PILL_VALUE_SEPARATOR} Streetcar`);
    const ttc = agencyNames(agencies[0]);
    const agenciesButton = shown(`${AGENCIES_FILTER_LABEL}: ${ttc.full}`);
    expect(agenciesButton.textContent?.trim()).toBe(`${AGENCIES_FILTER_LABEL} ${PILL_VALUE_SEPARATOR} 1`);
    expect(agenciesButton.title).toBe(ttc.full);
    for (const name of [`${FREQUENCY_LABEL}: ${capitalizeFirst(headwayOrBetter(15))}`, `${DAY_LABEL}: Saturday`, `${MODE_LABEL}: Streetcar`, `${AGENCIES_FILTER_LABEL}: ${ttc.full}`]) {
      expect(dotOf(shown(name))?.className).toContain('opacity-0');
    }
    expect(dotOf(shown(nowPeriodChipLabel(PERIOD_LABELS.evening)))?.className).toContain('opacity-0');
  });

  it('Time shows the part of the day someone picked themselves', () => {
    render(<FilterChips {...props} periodNow={{ active: false, pick: () => {}, disabled: false, clock: {} }} variant="full" />);
    const time = screen.getByRole('button', { name: `${TIME_LABEL}: ${PERIOD_LABELS.evening}` });
    expect(time.textContent).toContain(`${TIME_LABEL} ${PILL_VALUE_SEPARATOR} ${PERIOD_LABELS.evening}`);
    expect(dotOf(time)?.className).toContain('opacity-0');
  });

  it('Mode and Agencies show a count with several picked, and say the full values aloud', () => {
    render(<FilterChips {...props} selectedModes={new Set([0, 3])} selectedAgencies={new Set(['ttc', 'halifax'])} variant="full" />);
    expect(screen.getByRole('button', { name: `${MODE_LABEL}: Streetcar, Bus` }).textContent).toContain(`${MODE_LABEL} ${PILL_VALUE_SEPARATOR} 2`);
    expect(screen.getByRole('button', { name: `${AGENCIES_FILTER_LABEL}: ${countOf(2, 'agency', 'agencies')}` }).textContent).toContain(`${AGENCIES_FILTER_LABEL} ${PILL_VALUE_SEPARATOR} 2`);
  });

  it('at the defaults only Day shows its value, since Atlas picks the day', () => {
    render(<FilterChips {...props} maxHeadway={Infinity} day="Weekday" period="all" periodNow={undefined} selectedModes={new Set<number>()} selectedAgencies={new Set(agencies.map(a => a.slug))} variant="full" />);
    expect(screen.getByRole('button', { name: FREQUENCY_LABEL }).textContent?.trim()).toBe(FREQUENCY_LABEL);
    const dayButton = screen.getByRole('button', { name: `${DAY_LABEL}: Weekday` });
    expect(dayButton.textContent).toContain(`${DAY_LABEL} ${PILL_VALUE_SEPARATOR} Weekday`);
    expect(dotOf(dayButton)?.className).toContain('opacity-0');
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

  it.each(agencies.map(a => [a.name, a] as const))('the Agencies pill never shows a name: %s', (_name, agency) => {
    render(<FilterChips {...props} selectedAgencies={new Set([agency.slug])} variant="full" />);
    const { name, full } = agencyNames(agency);
    const pill = screen.getByRole('button', { name: `${AGENCIES_FILTER_LABEL}: ${full}` });
    expect(pill.textContent).not.toContain(name);
    expect(pill.textContent).not.toContain(full);
  });

  it('where a page picks one agency at a time, the Agencies pill shows no count and keeps its dot', () => {
    render(<AgenciesChip agencies={agencies} selectedAgencies={new Set(['ttc'])} setSelectedAgencies={() => {}} bounds={null} open={false} onToggle={() => {}} single />);
    const pill = screen.getByRole('button', { name: AGENCIES_FILTER_LABEL });
    expect(pill.textContent?.trim()).toBe(AGENCIES_FILTER_LABEL);
    expect(dotOf(pill)?.className).toContain('opacity-100');
  });

  it('Agencies shows nothing until someone picks, though the list holds an agency the map cannot draw', () => {
    const drawn = agencies.slice(1);
    render(<FilterChips {...props} agencies={agencies} mapAgencies={drawn} selectedAgencies={new Set(drawn.map(a => a.slug))} variant="full" />);
    expect(screen.getAllByRole('button').some(b => b.textContent?.trim() === AGENCIES_FILTER_LABEL)).toBe(true);
  });

  it('the Agencies list leaves out an agency whose schedule ended long ago, and keeps one that just ended (Atlas-Internal#2144)', () => {
    const endedDaysAgo = (days: number) => addDaysYmd(new Date().toISOString().slice(0, 10).replaceAll('-', ''), -days);
    const [long, recent, ...others] = agencies.map((a, i) => ({ ...a, lastFeedExpiry: i > 1 ? undefined : endedDaysAgo(i === 0 ? ENDED_SCHEDULE_HIDE_DAYS + 5 : 5) }));
    const all = [long, recent, ...others];
    render(<FilterChips {...props} agencies={all} mapAgencies={all} selectedAgencies={new Set([recent, ...others].map(a => a.slug))} variant="full" />);
    const pill = screen.getAllByRole('button').find(b => b.textContent?.trim() === AGENCIES_FILTER_LABEL)!;
    expect(dotOf(pill)?.className).toContain('opacity-0');
    fireEvent.click(pill);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`All agencies \\(${all.length - 1}\\)`) }));
    expect(screen.queryByRole('button', { name: long.name })).toBeNull();
    expect(screen.getByRole('button', { name: recent.name })).toBeTruthy();
  });
});

describe('the row fit answer (useChipValuesFit)', () => {
  let fireResize: () => void = () => {};
  afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

  /** The real bar: the left group stretches until it touches the chip row, so only its natural width tells the room. */
  function topBar(sizes: { bar: number; left: number; row: number; beside: number }) {
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { fireResize = cb; } observe() {} disconnect() {} });
    const bar = document.createElement('div');
    bar.setAttribute('data-map-overlay', 'top-bar');
    const left = document.createElement('div'), right = document.createElement('div'), row = document.createElement('div');
    right.append(row); bar.append(left, right); document.body.append(bar);
    const width = (el: HTMLElement, read: () => number) => { el.getBoundingClientRect = () => ({ width: read() }) as DOMRect; };
    width(bar, () => sizes.bar);
    width(row, () => sizes.row);
    width(right, () => sizes.row + sizes.beside);
    width(left, () => (left.style.width === 'max-content' ? sizes.left : sizes.bar - sizes.row - sizes.beside));
    const ref: { current: HTMLElement | null } = { current: row };
    return { left, ...renderHook(({ frozen }: { frozen: boolean }) => useChipValuesFit(ref, { enabled: true, frozen }), { initialProps: { frozen: false } }) };
  }

  it('shows the values in a bar whose left group stretches right up to the row', () => {
    const { result, left } = topBar({ bar: 1392, left: 600, row: 560, beside: 36 });
    expect(result.current).toBe(true);
    expect(left.style.width).toBe('');
  });

  it('every pill goes short together when the long row does not fit, and comes back with the room', () => {
    const sizes = { bar: 1000, left: 600, row: 560, beside: 36 };
    const { result } = topBar(sizes);
    expect(result.current).toBe(false);
    sizes.row = 380; // the short row
    act(() => fireResize());
    expect(result.current).toBe(false);
    sizes.bar = 1203; // a pixel under 600 + 560 + 36 + the gap, then exactly that
    act(() => fireResize());
    expect(result.current).toBe(true);
    sizes.row = 560; sizes.bar = 1202;
    act(() => fireResize());
    expect(result.current).toBe(false);
  });

  it('never moves while a menu is open, and measures when it closes', () => {
    const sizes = { bar: 1392, left: 600, row: 560, beside: 36 };
    const { result, rerender } = topBar(sizes);
    rerender({ frozen: true });
    sizes.row = 900;
    act(() => fireResize());
    expect(result.current).toBe(true);
    rerender({ frozen: false });
    expect(result.current).toBe(false);
    // A shorter pick made while short is tried again when its menu closes.
    rerender({ frozen: true });
    sizes.row = 500;
    rerender({ frozen: false });
    expect(result.current).toBe(true);
  });

  it("on a Compare side the row is measured against the room beside that side's heading", () => {
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { fireResize = cb; } observe() {} disconnect() {} });
    const sizes = { side: 720, heading: 260, long: 330, short: 230 };
    let shown = true;
    const slot = document.createElement('div'), side = document.createElement('div'), outline = document.createElement('div');
    const heading = document.createElement('div'), row = document.createElement('div');
    side.setAttribute('data-compare-side', 'A');
    outline.append(heading, row); side.append(outline); slot.append(side); document.body.append(slot);
    const width = (el: HTMLElement, read: () => number) => { el.getBoundingClientRect = () => ({ width: read() }) as DOMRect; };
    width(slot, () => sizes.side); width(heading, () => sizes.heading); width(row, () => (shown ? sizes.long : sizes.short));
    const ref: { current: HTMLElement | null } = { current: row };
    const { result } = renderHook(() => (shown = useChipValuesFit(ref, { enabled: true, frozen: false })));
    expect(result.current).toBe(true);
    sizes.side = 590; // under the heading, the long row and the gap between them
    act(() => fireResize());
    expect(result.current).toBe(false);
    sizes.side = 598;
    act(() => fireResize());
    expect(result.current).toBe(true);
    // Too narrow for even the short row beside the heading: the row has its own line, where the long form fits.
    sizes.side = 420;
    act(() => fireResize());
    expect(result.current).toBe(true);
    sizes.side = 320; // not even there
    act(() => fireResize());
    expect(result.current).toBe(false);
  });
});

describe('a Compare side (CIV-6136)', () => {
  it('both sides show their picks, or neither does, and they come back together', () => {
    const resizes: (() => void)[] = [];
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { resizes.push(cb); } observe() {} disconnect() {} });
    // Side A's row needs 15 px more than side B's, as "Day · Saturday" does beside "Day · Sunday".
    const sizes = { side: 720, A: 345, B: 330, short: 230, heading: 260 };
    const shown = { A: true, B: true };
    const refs = { A: { current: null as HTMLElement | null }, B: { current: null as HTMLElement | null } };
    for (const side of ['A', 'B'] as const) {
      const slot = document.createElement('div'), box = document.createElement('div'), outline = document.createElement('div');
      const heading = document.createElement('div'), row = document.createElement('div');
      box.setAttribute('data-compare-side', side);
      outline.append(heading, row); box.append(outline); slot.append(box); document.body.append(slot);
      const width = (el: HTMLElement, read: () => number) => { el.getBoundingClientRect = () => ({ width: read() }) as DOMRect; };
      width(slot, () => sizes.side); width(heading, () => sizes.heading); width(row, () => (shown[side] ? sizes[side] : sizes.short));
      refs[side].current = row;
    }
    const Row = ({ side }: { side: 'A' | 'B' }) => { shown[side] = useChipValuesFit(refs[side], { enabled: true, frozen: false }); return null; };
    render(<ChipRowsTogether><Row side="A" /><Row side="B" /></ChipRowsTogether>);
    const resize = (side: number) => { sizes.side = side; act(() => resizes.forEach(r => r())); };
    expect(shown).toEqual({ A: true, B: true });
    resize(605); // room for B's long row only
    expect(shown).toEqual({ A: false, B: false });
    resize(613); // room for both
    expect(shown).toEqual({ A: true, B: true });
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('its pills show their picks, as the rest of the map does', () => {
    render(<FilterChips {...props} periodNow={{ active: false, pick: () => {}, disabled: false, clock: {} }} variant="side" />);
    expect(screen.getByRole('button', { name: `${TIME_LABEL}: ${PERIOD_LABELS.evening}` }).textContent).toContain(`${TIME_LABEL} ${PILL_VALUE_SEPARATOR} ${PERIOD_LABELS.evening}`);
  });
});
